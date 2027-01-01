using Drift.Api.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Drift.Api.Tests;

/// <summary>
/// Runs the API against a real PostgreSQL server. Each factory gets its own new database,
/// which the API creates when it starts and which is dropped at the end.
/// </summary>
public class ApiFactory : WebApplicationFactory<Program>
{
    public const string SiteUrl = "https://site.example";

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
    }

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
