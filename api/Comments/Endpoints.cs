using System.Security.Claims;
using Drift.Api.Auth;
using Drift.Api.Data;
using Drift.Api.Rooms;
using Microsoft.EntityFrameworkCore;

namespace Drift.Api.Comments;

// What the web app sends. In CommentPatch, a value that is left out does not change.
// With the same RequestId again, the same person gets what the first request made.
public record Camera(double[] Position, double[] Target);
public record NewComment(string Text, double[] Point, Camera Camera, Guid? RequestId = null);
public record CommentPatch(string? Text = null, CommentStatus? Status = null);
public record NewReply(string Text, Guid? RequestId = null);

// What it gets back. Comment and Reply have the shape of web/src/types/comment.ts.
public record Reply(Guid Id, string Text, string AuthorName, DateTimeOffset CreatedAt);
public record Comment(
    Guid Id, int Number, double[] Point, Camera Camera, string Text, CommentStatus Status,
    Guid AuthorId, string AuthorName, DateTimeOffset CreatedAt, IEnumerable<Reply> Replies);
public record HistoryEntry(
    Guid Id, string GuestName, string Action, Guid? CommentId, int? CommentNumber, DateTimeOffset At);

/// <summary>
/// The comments of the room in the caller's token, and the room's history. Who may do what is
/// decided only in <see cref="Permissions"/>. Every change locks the room first (KeepActive), so
/// changes in one room happen one after the other. A refusal before the commit changes nothing.
/// </summary>
public static class CommentEndpoints
{
    private const int CommentsPerRoom = 100;
    private const int RepliesPerComment = 50;
    private const int HistoryLength = 100;
    private const int HistoryPerRoom = 500;

    /// <summary>Far more than any mine's coordinates, in metres.</summary>
    private const double MaxCoordinate = 1e9;

    public static void MapComments(this WebApplication app)
    {
        // All of these need a token: see the fallback policy in Program.cs.
        app.MapGet("/api/comments", ListComments);
        app.MapPost("/api/comments", AddComment);
        app.MapPatch("/api/comments/{id:guid}", ChangeComment);
        app.MapDelete("/api/comments/{id:guid}", DeleteComment);
        app.MapPost("/api/comments/{id:guid}/replies", AddReply);
        app.MapGet("/api/history", ListHistory);
    }

    private static async Task<IResult> ListComments(ClaimsPrincipal user, AppDb db, CancellationToken cancel)
    {
        var actor = Tokens.ReadActor(user);
        // A token can live longer than its room.
        if (!await db.Rooms.AnyAsync(r => r.Id == actor.RoomId, cancel)) return Results.NotFound();

        var comments = await db.Comments.AsNoTracking()
            .Include(c => c.Replies)
            .Where(c => c.RoomId == actor.RoomId)
            .OrderBy(c => c.Number)
            .ToListAsync(cancel);
        return Results.Ok(comments.Select(ToJson));
    }

    private static async Task<IResult> AddComment(
        NewComment request, ClaimsPrincipal user, AppDb db, Permissions permissions, TimeProvider clock, CancellationToken cancel)
    {
        var text = Trim(request.Text);
        if (!IsGoodText(text)) return BadText();
        if (!IsPosition(request.Point) || !IsPosition(request.Camera.Position) || !IsPosition(request.Camera.Target))
            return Results.Problem("A position is 3 numbers from -1e9 to 1e9.", statusCode: StatusCodes.Status400BadRequest);

        var actor = Tokens.ReadActor(user);
        if (!permissions.CanAdd(actor)) return Results.Forbid();

        await using var transaction = await db.Database.BeginTransactionAsync(cancel);
        if (!await RoomEndpoints.KeepActive(db, actor.RoomId, clock, cancel)) return Results.NotFound();

        // The room is locked now. An earlier request with this id has ended, and nobody else can add a
        // comment between the count below and the commit.
        if (request.RequestId is { } requestId)
        {
            var made = await db.Comments.Include(c => c.Replies).SingleOrDefaultAsync(
                c => c.RoomId == actor.RoomId && c.AuthorId == actor.GuestId && c.RequestId == requestId, cancel);
            if (made is not null) return Results.Ok(ToJson(made));
        }

        if (await db.Comments.CountAsync(c => c.RoomId == actor.RoomId, cancel) >= CommentsPerRoom)
            return Results.Problem("This room is full at 100 comments.", statusCode: StatusCodes.Status409Conflict);

        var room = await db.Rooms.SingleAsync(r => r.Id == actor.RoomId, cancel);
        var comment = new CommentEntity
        {
            RoomId = room.Id,
            Number = room.NextCommentNumber,
            Point = request.Point,
            CameraPosition = request.Camera.Position,
            CameraTarget = request.Camera.Target,
            Text = text,
            Status = CommentStatus.Open,
            AuthorId = actor.GuestId,
            AuthorName = await GuestName(db, actor, cancel),
            CreatedAt = clock.GetUtcNow(),
            RequestId = request.RequestId,
        };
        room.NextCommentNumber++;
        db.Comments.Add(comment); // This also gives it an Id.
        AddHistory(db, comment, comment.AuthorName, "added", clock);
        await SaveWithHistory(db, actor.RoomId, cancel);
        await transaction.CommitAsync(cancel);

        return Results.Ok(ToJson(comment));
    }

