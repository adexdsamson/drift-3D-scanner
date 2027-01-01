using System.Net;
using Microsoft.AspNetCore.Hosting;

namespace Drift.Api.Tests;

/// <summary>60 requests a minute for each client address.</summary>
public class RateLimitTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private readonly CancellationToken cancel = TestContext.Current.CancellationToken;

    [Theory]
    [InlineData("/api/comments")] // Needs a token.
    [InlineData("/health")] // Does not.
    public async Task Request_61_is_429(string path)
    {
        var http = api.CreateClient();

        var first60 = await Ask(http, path, 60);
        var request61 = await Ask(http, path, 1);
        var otherAddress = await Ask(api.CreateClient(), path, 1);

        Assert.DoesNotContain(HttpStatusCode.TooManyRequests, first60);
        Assert.Equal([HttpStatusCode.TooManyRequests], request61);
        Assert.DoesNotContain(HttpStatusCode.TooManyRequests, otherAddress);
    }

    [Fact]
    public async Task All_endpoints_share_the_limit()
    {
        var http = api.CreateClient();
        await Ask(http, "/health", 60);

        var response = await http.PostAsync("/api/rooms", null, cancel);

        Assert.Equal(HttpStatusCode.TooManyRequests, response.StatusCode);
    }

    [Fact]
    public async Task Web_app_can_read_the_429()
    {
        var http = api.CreateClient();
        http.DefaultRequestHeaders.Add("Origin", ApiFactory.SiteUrl);
        await Ask(http, "/health", 60);

        var response = await http.GetAsync("/health", cancel);

        Assert.Equal(HttpStatusCode.TooManyRequests, response.StatusCode);
        Assert.Equal([ApiFactory.SiteUrl], response.Headers.GetValues("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task Invented_addresses_do_not_help()
    {
        // The client may send this header too. The proxy adds the real address at the end.
        var real = ApiFactory.NewAddress();

        var answers = await AskFrom(api.CreateDefaultClient(), 61, i => $"198.51.100.{i}, {real}");

        Assert.Equal(HttpStatusCode.TooManyRequests, answers[60]);
    }

    [Fact]
    public async Task Two_proxies_add_two_addresses()
    {
        await using var behindTwo = new ApiFactory();
        var http = behindTwo.WithWebHostBuilder(builder => builder.UseSetting("ProxyHops", "2")).CreateDefaultClient();

        // The last address is the first proxy's own, and it is the same for everybody.
        var manyPeople = await AskFrom(http, 61, i => $"203.0.113.{i}, 10.255.0.1");
        var onePerson = await AskFrom(http, 61, i => $"198.51.100.{i}, 192.0.2.1, 10.255.0.1");

        Assert.DoesNotContain(HttpStatusCode.TooManyRequests, manyPeople);
        Assert.Equal(HttpStatusCode.TooManyRequests, onePerson[60]);
    }

    [Fact]
    public async Task Without_a_proxy_the_header_is_ignored()
    {
        await using var direct = new ApiFactory();
        var http = direct.WithWebHostBuilder(builder => builder.UseSetting("ProxyHops", "0")).CreateDefaultClient();

        var answers = await AskFrom(http, 61, i => $"203.0.113.{i}");

        Assert.Equal(HttpStatusCode.TooManyRequests, answers[60]);
    }

    [Fact]
    public async Task One_ip_v6_network_counts_as_one_client()
    {
        var answers = await AskFrom(api.CreateDefaultClient(), 61, i => $"2001:db8:1:2::{i}");
        var otherNetwork = await AskFrom(api.CreateDefaultClient(), 1, _ => "2001:db8:1:3::1");

        Assert.Equal(HttpStatusCode.TooManyRequests, answers[60]);
        Assert.Equal([HttpStatusCode.OK], otherNetwork);
    }

    private async Task<List<HttpStatusCode>> Ask(HttpClient http, string path, int times)
    {
        var answers = new List<HttpStatusCode>();
        for (var i = 0; i < times; i++) answers.Add((await http.GetAsync(path, cancel)).StatusCode);
        return answers;
    }

    private async Task<List<HttpStatusCode>> AskFrom(HttpClient http, int times, Func<int, string> forwardedFor)
    {
        var answers = new List<HttpStatusCode>();
        for (var i = 0; i < times; i++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, "/health");
            request.Headers.Add("X-Forwarded-For", forwardedFor(i));
            answers.Add((await http.SendAsync(request, cancel)).StatusCode);
        }
        return answers;
    }
}
