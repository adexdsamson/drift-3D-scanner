using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Drift.Api.Auth;
using Drift.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace Drift.Api.Rooms;

// What the web app sends. A value with "= null" can be left out.
public record JoinRequest(string Code, string? GuestKey = null);
public record SessionRequest(string GuestKey, Role? ViewAs = null);
public record InviteRequest(Role Role);

// What it gets back.
public record JoinResponse(string GuestKey, string Token, Role Role);
public record SessionResponse(string Token, Role Role);
public record InviteResponse(string Code);

/// <summary>Rooms, guests and invites. The role always comes from the database or the signed token.</summary>
public static class RoomEndpoints
{
    private const int RoomsPerDay = 200;

    /// <summary>So that one person cannot take all of a day's rooms.</summary>
    private const int RoomsPerDayAndAddress = 10;

    // Many more than one review needs. They stop a person with a link from filling the database.
    private const int GuestsPerRoom = 100;
    private const int InvitesPerRoom = 100;

    /// <summary>Any fixed number. It names the lock that CreateRoom takes.</summary>
    private const long CreateRoomLock = 1;

    public static void MapRooms(this WebApplication app)
    {
        // These three are how a person gets a token, so they cannot ask for one.
        app.MapPost("/api/rooms", CreateRoom).AllowAnonymous();
        app.MapPost("/api/rooms/join", JoinRoom).AllowAnonymous();
        app.MapPost("/api/sessions", StartSession).AllowAnonymous();

        app.MapPost("/api/invites", CreateInvite)
            .RequireAuthorization(policy => policy.RequireRole(nameof(Role.Lead)));
    }

    private static async Task<IResult> CreateRoom(
        HttpContext context, AppDb db, Tokens tokens, SymmetricSecurityKey key, TimeProvider clock, CancellationToken cancel)
    {
        var now = clock.GetUtcNow();
        var today = new DateTimeOffset(now.UtcDateTime.Date, TimeSpan.Zero); // Midnight UTC.

        var creator = CreatorHash(RequestLimit.ClientKey(context.Connection.RemoteIpAddress), today, key);

        // Refuse before the lock below where possible, so that a flood of requests does not queue for it.
        if (await Refusal() is { } early) return early;

        // One at a time until the commit, or two requests could both count 199 rooms and both add one.
        // Both limits count the rooms that exist, so a request that fails or is refused uses up nothing.
        await using var transaction = await db.Database.BeginTransactionAsync(cancel);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({CreateRoomLock})", cancel);

        if (await Refusal() is { } refusal) return refusal;

        var room = new Room { Id = Guid.NewGuid(), CreatedAt = now, LastActiveAt = now, CreatorHash = creator };
        var (lead, guestKey) = NewGuest(room.Id, Role.Lead);

        // Nobody gets the sample author's key, so nobody can sign in as them.
        var (sampleAuthor, _) = NewGuest(room.Id, Role.Viewer);
        var comments = SampleComments.For(sampleAuthor, now);
        room.NextCommentNumber = comments.Length + 1;

        db.Rooms.Add(room);
        db.Guests.AddRange(lead, sampleAuthor);
        db.Comments.AddRange(comments);
        await db.SaveChangesAsync(cancel);
        await transaction.CommitAsync(cancel);

        return Results.Ok(new JoinResponse(guestKey, TokenFor(lead, lead.Role, tokens), lead.Role));

        async Task<IResult?> Refusal()
        {
            var roomsToday = db.Rooms.Where(r => r.CreatedAt >= today);
            if (await roomsToday.CountAsync(cancel) >= RoomsPerDay)
                return Results.Problem(
                    "No new rooms left today. Try again tomorrow.", statusCode: StatusCodes.Status429TooManyRequests);
            if (await roomsToday.CountAsync(r => r.CreatorHash == creator, cancel) >= RoomsPerDayAndAddress)
                return Results.Problem(
                    "This address has started 10 rooms today. Try again tomorrow.",
                    statusCode: StatusCodes.Status429TooManyRequests,
                    // The web app tells the two limits apart by this.
                    extensions: new Dictionary<string, object?> { ["reason"] = "address" });
            return null;
        }
    }

    /// <summary>
    /// Stands for one client on one day. Without the key nobody can find the address by trying them all,
    /// and the day in it means that the same client looks like another one tomorrow.
    /// </summary>
    private static string CreatorHash(string clientKey, DateTimeOffset day, SymmetricSecurityKey key) =>
        Convert.ToHexString(HMACSHA256.HashData(
            key.Key, Encoding.UTF8.GetBytes($"room creator {day:yyyy-MM-dd} {clientKey}")));

