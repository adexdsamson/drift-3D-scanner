using Drift.Api.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Drift.Api.Tests;

/// <summary>The rules that the first migration puts in PostgreSQL itself.</summary>
public class DatabaseTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory api;
    private readonly CancellationToken cancel = TestContext.Current.CancellationToken;

    public DatabaseTests(ApiFactory api)
    {
        this.api = api;
        api.StartServer(); // Starting the API creates the tables.
    }

    [Fact]
    public async Task A_comment_comes_back_as_it_was_saved()
    {
        var saved = await AddRoomWithComment();

        await using var db = api.OpenDb();
        var found = await db.Comments.Include(c => c.Replies).SingleAsync(c => c.Id == saved.Id, cancel);

        Assert.Equal([1.25, -2.5, 1e6 + 0.001], found.Point);
        Assert.Equal([4, 5, 6], found.CameraPosition);
        Assert.Equal([7, 8, 9], found.CameraTarget);
        Assert.Equal(CommentStatus.Open, found.Status);
        Assert.Equal("Agreed", Assert.Single(found.Replies).Text);
    }

    [Fact]
    public async Task Two_comments_in_a_room_cannot_share_a_number()
    {
        var first = await AddRoomWithComment();

        await using var db = api.OpenDb();
        db.Comments.Add(NewComment(first.RoomId, first.AuthorId, first.Number));

        var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(cancel));
        Assert.Equal(PostgresErrorCodes.UniqueViolation, Assert.IsType<PostgresException>(error.InnerException).SqlState);
    }

    [Fact]
    public async Task Deleting_a_room_deletes_everything_in_it()
    {
        var comment = await AddRoomWithComment();

        await using var db = api.OpenDb();
        await db.Rooms.Where(r => r.Id == comment.RoomId).ExecuteDeleteAsync(cancel);

        Assert.False(await db.Invites.AnyAsync(i => i.RoomId == comment.RoomId, cancel));
        Assert.False(await db.Guests.AnyAsync(g => g.RoomId == comment.RoomId, cancel));
        Assert.False(await db.Comments.AnyAsync(c => c.RoomId == comment.RoomId, cancel));
        Assert.False(await db.Replies.AnyAsync(r => r.CommentId == comment.Id, cancel));
        Assert.False(await db.AuditEntries.AnyAsync(a => a.RoomId == comment.RoomId, cancel));
    }

    /// <summary>Saves a room with an invite, a guest, a comment with a reply, and a line of history.</summary>
    private async Task<CommentEntity> AddRoomWithComment()
    {
        await using var db = api.OpenDb();
        var room = new Room { Id = Guid.NewGuid(), CreatedAt = DateTimeOffset.UtcNow, LastActiveAt = DateTimeOffset.UtcNow };
        var guest = new Guest
        {
            Id = Guid.NewGuid(),
            RoomId = room.Id,
            Name = "Test guest",
            Role = Role.Lead,
            KeyHash = Guid.NewGuid().ToString(),
        };
        var comment = NewComment(room.Id, guest.Id, room.NextCommentNumber);
        comment.Replies.Add(new ReplyEntity { Text = "Agreed", AuthorName = guest.Name, CreatedAt = DateTimeOffset.UtcNow });

        db.Rooms.Add(room);
        db.Guests.Add(guest);
        db.Comments.Add(comment);
        db.Invites.Add(new Invite { CodeHash = Guid.NewGuid().ToString(), RoomId = room.Id, Role = Role.Reviewer });
        db.AuditEntries.Add(new AuditEntry
        {
            RoomId = room.Id,
            GuestName = guest.Name,
            Action = "added",
            CommentId = comment.Id,
            At = DateTimeOffset.UtcNow,
        });
        await db.SaveChangesAsync(cancel);
        return comment;
    }

    private static CommentEntity NewComment(Guid roomId, Guid authorId, int number) => new()
    {
        Id = Guid.NewGuid(),
        RoomId = roomId,
        Number = number,
        Point = [1.25, -2.5, 1e6 + 0.001],
        CameraPosition = [4, 5, 6],
        CameraTarget = [7, 8, 9],
        Text = "Loose rock",
        AuthorId = authorId,
        AuthorName = "Test guest",
        CreatedAt = DateTimeOffset.UtcNow,
    };
}
