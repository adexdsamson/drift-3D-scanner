using System.Security.Cryptography;
using System.Text;

namespace Drift.Api.Auth;

/// <summary>Invite codes and guest keys. Give them out once, store only the hash, and never log them.</summary>
public static class Secrets
{
    /// <summary>128 random bits as 32 characters, 0-9 and A-F.</summary>
    public static string New() => RandomNumberGenerator.GetHexString(32);

    /// <summary>What to store and to search for. The secret cannot be worked out from it.</summary>
    public static string Hash(string secret) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(secret)));
}
