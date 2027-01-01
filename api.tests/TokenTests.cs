using System.Net;
using System.Text;
using Drift.Api.Auth;
using Drift.Api.Data;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace Drift.Api.Tests;

/// <summary>Which tokens the API accepts. Creating an invite needs one.</summary>
public class TokenTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private readonly RoomClient client = new(api.CreateClient());

    [Fact]
    public async Task Token_lasts_one_hour()
    {
        var token = new JsonWebToken((await client.CreateRoom()).Token);

        Assert.Equal(TimeSpan.FromHours(1), token.ValidTo - token.ValidFrom);
        Assert.InRange(token.ValidTo, DateTime.UtcNow.AddMinutes(59), DateTime.UtcNow.AddMinutes(61));
    }

    [Theory]
    [InlineData(59, HttpStatusCode.OK)]
    [InlineData(61, HttpStatusCode.Unauthorized)]
    public async Task Token_is_refused_after_an_hour(int minutesOld, HttpStatusCode expected)
    {
        var lead = await LeadActor();
        var clock = new StoppedClock(DateTimeOffset.UtcNow.AddMinutes(-minutesOld));

        var token = new Tokens(Key(api.TokenKey), clock).Create(lead);

        Assert.Equal(expected, await TryInvite(token));
    }

    [Fact]
    public async Task Token_signed_with_another_key_is_refused()
    {
        var token = new Tokens(Key(Guid.NewGuid().ToString()), TimeProvider.System).Create(await LeadActor());

        Assert.Equal(HttpStatusCode.Unauthorized, await TryInvite(token));
    }

    [Fact]
    public async Task Changed_role_in_a_token_is_refused()
    {
        var lead = await client.CreateRoom();
        var viewer = await client.Join(await client.Invite(lead.Token, "Viewer"));
        var parts = viewer.Token.Split('.');
        var claims = Base64UrlEncoder.Decode(parts[1]);
        var changed = Base64UrlEncoder.Encode(claims.Replace("\"Viewer\"", "\"Lead\""));
        Assert.NotEqual(parts[1], changed);

        Assert.Equal(HttpStatusCode.Unauthorized, await TryInvite($"{parts[0]}.{changed}.{parts[2]}"));
        // The same with a header that says there is no signature.
        var noSignature = Base64UrlEncoder.Encode("""{"alg":"none","typ":"JWT"}""");
        Assert.Equal(HttpStatusCode.Unauthorized, await TryInvite($"{noSignature}.{changed}."));
    }

    [Fact]
    public async Task Request_without_a_token_is_refused()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, await TryInvite(null));
    }

    [Fact]
    public async Task The_site_can_read_a_refusal()
    {
        // Without the CORS header the web app sees a network error and not the 401 that tells it to renew.
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/invites");
        request.Headers.Add("Origin", ApiFactory.SiteUrl);

        var response = await api.CreateClient().SendAsync(request, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal([ApiFactory.SiteUrl], response.Headers.GetValues("Access-Control-Allow-Origin"));
    }

    private async Task<Actor> LeadActor()
    {
        var token = (await client.CreateRoom()).Token;
        return new Actor(Guid.Parse(RoomClient.Claim(token, "guestId")), Guid.Parse(RoomClient.Claim(token, "roomId")), Role.Lead);
    }

    private async Task<HttpStatusCode> TryInvite(string? token) =>
        (await client.Post("/api/invites", new { role = "Viewer" }, token)).StatusCode;

    private static SymmetricSecurityKey Key(string text) => new(Encoding.UTF8.GetBytes(text));
}
