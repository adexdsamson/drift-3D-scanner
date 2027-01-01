using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Drift.Api.Tests;

/// <summary>The API must not start with unsafe settings.</summary>
public class SettingsTests
{
    private readonly CancellationToken cancel = TestContext.Current.CancellationToken;

    [Theory]
    [InlineData("")]
    [InlineData("only 31 characters, one too few")]
    public async Task Production_needs_a_long_token_key(string key)
    {
        await using var api = new ApiFactory();

        var error = Assert.Throws<InvalidOperationException>(() => Start(api, "Production", "TokenKey", key));

        Assert.Contains("TokenKey", error.Message);
        if (key != "") Assert.DoesNotContain(key, error.Message);
    }

    [Fact]
    public async Task Development_works_without_a_token_key()
    {
        await using var api = new ApiFactory();

        var lead = await new RoomClient(Start(api, "Development", "TokenKey", "")).CreateRoom();

        Assert.NotEmpty(lead.Token);
    }

    [Theory]
    [InlineData("*")]
    [InlineData("site.example")]
    [InlineData("file:///site")]
    public async Task Site_url_must_be_a_web_address(string siteUrl)
    {
        await using var api = new ApiFactory();

        var error = Assert.Throws<InvalidOperationException>(() => Start(api, "Production", "SiteUrl", siteUrl));

        Assert.Contains("SiteUrl", error.Message);
    }

    [Theory]
    [InlineData("-1")]
    [InlineData("many")]
    public async Task Proxy_hops_must_be_a_count(string hops)
    {
        await using var api = new ApiFactory();

        var error = Assert.Throws<InvalidOperationException>(() => Start(api, "Production", "ProxyHops", hops));

        Assert.Contains("ProxyHops", error.Message);
    }

    [Fact]
    public async Task Path_in_site_url_is_ignored()
    {
        await using var api = new ApiFactory();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/health");
        request.Headers.Add("Origin", "https://site.example");

        var response = await Start(api, "Production", "SiteUrl", "https://Site.example/review?x=1").SendAsync(request, cancel);

        Assert.Equal(["https://site.example"], response.Headers.GetValues("Access-Control-Allow-Origin"));
    }

    private static HttpClient Start(ApiFactory api, string environment, string setting, string value) =>
        api.WithWebHostBuilder(builder => builder.UseEnvironment(environment).UseSetting(setting, value)).CreateClient();
}
