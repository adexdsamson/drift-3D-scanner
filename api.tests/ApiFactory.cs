using Drift.Api.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Drift.Api.Tests;

/// <summary>
/// Runs the API against a real PostgreSQL server. Each factory gets its own new database,
/// which the API creates when it starts and which is dropped at the end.
/// </summary>
public class ApiFactory : WebApplicationFactory<Program>
{
    public const string SiteUrl = "https://site.example";

    /// <summary>Signs the tokens. New for each run, so that no key is in the repository.</summary>
    public readonly string TokenKey = Guid.NewGuid().ToString();

    /// <summary>What the API takes as the current time.</summary>
    public TimeProvider Clock { get; init; } = TimeProvider.System;

    private readonly string connectionString = new NpgsqlConnectionStringBuilder(
        Environment.GetEnvironmentVariable("ConnectionStrings__Drift")
        ?? "Host=localhost;Username=postgres")
    {
        Database = $"drift_test_{Guid.NewGuid():N}",
    }.ConnectionString;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("ConnectionStrings:Drift", connectionString);
        builder.UseSetting("SiteUrl", SiteUrl + "/");
        builder.UseSetting("TokenKey", TokenKey);
        builder.UseSetting("ProxyHops", "1");
        builder.ConfigureTestServices(services => services.AddSingleton(Clock));
    }

    /// <summary>Gives each client its own address, as the host's proxy would, or all tests would share one request limit.</summary>
    protected override void ConfigureClient(HttpClient client)
    {
        base.ConfigureClient(client);
        client.DefaultRequestHeaders.Add("X-Forwarded-For", NewAddress());
    }

    public static string NewAddress()
    {
        var n = Interlocked.Increment(ref lastAddress);
        return $"10.{n >> 16 & 255}.{n >> 8 & 255}.{n & 255}";
    }

    private static int lastAddress;

    /// <summary>A new connection to the test database, as one request would get. Dispose it after use.</summary>
    public AppDb OpenDb() => new(new DbContextOptionsBuilder<AppDb>().UseNpgsql(connectionString).Options);

    public async Task DropDatabase()
    {
        await using var db = OpenDb();
        await db.Database.EnsureDeletedAsync();
    }

    public override async ValueTask DisposeAsync()
    {
        await DropDatabase();
        await base.DisposeAsync();
        GC.SuppressFinalize(this);
    }
}

/// <summary>A clock that stands still.</summary>
public class StoppedClock(DateTimeOffset now) : TimeProvider
{
    public override DateTimeOffset GetUtcNow() => now;
}
