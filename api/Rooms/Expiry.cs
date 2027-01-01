using Drift.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Drift.Api.Rooms;

/// <summary>Deletes the rooms that nobody used for 7 days: once when the API starts, then every day.</summary>
public class Expiry(IServiceScopeFactory scopes, TimeProvider clock, ILogger<Expiry> log) : BackgroundService
{
    private static readonly TimeSpan MaxIdle = TimeSpan.FromDays(7);

    protected override async Task ExecuteAsync(CancellationToken stopping)
    {
        using var daily = new PeriodicTimer(TimeSpan.FromDays(1), clock);
        do
        {
            try
            {
                await RemoveIdleRooms(stopping);
            }
            catch (Exception error) when (!stopping.IsCancellationRequested)
            {
                // Without this, one failure of the database would stop the whole API. Try again tomorrow.
                log.LogError(error, "Could not remove idle rooms.");
            }
        }
        while (await daily.WaitForNextTickAsync(stopping));
    }

    private async Task RemoveIdleRooms(CancellationToken cancel)
    {
        // A background service lives as long as the API, but a database connection should not.
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();

        // The database deletes everything in a room with it.
        var oldest = clock.GetUtcNow() - MaxIdle;
        var removed = await db.Rooms.Where(r => r.LastActiveAt < oldest).ExecuteDeleteAsync(cancel);
        if (removed > 0) log.LogInformation("Removed {Count} idle rooms.", removed);
    }
}