    private static async Task<IResult> ChangeComment(
        Guid id, CommentPatch request, ClaimsPrincipal user, AppDb db, Permissions permissions, TimeProvider clock, CancellationToken cancel)
    {
        var text = request.Text is null ? null : Trim(request.Text);
        var status = request.Status;
        if (text is null && status is null)
            return Results.Problem("Send a text, a status or both.", statusCode: StatusCodes.Status400BadRequest);
        if (text is not null && !IsGoodText(text)) return BadText();

        var actor = Tokens.ReadActor(user);
        await using var transaction = await db.Database.BeginTransactionAsync(cancel);
        if (!await RoomEndpoints.KeepActive(db, actor.RoomId, clock, cancel)) return Results.NotFound();

        var comment = await FindComment(db, id, actor, cancel);
        if (comment is null) return Results.NotFound();
        if (text is not null && !permissions.CanEditText(actor, comment)) return Results.Forbid();
        if (status is not null && !permissions.CanSetStatus(actor, comment)) return Results.Forbid();

        // Only a real change goes into the history.
        var guestName = await GuestName(db, actor, cancel);
        if (text is not null && text != comment.Text)
        {
            comment.Text = text;
            AddHistory(db, comment, guestName, "edited", clock);
            // Two lines saved together get their Sequence in any order, so save this one first.
            if (status is not null) await db.SaveChangesAsync(cancel);
        }
        if (status is not null && status != comment.Status)
        {
            comment.Status = status.Value;
            AddHistory(db, comment, guestName, status == CommentStatus.Resolved ? "resolved" : "reopened", clock);
        }
        await SaveWithHistory(db, actor.RoomId, cancel);
        await transaction.CommitAsync(cancel);

        return Results.Ok(ToJson(comment));
    }

    private static async Task<IResult> DeleteComment(
        Guid id, ClaimsPrincipal user, AppDb db, Permissions permissions, TimeProvider clock, CancellationToken cancel)
    {
        var actor = Tokens.ReadActor(user);
        await using var transaction = await db.Database.BeginTransactionAsync(cancel);
        if (!await RoomEndpoints.KeepActive(db, actor.RoomId, clock, cancel)) return Results.NotFound();

        var comment = await FindComment(db, id, actor, cancel);
        if (comment is null) return Results.NotFound();
        if (!permissions.CanDelete(actor, comment)) return Results.Forbid();

        db.Comments.Remove(comment); // Its replies go with it. Its history stays.
        AddHistory(db, comment, await GuestName(db, actor, cancel), "deleted", clock);
        await SaveWithHistory(db, actor.RoomId, cancel);
        await transaction.CommitAsync(cancel);

        return Results.NoContent();
    }

    private static async Task<IResult> AddReply(
        Guid id, NewReply request, ClaimsPrincipal user, AppDb db, Permissions permissions, TimeProvider clock, CancellationToken cancel)
    {
        var text = Trim(request.Text);
        if (!IsGoodText(text)) return BadText();

        var actor = Tokens.ReadActor(user);
        await using var transaction = await db.Database.BeginTransactionAsync(cancel);
        if (!await RoomEndpoints.KeepActive(db, actor.RoomId, clock, cancel)) return Results.NotFound();

        var comment = await FindComment(db, id, actor, cancel);
        if (comment is null) return Results.NotFound();
        if (!permissions.CanAdd(actor)) return Results.Forbid();

        if (request.RequestId is { } requestId)
        {
            var made = await db.Replies.SingleOrDefaultAsync(
                r => r.AuthorId == actor.GuestId && r.RequestId == requestId, cancel);
            if (made is not null)
                return made.CommentId == comment.Id
                    ? Results.Ok(ToJson(made))
                    : Results.Problem("This request id belongs to another reply.", statusCode: StatusCodes.Status400BadRequest);
        }

        // The replies were read after the room was locked, so nobody else can add one before the commit.
        if (comment.Replies.Count >= RepliesPerComment)
            return Results.Problem("This comment is full at 50 replies.", statusCode: StatusCodes.Status409Conflict);

        var reply = new ReplyEntity
        {
            CommentId = comment.Id,
            Text = text,
            AuthorId = actor.GuestId,
            AuthorName = await GuestName(db, actor, cancel),
            CreatedAt = clock.GetUtcNow(),
            RequestId = request.RequestId,
        };
        db.Replies.Add(reply);
        AddHistory(db, comment, reply.AuthorName, "replied", clock);
        await SaveWithHistory(db, actor.RoomId, cancel);
        await transaction.CommitAsync(cancel);

        return Results.Ok(ToJson(reply));
    }

