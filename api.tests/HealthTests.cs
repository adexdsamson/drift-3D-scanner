using System.Net;

namespace Drift.Api.Tests;

public class HealthTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Health_returns_200()
    {
        var response = await api.CreateClient().GetAsync("/health", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Health_returns_503_without_the_database()
    {
        // Its own factory, because this test breaks the database.
        await using var broken = new ApiFactory();
        var client = broken.CreateClient();
        await broken.DropDatabase();

        var response = await client.GetAsync("/health", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
    }

    [Theory]
    [InlineData(ApiFactory.SiteUrl, true)]
    [InlineData("https://other.example", false)]
    public async Task Only_the_site_may_call_from_a_browser(string origin, bool allowed)
    {
        // What a browser asks before it sends a comment.
        using var preflight = new HttpRequestMessage(HttpMethod.Options, "/health");
        preflight.Headers.Add("Origin", origin);
        preflight.Headers.Add("Access-Control-Request-Method", "PATCH");
        preflight.Headers.Add("Access-Control-Request-Headers", "authorization,content-type");

        var response = await api.CreateClient().SendAsync(preflight, TestContext.Current.CancellationToken);

        response.Headers.TryGetValues("Access-Control-Allow-Origin", out var origins);
        Assert.Equal(allowed ? [origin] : [], origins ?? []);
        // The browser may remember the answer for an hour, and not ask before each request.
        if (allowed) Assert.Equal(["3600"], response.Headers.GetValues("Access-Control-Max-Age"));
    }
}
