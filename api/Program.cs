using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Drift.Api;
using Drift.Api.Auth;
using Drift.Api.Comments;
using Drift.Api.Data;
using Drift.Api.Rooms;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

// Settings. On a developer's machine they come from appsettings.Development.json,
// on the host from the environment variables ConnectionStrings__Drift, SiteUrl, TokenKey and ProxyHops.
var connectionString = builder.Configuration.GetConnectionString("Drift");
if (string.IsNullOrWhiteSpace(connectionString))
    throw new InvalidOperationException("Set ConnectionStrings__Drift to the PostgreSQL connection string.");

if (!Uri.TryCreate(builder.Configuration["SiteUrl"], UriKind.Absolute, out var siteUrl)
    || (siteUrl.Scheme != Uri.UriSchemeHttps && siteUrl.Scheme != Uri.UriSchemeHttp))
    throw new InvalidOperationException("Set SiteUrl to the address of the web app, such as https://example.com.");
var siteOrigin = siteUrl.GetLeftPart(UriPartial.Authority); // What browsers send as Origin: no path.

// Where this is wrong, the request limit is too: see RequestLimit.cs.
if (!int.TryParse(builder.Configuration["ProxyHops"] ?? "0", out var proxyHops) || proxyHops < 0)
    throw new InvalidOperationException("Set ProxyHops to the number of proxies in front of the API: 0 or more.");

// Whoever knows this key can make a token for any room and any role.
var tokenKey = builder.Configuration["TokenKey"];
if (string.IsNullOrEmpty(tokenKey) && builder.Environment.IsDevelopment())
    tokenKey = RandomNumberGenerator.GetHexString(64); // A new one at each start.
if (tokenKey is null || tokenKey.Length < 32)
    throw new InvalidOperationException("Set TokenKey to a random text of 32 characters or more.");
var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(tokenKey));

// Every request here is small, so refuse a large one before it is read.
builder.WebHost.ConfigureKestrel(server => server.Limits.MaxRequestBodySize = 64 * 1024);

builder.Services.AddDbContext<AppDb>(options => options.UseNpgsql(connectionString));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton(signingKey);
builder.Services.AddSingleton<Tokens>();
builder.Services.AddSingleton<Permissions>();
builder.Services.AddHostedService<Expiry>();
builder.Services.AddRequestLimit(proxyHops);

builder.Services.ConfigureHttpJsonOptions(options =>
{
    // Roles are "Viewer", "Reviewer" and "Lead" in JSON, not numbers.
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter<Role>(allowIntegerValues: false));
    // A comment's status is "open" or "resolved".
    options.SerializerOptions.Converters.Add(
        new JsonStringEnumConverter<CommentStatus>(JsonNamingPolicy.CamelCase, allowIntegerValues: false));
    // A missing or null value that a request needs is a 400.
    options.SerializerOptions.RespectRequiredConstructorParameters = true;
    options.SerializerOptions.RespectNullableAnnotations = true;
});

// Check the token of each request. An endpoint needs one unless it says AllowAnonymous.
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(options =>
{
    options.MapInboundClaims = false; // Keep the claim names as they are in the token.
    options.TokenValidationParameters = Tokens.Rules(signingKey);
});
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

// Browsers let only the web app's own pages read what this API answers.
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy
    .WithOrigins(siteOrigin)
    .AllowAnyHeader()
    .AllowAnyMethod()
    .SetPreflightMaxAge(TimeSpan.FromHours(1)))); // Or browsers ask for permission again every few seconds.

var app = builder.Build();

// Create or update the tables before the first request.
using (var scope = app.Services.CreateScope())
{
    await scope.ServiceProvider.GetRequiredService<AppDb>().Database.MigrateAsync();
}

app.UseForwardedHeaders(); // Takes the client's address from the proxy, for the request limit.
app.UseCors(); // Before the refusals below, so that the web app can read them.

// CORS hides the answer from another site's page, but a simple request such as "create a room" would
// still run. Browsers say which site a request comes from, so refuse every other one.
app.Use(async (context, next) =>
{
    var origin = context.Request.Headers.Origin.ToString();
    if (origin != "" && !origin.Equals(siteOrigin, StringComparison.OrdinalIgnoreCase))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return;
    }
    await next(context);
});

app.UseRateLimiter(); // Before the token check and the database, to keep a refusal cheap.
app.UseAuthentication();
app.UseAuthorization();

// The web app waits for this while the free host and the database wake up.
app.MapGet("/health", async (AppDb db, CancellationToken cancel) =>
    await db.Database.CanConnectAsync(cancel)
        ? Results.Ok()
        : Results.StatusCode(StatusCodes.Status503ServiceUnavailable))
    .AllowAnonymous();

app.MapRooms();
app.MapComments();

app.Run();