    private static async Task<IResult> JoinRoom(
        JoinRequest request, AppDb db, Tokens tokens, TimeProvider clock, CancellationToken cancel)
    {
        var codeHash = Secrets.Hash(request.Code);
        var invite = await db.Invites.SingleOrDefaultAsync(i => i.CodeHash == codeHash, cancel);
        if (invite is null) return Results.NotFound();

        await using var transaction = await db.Database.BeginTransactionAsync(cancel);
        if (!await KeepActive(db, invite.RoomId, clock, cancel)) return Results.NotFound();

        // A key from another room is not found here, so that person gets a second key for this room.
        var guestKey = request.GuestKey;
        var guest = guestKey is null ? null : await FindGuest(db, guestKey, invite.RoomId, cancel);
        if (guest is null)
        {
            // KeepActive locked the room, so two people cannot both become guest 100.
            if (await db.Guests.CountAsync(g => g.RoomId == invite.RoomId, cancel) >= GuestsPerRoom)
                return Results.Problem("This room has no place for more guests.", statusCode: StatusCodes.Status409Conflict);

            (guest, guestKey) = NewGuest(invite.RoomId, invite.Role);
            db.Guests.Add(guest);
        }
        else if (invite.Role > guest.Role)
        {
            // A better invite raises the role. A worse one changes nothing, or a lead who
            // opens their own viewer link would lose the room.
            guest.Role = invite.Role;
        }

        await db.SaveChangesAsync(cancel);
        await transaction.CommitAsync(cancel);

        return Results.Ok(new JoinResponse(guestKey!, TokenFor(guest, guest.Role, tokens), guest.Role));
    }

    private static async Task<IResult> StartSession(
        SessionRequest request, AppDb db, Tokens tokens, TimeProvider clock, CancellationToken cancel)
    {
        var keyHash = Secrets.Hash(request.GuestKey);
        var guest = await db.Guests.SingleOrDefaultAsync(g => g.KeyHash == keyHash, cancel);
        if (guest is null || !await KeepActive(db, guest.RoomId, clock, cancel)) return Results.NotFound();

        // "View as" can only lower the role.
        var role = request.ViewAs is { } viewAs && viewAs < guest.Role ? viewAs : guest.Role;
        return Results.Ok(new SessionResponse(TokenFor(guest, role, tokens), role));
    }

    private static async Task<IResult> CreateInvite(
        InviteRequest request, ClaimsPrincipal user, AppDb db, TimeProvider clock, CancellationToken cancel)
    {
        // Nobody can invite a second lead.
        if (request.Role is not (Role.Viewer or Role.Reviewer)) return Results.BadRequest();

        var actor = Tokens.ReadActor(user);
        await using var transaction = await db.Database.BeginTransactionAsync(cancel);
        // A token can live longer than its room.
        if (!await KeepActive(db, actor.RoomId, clock, cancel)) return Results.NotFound();

        if (await db.Invites.CountAsync(i => i.RoomId == actor.RoomId, cancel) >= InvitesPerRoom)
            return Results.Problem("This room has no more invites. Use an earlier link.", statusCode: StatusCodes.Status409Conflict);

        var code = Secrets.New();
        db.Invites.Add(new Invite { CodeHash = Secrets.Hash(code), RoomId = actor.RoomId, Role = request.Role });
        await db.SaveChangesAsync(cancel);
        await transaction.CommitAsync(cancel);

        return Results.Ok(new InviteResponse(code));
    }

    /// <summary>
    /// Notes that the room is in use. False if it no longer exists. In a transaction this also
    /// locks the room until the commit, so it cannot be deleted halfway.
    /// </summary>
    public static async Task<bool> KeepActive(AppDb db, Guid roomId, TimeProvider clock, CancellationToken cancel)
    {
        var now = clock.GetUtcNow();
        var changed = await db.Rooms.Where(r => r.Id == roomId)
            .ExecuteUpdateAsync(set => set.SetProperty(r => r.LastActiveAt, now), cancel);
        return changed == 1;
    }

    private static Task<Guest?> FindGuest(AppDb db, string guestKey, Guid roomId, CancellationToken cancel)
    {
        var keyHash = Secrets.Hash(guestKey);
        return db.Guests.SingleOrDefaultAsync(g => g.KeyHash == keyHash && g.RoomId == roomId, cancel);
    }

    /// <summary>A guest with a made-up name, and the key to give them. Only its hash is in the guest.</summary>
    private static (Guest Guest, string Key) NewGuest(Guid roomId, Role role)
    {
        string[] rocks = ["Basalt", "Granite", "Gneiss", "Marble", "Quartz", "Schist", "Shale", "Slate"];
        var key = Secrets.New();
        var guest = new Guest
        {
            Id = Guid.NewGuid(),
            RoomId = roomId,
            Name = $"{Random.Shared.GetItems(rocks, 1)[0]} {Random.Shared.Next(100, 1000)}",
            Role = role,
            KeyHash = Secrets.Hash(key),
        };
        return (guest, key);
    }

    private static string TokenFor(Guest guest, Role role, Tokens tokens) =>
        tokens.Create(new Actor(guest.Id, guest.RoomId, role));
}
