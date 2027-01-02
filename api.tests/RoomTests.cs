using System.Net;
using System.Net.Http.Json;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Drift.Api.Auth;
using Drift.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Drift.Api.Tests;

public class RoomTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private readonly RoomClient client = new(api.CreateClient());
    private readonly CancellationToken cancel = TestContext.Current.CancellationToken;

    [Fact]
    public async Task Creator_is_lead()
    {
        var lead = await client.CreateRoom();

        Assert.Equal("Lead", lead.Role);
        Assert.Equal("Lead", RoomClient.Claim(lead.Token, "role"));
        var guest = await FindGuest(lead.Token);
        Assert.Equal(Role.Lead, guest.Role);
        Assert.NotEmpty(guest.Name);
    }

    [Fact]
    public async Task New_room_has_three_sample_comments()
    {
        var lead = await client.CreateRoom();

        var roomId = RoomId(lead.Token);
        await using var db = api.OpenDb();
        var comments = await db.Comments.Where(c => c.RoomId == roomId).OrderBy(c => c.Number).ToListAsync(cancel);
        Assert.Equal([1, 2, 3], comments.Select(c => c.Number));
        Assert.Equal(4, (await db.Rooms.SingleAsync(r => r.Id == roomId, cancel)).NextCommentNumber);

        // It is a real mine, so nobody may take them for real reports.
        Assert.All(comments, c => Assert.StartsWith("Example: ", c.Text));

        // The author is a guest of the room, but not the lead.
        var author = await db.Guests.SingleAsync(g => g.Id == comments[0].AuthorId, cancel);
        Assert.Equal(roomId, author.RoomId);
        Assert.Equal(Role.Viewer, author.Role);
        Assert.NotEqual(RoomClient.Claim(lead.Token, "guestId"), author.Id.ToString());
        Assert.All(comments, c => Assert.Equal((author.Id, author.Name), (c.AuthorId, c.AuthorName)));
    }

    [Fact]
    public async Task Sample_comments_are_on_the_sample_scan()
    {
        var roomId = RoomId((await client.CreateRoom()).Token);
        await using var db = api.OpenDb();
        var comments = await db.Comments.Where(c => c.RoomId == roomId).ToListAsync(cancel);
        var scan = ReadSampleScan();

        // If this fails after a change of sample.ply, move the comments in api/Rooms/SampleComments.cs.
        Assert.All(comments, comment =>
        {
            Assert.InRange(scan.Min(p => Distance(p, comment.Point)), 0, 0.05);
            Assert.InRange(Distance(comment.CameraPosition, comment.Point), 1, 10);
            // Inside the tunnel, but not in the rock.
            Assert.InRange(scan.Min(p => Distance(p, comment.CameraPosition)), 0.5, 3);
            Assert.Equal(comment.Point, comment.CameraTarget);
        });
    }

    [Theory]
    [InlineData("Viewer")]
    [InlineData("Reviewer")]
    public async Task Join_uses_invite_role(string role)
    {
        var lead = await client.CreateRoom();

        var guest = await client.Join(await client.Invite(lead.Token, role));

        Assert.Equal(role, guest.Role);
        Assert.Equal(role, RoomClient.Claim(guest.Token, "role"));
        Assert.Equal(RoomId(lead.Token), RoomId(guest.Token));
        Assert.NotEqual(lead.GuestKey, guest.GuestKey);
    }

    [Fact]
    public async Task Join_ignores_a_role_in_the_request()
    {
        var lead = await client.CreateRoom();
        var code = await client.Invite(lead.Token, "Viewer");

        var response = await client.Post("/api/rooms/join", new { code, role = "Lead" });

        Assert.Contains("\"role\":\"Viewer\"", await response.Content.ReadAsStringAsync(cancel));
    }

    [Fact]
    public async Task Bad_code_is_404()
    {
        var response = await client.Post("/api/rooms/join", new { code = "wrong" });

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    // The person could also join again as a new guest with the better invite, so a better invite
    // may raise the role. A worse one must not lower it: a lead who opens their own viewer link
    // would lose the room.
    [Theory]
    [InlineData("Viewer", "Reviewer", "Reviewer")]
    [InlineData("Reviewer", "Viewer", "Reviewer")]
    public async Task Returning_guest_keeps_the_higher_role(string first, string second, string expected)
    {
        var lead = await client.CreateRoom();
        var before = await client.Join(await client.Invite(lead.Token, first));

        var after = await client.Join(await client.Invite(lead.Token, second), before.GuestKey);

        Assert.Equal(expected, after.Role);
        Assert.Equal(expected, RoomClient.Claim(after.Token, "role"));
        Assert.Equal(before.GuestKey, after.GuestKey);
        Assert.Equal(RoomClient.Claim(before.Token, "guestId"), RoomClient.Claim(after.Token, "guestId"));
        Assert.Equal(expected, (await client.StartSession(after.GuestKey)).Role);
    }

    [Fact]
    public async Task Lead_stays_lead_after_opening_an_invite()
    {
        var lead = await client.CreateRoom();

        var after = await client.Join(await client.Invite(lead.Token, "Viewer"), lead.GuestKey);

        Assert.Equal("Lead", after.Role);
    }

    [Fact]
    public async Task Key_from_another_room_gets_a_new_key()
    {
        var mine = await client.CreateRoom();
        var other = await client.CreateRoom();

        var joined = await client.Join(await client.Invite(other.Token, "Viewer"), mine.GuestKey);

        Assert.Equal("Viewer", joined.Role);
        Assert.Equal(RoomId(other.Token), RoomId(joined.Token));
        Assert.NotEqual(mine.GuestKey, joined.GuestKey);
        // The old key still opens the old room.
        Assert.Equal(RoomId(mine.Token), RoomId((await client.StartSession(mine.GuestKey)).Token));
    }

    [Fact]
    public async Task Unknown_key_joins_with_a_new_key()
    {
        var lead = await client.CreateRoom();

        var joined = await client.Join(await client.Invite(lead.Token, "Viewer"), "chosen by the caller");

        Assert.NotEqual("chosen by the caller", joined.GuestKey);
    }

    [Theory]
    [InlineData("Viewer", "Lead", "Viewer")]
    [InlineData("Viewer", "Reviewer", "Viewer")]
    [InlineData("Reviewer", "Lead", "Reviewer")]
    public async Task ViewAs_cannot_raise_role(string actual, string viewAs, string expected)
    {
        var lead = await client.CreateRoom();
        var guest = await client.Join(await client.Invite(lead.Token, actual));

        var session = await client.StartSession(guest.GuestKey, viewAs);

        Assert.Equal(expected, session.Role);
        Assert.Equal(expected, RoomClient.Claim(session.Token, "role"));
    }

    [Theory]
    [InlineData("Reviewer, Lead")] // .NET can read this as the number 3.
    [InlineData("viewer")]
    [InlineData(" Viewer ")]
    [InlineData("")]
    [InlineData("0")]
    [InlineData(0)]
    public async Task ViewAs_that_is_not_exactly_a_role_is_400(object viewAs)
    {
        var lead = await client.CreateRoom();

        var response = await client.Post("/api/sessions", new { guestKey = lead.GuestKey, viewAs });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task ViewAs_lowers_the_role_for_that_session_only()
    {
        var lead = await client.CreateRoom();

        var asViewer = await client.StartSession(lead.GuestKey, "Viewer");

        Assert.Equal("Viewer", asViewer.Role);
        var invite = await client.Post("/api/invites", new { role = "Viewer" }, asViewer.Token);
        Assert.Equal(HttpStatusCode.Forbidden, invite.StatusCode);
        Assert.Equal("Lead", (await client.StartSession(lead.GuestKey)).Role);
    }

    [Fact]
    public async Task Unknown_guest_key_is_404()
    {
        var response = await client.Post("/api/sessions", new { guestKey = "wrong" });

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Reviewer_cannot_create_invite()
    {
        var lead = await client.CreateRoom();
        var reviewer = await client.Join(await client.Invite(lead.Token, "Reviewer"));

        var response = await client.Post("/api/invites", new { role = "Reviewer" }, reviewer.Token);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Theory]
    [InlineData("Lead")]
    [InlineData("Reviewer, Lead")]
    [InlineData("-1")]
    [InlineData("viewer")]
    [InlineData(" Viewer ")]
    [InlineData("Viewer,Reviewer")]
    [InlineData(1)]
    [InlineData("Owner")]
    [InlineData(null)]
    public async Task Invite_for_another_role_is_400(object? role)
    {
        var lead = await client.CreateRoom();

        var response = await client.Post("/api/invites", new { role }, lead.Token);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData("/api/rooms/join")]
    [InlineData("/api/sessions")]
    public async Task Missing_code_or_key_is_400(string path)
    {
        Assert.Equal(HttpStatusCode.BadRequest, (await client.Post(path, new { })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await client.Post(path, new { code = (string?)null, guestKey = (string?)null })).StatusCode);
    }

    [Fact]
    public async Task Invite_for_a_deleted_room_is_404()
    {
        var lead = await client.CreateRoom();
        var roomId = RoomId(lead.Token);
        await using var db = api.OpenDb();
        await db.Rooms.Where(r => r.Id == roomId).ExecuteDeleteAsync(cancel);

        var response = await client.Post("/api/invites", new { role = "Viewer" }, lead.Token);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Only_hashes_are_stored()
    {
        var lead = await client.CreateRoom();
        var code = await client.Invite(lead.Token, "Viewer");

        // 128 bits in hexadecimal, and a SHA-256 hash in hexadecimal.
        Assert.Matches("^[0-9A-F]{32}$", lead.GuestKey);
        Assert.Matches("^[0-9A-F]{32}$", code);
        var roomId = RoomId(lead.Token);
        await using var db = api.OpenDb();
        Assert.Matches("^[0-9A-F]{64}$", (await FindGuest(lead.Token)).KeyHash);
        Assert.Matches("^[0-9A-F]{64}$", (await db.Invites.SingleAsync(i => i.RoomId == roomId, cancel)).CodeHash);
    }

    [Fact]
    public async Task Using_a_room_keeps_it_active()
    {
        var lead = await client.CreateRoom();
        var code = await client.Invite(lead.Token, "Viewer");
        var roomId = RoomId(lead.Token);

        foreach (var use in new Func<Task>[]
        {
            () => client.Join(code),
            () => client.StartSession(lead.GuestKey),
            () => client.Invite(lead.Token, "Viewer"),
        })
        {
            await using var db = api.OpenDb();
            var old = DateTimeOffset.UtcNow.AddDays(-6);
            await db.Rooms.Where(r => r.Id == roomId)
                .ExecuteUpdateAsync(set => set.SetProperty(r => r.LastActiveAt, old), cancel);

            await use();

            var room = await db.Rooms.SingleAsync(r => r.Id == roomId, cancel);
            Assert.InRange(room.LastActiveAt, DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow);
        }
    }

    [Fact]
    public async Task Room_201_today_is_429()
    {
        await using var full = await ApiWithRooms(today: 199, yesterday: 5);
        var http = full.CreateClient();

        var room200 = await http.PostAsync("/api/rooms", null, cancel);
        var room201 = await http.PostAsync("/api/rooms", null, cancel);

        Assert.Equal(HttpStatusCode.OK, room200.StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, room201.StatusCode);
    }

    [Fact]
    public async Task Room_limit_holds_when_many_ask_at_once()
    {
        await using var full = await ApiWithRooms(today: 195, yesterday: 0);
        var http = full.CreateClient();

        var answers = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => http.PostAsync("/api/rooms", null, cancel)));

        Assert.Equal(5, answers.Count(a => a.StatusCode == HttpStatusCode.OK));
        Assert.Equal(15, answers.Count(a => a.StatusCode == HttpStatusCode.TooManyRequests));
    }

    [Fact]
    public async Task Full_day_is_refused_without_waiting_for_the_lock()
    {
        await using var full = await ApiWithRooms(today: 200, yesterday: 0);
        var http = full.CreateClient();
        await using var db = full.OpenDb();
        await using var transaction = await db.Database.BeginTransactionAsync(cancel);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(1)", cancel); // The lock that CreateRoom takes.

        var answer = await http.PostAsync("/api/rooms", null, cancel).WaitAsync(TimeSpan.FromSeconds(10), cancel);

        Assert.Equal(HttpStatusCode.TooManyRequests, answer.StatusCode);
    }

    [Fact]
    public async Task Room_11_today_from_one_address_is_429_and_says_why()
    {
        await using var noon = await ApiWithRooms(today: 0, yesterday: 0);
        var http = noon.CreateClient();

        var first10 = await CreateRooms(http, 10);
        var room11 = await http.PostAsync("/api/rooms", null, cancel);
        var otherAddress = await CreateRooms(noon.CreateClient(), 1);

        Assert.All(first10, status => Assert.Equal(HttpStatusCode.OK, status));
        Assert.Equal(HttpStatusCode.TooManyRequests, room11.StatusCode);
        var problem = await room11.Content.ReadFromJsonAsync<JsonElement>(cancel);
        Assert.Equal("address", problem.GetProperty("reason").GetString());
        Assert.Contains("10 rooms", problem.GetProperty("detail").GetString());
        Assert.Equal([HttpStatusCode.OK], otherAddress);
    }

    [Fact]
    public async Task Full_day_does_not_blame_the_address()
    {
        await using var full = await ApiWithRooms(today: 200, yesterday: 0);

        var answer = await full.CreateClient().PostAsync("/api/rooms", null, cancel);

        var problem = await answer.Content.ReadFromJsonAsync<JsonElement>(cancel);
        Assert.False(problem.TryGetProperty("reason", out _));
        Assert.Contains("No new rooms left today", problem.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Address_limit_holds_when_many_ask_at_once_and_refusals_use_up_nothing()
    {
        await using var noon = await ApiWithRooms(today: 0, yesterday: 0);
        var http = noon.CreateClient();

        var answers = await Task.WhenAll(Enumerable.Range(0, 30).Select(_ => http.PostAsync("/api/rooms", null, cancel)));

        Assert.Equal(10, answers.Count(a => a.StatusCode == HttpStatusCode.OK));
        Assert.Equal(20, answers.Count(a => a.StatusCode == HttpStatusCode.TooManyRequests));
        await using var db = noon.OpenDb();
        Assert.Equal(10, await db.Rooms.CountAsync(cancel)); // All that the limit of 200 counts.
    }

    [Fact]
    public async Task Address_can_start_rooms_again_the_next_day()
    {
        var clock = new MovingClock(new DateTimeOffset(2027, 1, 2, 23, 59, 59, TimeSpan.Zero));
        await using var late = new ApiFactory { Clock = clock };
        var http = late.CreateClient();
        await CreateRooms(http, 10);
        Assert.Equal([HttpStatusCode.TooManyRequests], await CreateRooms(http, 1));

        clock.Now = clock.Now.AddSeconds(1); // Midnight UTC.

        Assert.Equal([HttpStatusCode.OK], await CreateRooms(http, 1));
    }

    [Fact]
    public async Task One_ip_v6_network_shares_the_address_limit()
    {
        await using var noon = await ApiWithRooms(today: 0, yesterday: 0);
        var http = noon.CreateDefaultClient();

        for (var i = 1; i <= 10; i++) Assert.Equal(HttpStatusCode.OK, await CreateFrom($"2001:db8:1:2::{i}"));
        Assert.Equal(HttpStatusCode.TooManyRequests, await CreateFrom("2001:db8:1:2:ffff::1"));
        Assert.Equal(HttpStatusCode.OK, await CreateFrom("2001:db8:1:3::1"));

        async Task<HttpStatusCode> CreateFrom(string address)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/api/rooms");
            request.Headers.Add("X-Forwarded-For", address);
            return (await http.SendAsync(request, cancel)).StatusCode;
        }
    }

    [Fact]
    public async Task Address_is_stored_only_as_a_keyed_hash()
    {
        var http = api.CreateDefaultClient();
        http.DefaultRequestHeaders.Add("X-Forwarded-For", "198.51.100.77");
        var roomId = RoomId((await new RoomClient(http).CreateRoom()).Token);

        await using var db = api.OpenDb();
        var creator = (await db.Rooms.SingleAsync(r => r.Id == roomId, cancel)).CreatorHash;
        Assert.Matches("^[0-9A-F]{64}$", creator);
        // There are few addresses, so a hash without a key could be reversed by trying them all.
        Assert.NotEqual(Secrets.Hash("198.51.100.77"), creator);
    }

    [Theory]
    [InlineData(null, HttpStatusCode.OK)]
    [InlineData(ApiFactory.SiteUrl, HttpStatusCode.OK)]
    [InlineData("https://other.example", HttpStatusCode.Forbidden)]
    [InlineData("null", HttpStatusCode.Forbidden)] // What a browser sends from a sandboxed frame.
    public async Task Page_on_another_site_cannot_create_a_room(string? origin, HttpStatusCode expected)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/rooms");
        if (origin is not null) request.Headers.Add("Origin", origin);

        var response = await api.CreateClient().SendAsync(request, cancel);

        Assert.Equal(expected, response.StatusCode);
    }

    [Fact]
    public async Task Guest_101_is_409_but_a_known_guest_can_return()
    {
        var lead = await client.CreateRoom();
        var code = await client.Invite(lead.Token, "Viewer");
        var roomId = RoomId(lead.Token);
        await using var db = api.OpenDb();
        // The room has the lead and the sample author.
        for (var i = 0; i < 97; i++)
            db.Guests.Add(new Guest { RoomId = roomId, Name = "Test guest", KeyHash = Guid.NewGuid().ToString() });
        await db.SaveChangesAsync(cancel);

        var guest100 = await client.Join(code);
        var guest101 = await client.Post("/api/rooms/join", new { code });

        Assert.Equal(HttpStatusCode.Conflict, guest101.StatusCode);
        Assert.Equal(guest100.GuestKey, (await client.Join(code, guest100.GuestKey)).GuestKey);
        Assert.Equal(100, await db.Guests.CountAsync(g => g.RoomId == roomId, cancel));
    }

    [Fact]
    public async Task Invite_101_is_409()
    {
        var lead = await client.CreateRoom();
        var roomId = RoomId(lead.Token);
        await using var db = api.OpenDb();
        for (var i = 0; i < 99; i++) db.Invites.Add(new Invite { RoomId = roomId, CodeHash = Guid.NewGuid().ToString() });
        await db.SaveChangesAsync(cancel);

        await client.Invite(lead.Token, "Viewer");
        var invite101 = await client.Post("/api/invites", new { role = "Viewer" }, lead.Token);

        Assert.Equal(HttpStatusCode.Conflict, invite101.StatusCode);
    }

    /// <summary>Its own API and database, where it is always noon, with some rooms made before.</summary>
    private async Task<ApiFactory> ApiWithRooms(int today, int yesterday)
    {
        var noon = new DateTimeOffset(2027, 1, 2, 12, 0, 0, TimeSpan.Zero);
        var factory = new ApiFactory { Clock = new StoppedClock(noon) };
        factory.StartServer();
        await using var db = factory.OpenDb();
        // The first and the last moment that count as today and as yesterday.
        AddRooms(today, noon.AddHours(-12));
        AddRooms(yesterday, noon.AddHours(-12).AddSeconds(-1));
        await db.SaveChangesAsync(cancel);
        return factory;

        void AddRooms(int count, DateTimeOffset createdAt)
        {
            for (var i = 0; i < count; i++) db.Rooms.Add(new Room { CreatedAt = createdAt, LastActiveAt = createdAt });
        }
    }

    private async Task<List<HttpStatusCode>> CreateRooms(HttpClient http, int count)
    {
        var answers = new List<HttpStatusCode>();
        for (var i = 0; i < count; i++) answers.Add((await http.PostAsync("/api/rooms", null, cancel)).StatusCode);
        return answers;
    }

    private class MovingClock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static Guid RoomId(string token) => Guid.Parse(RoomClient.Claim(token, "roomId"));

    private async Task<Guest> FindGuest(string token)
    {
        var id = Guid.Parse(RoomClient.Claim(token, "guestId"));
        await using var db = api.OpenDb();
        return await db.Guests.SingleAsync(g => g.Id == id, cancel);
    }

    private static double Distance(double[] a, double[] b) =>
        Math.Sqrt(a.Zip(b, (p, q) => (p - q) * (p - q)).Sum());

    /// <summary>The points of web/public/sample.ply. It must have x, y and z as doubles, then the colour.</summary>
    private static List<double[]> ReadSampleScan([CallerFilePath] string thisFile = "")
    {
        var file = Path.Combine(Path.GetDirectoryName(thisFile)!, "../web/public/sample.ply");
        ReadOnlySpan<byte> bytes = File.ReadAllBytes(file);
        var end = "end_header\n"u8;
        var start = bytes.IndexOf(end) + end.Length;
        var header = Encoding.ASCII.GetString(bytes[..start]);
        Assert.Contains("binary_little_endian", header);
        Assert.EndsWith("property double x\nproperty double y\nproperty double z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n", header);

        var points = new List<double[]>();
        for (var i = start; i < bytes.Length; i += 27)
            points.Add([BitConverter.ToDouble(bytes[i..]), BitConverter.ToDouble(bytes[(i + 8)..]), BitConverter.ToDouble(bytes[(i + 16)..])]);
        return points;
    }
}
