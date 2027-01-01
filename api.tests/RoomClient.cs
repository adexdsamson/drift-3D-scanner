using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.IdentityModel.JsonWebTokens;

namespace Drift.Api.Tests;

/// <summary>What the API answers. The roles are text here, to check the JSON itself.</summary>
public record Joined(string GuestKey, string Token, string Role);

public record SessionAnswer(string Token, string Role);

public record InviteAnswer(string Code);

/// <summary>The calls that the web app makes.</summary>
public class RoomClient(HttpClient http)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    public async Task<Joined> CreateRoom() => await Read<Joined>(await http.PostAsync("/api/rooms", null, Cancel));

    public async Task<Joined> Join(string code, string? guestKey = null) =>
        await Read<Joined>(await Post("/api/rooms/join", new { code, guestKey }));

    public async Task<SessionAnswer> StartSession(string guestKey, string? viewAs = null) =>
        await Read<SessionAnswer>(await Post("/api/sessions", new { guestKey, viewAs }));

    public async Task<string> Invite(string token, string role) =>
        (await Read<InviteAnswer>(await Post("/api/invites", new { role }, token))).Code;

    public Task<HttpResponseMessage> Post(string path, object body, string? token = null) =>
        Send(HttpMethod.Post, path, token, body);

    public async Task<HttpResponseMessage> Send(HttpMethod method, string path, string? token, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = body as HttpContent ?? JsonContent.Create(body);
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await http.SendAsync(request, Cancel);
    }

    public static string Claim(string token, string name) => new JsonWebToken(token).GetClaim(name).Value;

    public static async Task<T> Read<T>(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<T>(Cancel))!;
    }
}