    private static async Task<IResult> ListHistory(ClaimsPrincipal user, AppDb db, CancellationToken cancel)
    {
        var actor = Tokens.ReadActor(user);
        if (!await db.Rooms.AnyAsync(r => r.Id == actor.RoomId, cancel)) return Results.NotFound();

        var entries = await db.AuditEntries
            .Where(a => a.RoomId == actor.RoomId)
            .OrderByDescending(a => a.At).ThenByDescending(a => a.Sequence)
            .Take(HistoryLength)
            .Select(a => new HistoryEntry(a.Id, a.GuestName, a.Action, a.CommentId, a.CommentNumber, a.At))
            .ToListAsync(cancel);
        return Results.Ok(entries);
    }

    /// <summary>Null if it is deleted or in another room. The caller cannot tell which.</summary>
    private static Task<CommentEntity?> FindComment(AppDb db, Guid id, Actor actor, CancellationToken cancel) =>
        db.Comments.Include(c => c.Replies)
            .SingleOrDefaultAsync(c => c.Id == id && c.RoomId == actor.RoomId, cancel);

    private static Task<string> GuestName(AppDb db, Actor actor, CancellationToken cancel) =>
        db.Guests.Where(g => g.Id == actor.GuestId && g.RoomId == actor.RoomId).Select(g => g.Name).SingleAsync(cancel);

    private static void AddHistory(AppDb db, CommentEntity comment, string guestName, string action, TimeProvider clock) =>
        db.AuditEntries.Add(new AuditEntry
        {
            RoomId = comment.RoomId,
            GuestName = guestName,
            Action = action,
            CommentId = comment.Id,
            CommentNumber = comment.Number,
            At = clock.GetUtcNow(),
        });

    /// <summary>
    /// Saves, and deletes the oldest history that is too much for one room. Call it while the room is
    /// locked and before the commit, so that the count is right.
    /// </summary>
    private static async Task SaveWithHistory(AppDb db, Guid roomId, CancellationToken cancel)
    {
        await db.SaveChangesAsync(cancel);
        await db.AuditEntries
            .Where(a => a.RoomId == roomId)
            .OrderByDescending(a => a.At).ThenByDescending(a => a.Sequence)
            .Skip(HistoryPerRoom)
            .ExecuteDeleteAsync(cancel);
    }

    /// <summary>
    /// Removes spaces and line ends around the text. The web app's trim also removes the invisible
    /// character U+FEFF, and C#'s Trim does not.
    /// </summary>
    private static string Trim(string text)
    {
        var start = 0;
        var end = text.Length;
        while (start < end && IsSpace(text[start])) start++;
        while (end > start && IsSpace(text[end - 1])) end--;
        return text[start..end];

        static bool IsSpace(char c) => char.IsWhiteSpace(c) || c == '\uFEFF';
    }

    /// <summary>For a comment and a reply, after Trim. PostgreSQL cannot store the character \0.</summary>
    private static bool IsGoodText(string text) =>
        text.Length is >= 1 and <= CommentEntity.MaxTextLength && !text.Contains('\0');

    private static IResult BadText() =>
        Results.Problem("A text has 1 to 500 characters.", statusCode: StatusCodes.Status400BadRequest);

    /// <summary>The comparison is also false for infinity, which is how C# reads 1e999, and for NaN.</summary>
    private static bool IsPosition(double[] numbers) =>
        numbers.Length == 3 && numbers.All(n => Math.Abs(n) <= MaxCoordinate);

    private static Comment ToJson(CommentEntity c) => new(
        c.Id, c.Number, c.Point, new Camera(c.CameraPosition, c.CameraTarget), c.Text, c.Status,
        c.AuthorId, c.AuthorName, c.CreatedAt, c.Replies.OrderBy(r => r.CreatedAt).Select(ToJson));

    private static Reply ToJson(ReplyEntity r) => new(r.Id, r.Text, r.AuthorName, r.CreatedAt);
}
