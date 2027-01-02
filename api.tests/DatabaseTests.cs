using Drift.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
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
    public async Task One_request_cannot_make_two_comments_or_two_replies()
    {
        var first = await AddRoomWithComment();
        var id = Guid.NewGuid();

        await using (var db = api.OpenDb())
        {
            for (var number = 10; number < 12; number++)
            {
                var comment = NewComment(first.RoomId, first.AuthorId, number);
                comment.RequestId = id;
                db.Comments.Add(comment);
            }
            await AssertNotUnique(db);
        }

        await using (var db = api.OpenDb())
        {
            for (var i = 0; i < 2; i++)
                db.Replies.Add(new ReplyEntity
                {
                    CommentId = first.Id,
                    Text = "Hi",
                    AuthorId = first.AuthorId,
                    AuthorName = "Test guest",
                    RequestId = id,
                });
            await AssertNotUnique(db);
        }
    }

    private async Task AssertNotUnique(AppDb db)
    {
        var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(cancel));
        Assert.Equal(PostgresErrorCodes.UniqueViolation, Assert.IsType<PostgresException>(error.InnerException).SqlState);
    }

    [Fact]
    public async Task Comments_from_before_request_ids_stay()
    {
        await using var old = new ApiFactory(); // Not started, so its database does not exist yet.
        await using var db = old.OpenDb();
        await db.GetService<IMigrator>().MigrateAsync("RoomCreator", cancel);
        // Plain SQL, because the classes have the new columns. Two of each, by one guest.
        await db.Database.ExecuteSqlRawAsync(
            """
            INSERT INTO "Rooms" ("Id", "CreatedAt", "LastActiveAt", "NextCommentNumber")
                VALUES ('00000000-0000-0000-0000-000000000001', now(), now(), 3);
            INSERT INTO "Guests" ("Id", "RoomId", "Name", "Role", "KeyHash")
                VALUES ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'Slate 200', 2, 'x');
            INSERT INTO "Comments" ("Id", "RoomId", "Number", "Point", "CameraPosition", "CameraTarget", "Text",
                    "Status", "AuthorId", "AuthorName", "CreatedAt")
                SELECT gen_random_uuid(), '00000000-0000-0000-0000-000000000001', n, ARRAY[1,2,3], ARRAY[1,2,3],
                    ARRAY[1,2,3], 'Old', 0, '00000000-0000-0000-0000-000000000002', 'Slate 200', now()
                FROM generate_series(1, 2) n;
            INSERT INTO "Replies" ("Id", "CommentId", "Text", "AuthorName", "CreatedAt")
                SELECT gen_random_uuid(), c."Id", 'Old reply', 'Slate 200', now() FROM "Comments" c, generate_series(1, 2);
            """, cancel);

        await db.Database.MigrateAsync(cancel);

        var comments = await db.Comments.Include(c => c.Replies).ToListAsync(cancel);
        Assert.Equal(2, comments.Count);
        Assert.All(comments, c => Assert.Equal(2, c.Replies.Count));
        await db.Rooms.ExecuteDeleteAsync(cancel);
        Assert.False(await db.Replies.AnyAsync(cancel));
    }

    [Fact]
    public async Task History_from_before_the_sequence_stays_and_new_lines_come_after_it()
    {
        await using var old = new ApiFactory(); // Not started, so its database does not exist yet.
        await using var db = old.OpenDb();
        await db.GetService<IMigrator>().MigrateAsync("RequestId", cancel);
        await db.Database.ExecuteSqlRawAsync(
            """
            INSERT INTO "Rooms" ("Id", "CreatedAt", "LastActiveAt", "NextCommentNumber")
                VALUES ('00000000-0000-0000-0000-000000000001', now(), now(), 1);
            INSERT INTO "AuditEntries" ("Id", "RoomId", "GuestName", "Action", "At")
                SELECT gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'Slate 200', 'old', now()
                FROM generate_series(1, 3);
            """, cancel);

        await db.Database.MigrateAsync(cancel);
        var before = await db.AuditEntries.AsNoTracking().ToListAsync(cancel);
        var added = new AuditEntry { RoomId = before[0].RoomId, GuestName = "Slate 200", Action = "new", At = before[0].At };
        db.AuditEntries.Add(added);
        await db.SaveChangesAsync(cancel);

        Assert.Equal(3, before.Select(a => a.Sequence).Distinct().Count());
        Assert.True(added.Sequence > before.Max(a => a.Sequence));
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
        comment.Replies.Add(new ReplyEntity
        {
            Text = "Agreed",
            AuthorId = guest.Id,
            AuthorName = guest.Name,
            CreatedAt = DateTimeOffset.UtcNow,
        });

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
