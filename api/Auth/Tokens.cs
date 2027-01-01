using System.Security.Claims;
using Drift.Api.Data;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace Drift.Api.Auth;

/// <summary>
/// Makes the signed tokens (JWT) that say who a guest is, and says which ones to accept.
/// A guest can read their token, but any change to it breaks the signature.
/// </summary>
public class Tokens(SymmetricSecurityKey key, TimeProvider clock)
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromHours(1);

    // Who makes the tokens and who they are for. Both are this API.
    private const string Issuer = "drift-api";

    public string Create(Actor actor)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = Issuer,
            Audience = Issuer,
            IssuedAt = now,
            NotBefore = now,
            Expires = now + Lifetime,
            Claims = new Dictionary<string, object>
            {
                ["roomId"] = actor.RoomId.ToString(),
                ["guestId"] = actor.GuestId.ToString(),
                ["role"] = actor.Role.ToString(),
            },
            SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256),
        });
    }

    /// <summary>What ASP.NET Core checks before it accepts a token.</summary>
    public static TokenValidationParameters Rules(SymmetricSecurityKey key) => new()
    {
        ValidIssuer = Issuer,
        ValidAudience = Issuer,
        IssuerSigningKey = key,
        ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
        ClockSkew = TimeSpan.Zero, // The default accepts a token for 5 minutes too long.
        RoleClaimType = "role",
    };

    /// <summary>Who makes this request. Use it only where a token is needed: <paramref name="user"/> was checked then.</summary>
    public static Actor ReadActor(ClaimsPrincipal user) => new(
        Guid.Parse(user.FindFirstValue("guestId")!),
        Guid.Parse(user.FindFirstValue("roomId")!),
        Enum.Parse<Role>(user.FindFirstValue("role")!));
}
