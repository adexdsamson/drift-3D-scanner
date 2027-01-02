using Drift.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Drift.Api.Tests;

public class ExpiryTests
{
    private static readonly DateTimeOffset Noon = new(2027, 1, 20, 12, 0, 0, TimeSpan.Zero);

    private readonly CancellationToken cancel = TestContext.Current.CancellationToken;

    [Fact]
    public async Task Room_idle_8_days_is_removed()
    {
        var clock = new DailyClock(Noon);
        await using var api = new ApiFactory { Clock = clock };
        api.StartServer();
        await clock.WaitForTimer(cancel); // The check at the start is done.
        var client = new RoomClient(api.CreateClient());
        var idle = await CreateRoom(api, client, idleDays: 8);
        var used = await CreateRoom(api, client, idleDays: 6);

        clock.NextDay();
        await WaitUntilGone(api, idle);

        await using var db = api.OpenDb();
        Assert.True(await db.Rooms.AnyAsync(r => r.Id == used, cancel));
        Assert.False(await db.Comments.AnyAsync(c => c.RoomId == idle, cancel));
        Assert.False(await db.Guests.AnyAsync(g => g.RoomId == idle, cancel));
    }

    [Fact]
    public async Task Idle_rooms_are_removed_at_the_start()
    {
        await using var api = new ApiFactory { Clock = new StoppedClock(Noon) };
        var idle = await CreateRoom(api, new RoomClient(api.CreateClient()), idleDays: 8);

        // A second API on the same database, as after a restart.
        await using var restarted = api.WithWebHostBuilder(_ => { });
        restarted.StartServer();

        await WaitUntilGone(api, idle);
    }

    /// <summary>With a reply by the lead, as in a room that was used.</summary>
    private async Task<Guid> CreateRoom(ApiFactory api, RoomClient client, int idleDays)
    {
        var token = (await client.CreateRoom()).Token;
        var id = Guid.Parse(RoomClient.Claim(token, "roomId"));
        await using var db = api.OpenDb();
        // Not through the API: a token from the clock of these tests is not valid yet.
        db.Replies.Add(new ReplyEntity
        {
            CommentId = await db.Comments.Where(c => c.RoomId == id).Select(c => c.Id).FirstAsync(cancel),
            Text = "Hi",
            AuthorId = Guid.Parse(RoomClient.Claim(token, "guestId")),
            AuthorName = "Test guest",
            CreatedAt = Noon,
        });
        await db.SaveChangesAsync(cancel);
        await db.Rooms.Where(r => r.Id == id)
            .ExecuteUpdateAsync(set => set.SetProperty(r => r.LastActiveAt, Noon.AddDays(-idleDays)), cancel);
        return id;
    }

    /// <summary>The removal runs beside the requests, so give it a moment.</summary>
    private async Task WaitUntilGone(ApiFactory api, Guid roomId)
    {
        await using var db = api.OpenDb();
        for (var i = 0; i < 100; i++)
        {
            if (!await db.Rooms.AnyAsync(r => r.Id == roomId, cancel)) return;
            await Task.Delay(50, cancel);
        }
        Assert.Fail("The idle room is still there after 5 seconds.");
    }

    /// <summary>A stopped clock whose daily timer rings when the test says so.</summary>
    private class DailyClock(DateTimeOffset now) : StoppedClock(now)
    {
        private readonly TaskCompletionSource<Action> ring = new();

        public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
        {
            if (period == TimeSpan.FromDays(1)) ring.TrySetResult(() => callback(state));
            return base.CreateTimer(callback, state, dueTime, period);
        }

        public Task WaitForTimer(CancellationToken cancel) => ring.Task.WaitAsync(TimeSpan.FromSeconds(10), cancel);

        public void NextDay() => ring.Task.Result();
    }
}
