using Drift.Api.Data;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

// Settings. On a developer's machine they come from appsettings.Development.json,
// on the host from the environment variables ConnectionStrings__Drift and SiteUrl.
var connectionString = builder.Configuration.GetConnectionString("Drift");
if (string.IsNullOrWhiteSpace(connectionString))
    throw new InvalidOperationException("Set ConnectionStrings__Drift to the PostgreSQL connection string.");

var siteUrl = builder.Configuration["SiteUrl"];
if (string.IsNullOrWhiteSpace(siteUrl))
    throw new InvalidOperationException("Set SiteUrl to the address of the web app, such as https://example.com.");

builder.Services.AddDbContext<AppDb>(options => options.UseNpgsql(connectionString));

// Browsers let only the web app's own pages call this API. An origin never ends with a slash.
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy
    .WithOrigins(siteUrl.TrimEnd('/'))
    .AllowAnyHeader()
    .AllowAnyMethod()));

var app = builder.Build();

// Create or update the tables before the first request.
using (var scope = app.Services.CreateScope())
{
    await scope.ServiceProvider.GetRequiredService<AppDb>().Database.MigrateAsync();
}

app.UseCors();

// The web app waits for this while the free host and the database wake up.
app.MapGet("/health", async (AppDb db, CancellationToken cancel) =>
    await db.Database.CanConnectAsync(cancel)
        ? Results.Ok()
        : Results.StatusCode(StatusCodes.Status503ServiceUnavailable));

app.Run();
