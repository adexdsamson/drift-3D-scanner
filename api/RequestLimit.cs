using System.Net;
using System.Net.Sockets;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;

namespace Drift.Api;

/// <summary>At most 60 requests a minute from one client address, over all endpoints together.</summary>
public static class RequestLimit
{
    private const int RequestsPerMinute = 60;

    /// <param name="services">Where to register the limit.</param>
    /// <param name="proxyHops">
    /// How many proxies of the host stand in front of this API. Each adds the address it was called from
    /// at the end of X-Forwarded-For. What comes before those was sent by the client and can be invented,
    /// so a number that is too high lets a client escape the limit. With 0 the header is not used.
    /// </param>
    public static void AddRequestLimit(this IServiceCollection services, int proxyHops)
    {
        services.Configure<ForwardedHeadersOptions>(options =>
        {
            if (proxyHops == 0) return;
            options.ForwardedHeaders = ForwardedHeaders.XForwardedFor;
            options.ForwardLimit = proxyHops; // Counted from the end.
            // The proxies' own addresses are not known, so trust them by their place in the list only.
            options.KnownProxies.Clear();
            options.KnownIPNetworks.Clear();
        });

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    ClientKey(context.Connection.RemoteIpAddress),
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = RequestsPerMinute,
                        Window = TimeSpan.FromMinutes(1),
                    }));
        });
    }

    /// <summary>Requests with the same key share one limit: this one, and the one on new rooms.</summary>
    public static string ClientKey(IPAddress? address)
    {
        if (address is null) return "unknown";
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        if (address.AddressFamily != AddressFamily.InterNetworkV6) return address.ToString();

        // One home gets a whole IPv6 network, so count by network: the first 8 of the 16 bytes.
        return Convert.ToHexString(address.GetAddressBytes(), 0, 8);
    }
}
