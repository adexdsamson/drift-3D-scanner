using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Drift.Api.Auth;
using Drift.Api.Comments;
using Drift.Api.Data;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Drift.Api.Tests;

// The JSON that the web app expects (web/src/types/comment.ts).
public record CameraJson(double[] Position, double[] Target);
public record ReplyJson(Guid Id, string Text, string AuthorName, DateTimeOffset CreatedAt);
public record CommentJson(
    Guid Id, int Number, double[] Point, CameraJson Camera, string Text, string Status,
    Guid AuthorId, string AuthorName, DateTimeOffset CreatedAt, ReplyJson[] Replies);
public record HistoryJson(
    Guid Id, string GuestName, string Action, Guid? CommentId, int? CommentNumber, DateTimeOffset At);

/// <summary>
/// Says yes to everything, except the one method named in Refused, and notes which were asked.
/// The real rules are not repeated here: PermissionsTests.cs is for those.
/// </summary>
public class TestPermissions(string? refused = null) : Permissions
{
    public List<string> Asked { get; } = [];

    public override bool CanAdd(Actor a) => Answer(nameof(CanAdd));
    public override bool CanEditText(Actor a, CommentEntity c) => Answer(nameof(CanEditText));
    public override bool CanSetStatus(Actor a, CommentEntity c) => Answer(nameof(CanSetStatus));
    public override bool CanDelete(Actor a, CommentEntity c) => Answer(nameof(CanDelete));

    private bool Answer(string method)
    {
        lock (Asked) Asked.Add(method);
        return method != refused;
    }
}

public class CommentTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private static readonly double[] Point = [600050.25, 5100010.5, 302];
    private static readonly object Camera = new { position = new[] { 1.5, 2, 3 }, target = new[] { 4, 5, 6.5 } };

    private readonly CancellationToken cancel = TestContext.Current.CancellationToken;

    /// <summary>With the real permissions.</summary>
    private readonly RoomClient real = new(api.CreateClient());

    /// <summary>Where every action is allowed.</summary>
    private readonly RoomClient client = ClientWith(api, new TestPermissions());

    private static RoomClient ClientWith(ApiFactory api, Permissions permissions) => new(api
        .WithWebHostBuilder(builder => builder.ConfigureTestServices(services => services.AddSingleton(permissions)))
        .CreateClient());

    // Who may do what. These use the real Permissions. The sample comments of a new room belong to
    // a sample author, so for every guest they are the comments of another.

    [Fact]
    public async Task Viewer_post_is_403()
    {
        var viewer = await NewViewer();

        var response = await real.Post("/api/comments", NewComment(), viewer);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(3, (await List(viewer)).Length);
    }

    [Theory]
    [InlineData("PATCH", "", """{"text":"Changed"}""")]
    [InlineData("PATCH", "", """{"status":"resolved"}""")]
    [InlineData("DELETE", "", null)]
    [InlineData("POST", "/replies", """{"text":"Hello"}""")]
    public async Task Viewer_cannot_change_a_comment(string method, string path, string? json)
    {
        var viewer = await NewViewer();
        var before = (await List(viewer))[0];

        var response = await real.Send(new HttpMethod(method), $"/api/comments/{before.Id}{path}", viewer, Json(json));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equivalent(before, (await List(viewer))[0], strict: true);
        Assert.Empty(await History(viewer));
    }

    [Fact]
    public async Task Reviewer_adds_a_comment_and_a_reply()
    {
        var reviewer = await NewReviewer((await real.CreateRoom()).Token);
        var sample = (await List(reviewer))[0];

        var added = await real.Post("/api/comments", NewComment("From a reviewer"), reviewer);
        var replied = await real.Post($"/api/comments/{sample.Id}/replies", new { text = "Seen" }, reviewer);

        Assert.Equal(HttpStatusCode.OK, added.StatusCode);
        Assert.Equal(HttpStatusCode.OK, replied.StatusCode);
        var comments = await List(reviewer);
        Assert.Equal("From a reviewer", comments[^1].Text);
        Assert.Equal("Seen", Assert.Single(comments[0].Replies).Text);
    }

    [Fact]
    public async Task Reviewer_cannot_delete_even_their_own_comment()
    {
        var reviewer = await NewReviewer((await real.CreateRoom()).Token);
        var own = await Add(reviewer, "Mine");

        var response = await real.Send(HttpMethod.Delete, $"/api/comments/{own.Id}", reviewer);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Contains(await List(reviewer), c => c.Id == own.Id);
    }

    [Fact]
    public async Task Reviewer_resolves_only_their_own_comment()
    {
        var reviewer = await NewReviewer((await real.CreateRoom()).Token);
        var sample = (await List(reviewer))[0];
        var own = await Add(reviewer, "Mine");

        var others = await real.Send(HttpMethod.Patch, $"/api/comments/{sample.Id}", reviewer, new { status = "resolved" });
        var mine = await real.Send(HttpMethod.Patch, $"/api/comments/{own.Id}", reviewer, new { status = "resolved" });

        Assert.Equal(HttpStatusCode.Forbidden, others.StatusCode);
        Assert.Equal(HttpStatusCode.OK, mine.StatusCode);
        var comments = await List(reviewer);
        Assert.Equal("open", comments[0].Status);
        Assert.Equal("resolved", comments[^1].Status);
    }

    [Fact]
    public async Task Lead_resolves_and_deletes_the_comment_of_another()
    {
        var lead = (await real.CreateRoom()).Token;
        var comment = await Add(await NewReviewer(lead), "From a reviewer");

        var resolved = await real.Send(HttpMethod.Patch, $"/api/comments/{comment.Id}", lead, new { status = "resolved" });
        Assert.Equal("resolved", (await RoomClient.Read<CommentJson>(resolved)).Status);

        var deleted = await real.Send(HttpMethod.Delete, $"/api/comments/{comment.Id}", lead);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.DoesNotContain(await List(lead), c => c.Id == comment.Id);
    }

    [Fact]
    public async Task Lead_edits_their_own_text_but_not_the_text_of_another()
    {
        var lead = (await real.CreateRoom()).Token;
        var own = await Add(lead, "From the lead");
        var others = await Add(await NewReviewer(lead), "From a reviewer");

        var editOwn = await real.Send(HttpMethod.Patch, $"/api/comments/{own.Id}", lead, new { text = "Changed" });
        var editOthers = await real.Send(HttpMethod.Patch, $"/api/comments/{others.Id}", lead, new { text = "Changed" });

        Assert.Equal(HttpStatusCode.OK, editOwn.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, editOthers.StatusCode);
        var comments = await List(lead);
        Assert.Equal("Changed", comments.Single(c => c.Id == own.Id).Text);
        Assert.Equal("From a reviewer", comments.Single(c => c.Id == others.Id).Text);
    }

    [Theory]
    [InlineData("POST", "", """{"text":"Hi","point":[1,2,3],"camera":{"position":[1,2,3],"target":[1,2,3]}}""")]
    [InlineData("POST", "/{id}/replies", """{"text":"Hi"}""")]
    [InlineData("PATCH", "/{id}", """{"text":"Changed"}""")]
    [InlineData("PATCH", "/{id}", """{"status":"resolved"}""")]
    [InlineData("DELETE", "/{id}", null)]
    public async Task Lead_who_views_as_viewer_can_only_read(string method, string path, string? json)
    {
        var lead = await real.CreateRoom();
        await Add(lead.Token, "From the lead");
        var own = (await List(lead.Token))[^1];
        path = "/api/comments" + path.Replace("{id}", own.Id.ToString());
        var asViewer = (await real.StartSession(lead.GuestKey, "Viewer")).Token;

        var refused = await real.Send(new HttpMethod(method), path, asViewer, Json(json));

        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equivalent(own, (await List(asViewer))[^1], strict: true);
        Assert.Equal("added", Assert.Single(await History(asViewer)).Action);
        // The lead's own token still works.
        Assert.True((await real.Send(new HttpMethod(method), path, lead.Token, Json(json))).IsSuccessStatusCode);
    }

    [Fact]
    public async Task Lead_who_views_as_reviewer_has_the_rights_of_a_reviewer()
    {
        var lead = await real.CreateRoom();
        var sample = (await List(lead.Token))[0];
        var asReviewer = (await real.StartSession(lead.GuestKey, "Reviewer")).Token;

        var added = await real.Post("/api/comments", NewComment(), asReviewer);
        var resolved = await real.Send(HttpMethod.Patch, $"/api/comments/{sample.Id}", asReviewer, new { status = "resolved" });
        var deleted = await real.Send(HttpMethod.Delete, $"/api/comments/{sample.Id}", asReviewer);

        Assert.Equal(HttpStatusCode.OK, added.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, resolved.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, deleted.StatusCode);
    }

    [Theory]
    [InlineData("CanAdd", "POST", "", """{"text":"Hi","point":[1,2,3],"camera":{"position":[1,2,3],"target":[1,2,3]}}""")]
    [InlineData("CanAdd", "POST", "/{id}/replies", """{"text":"Hi"}""")]
    [InlineData("CanEditText", "PATCH", "/{id}", """{"text":"Hi"}""")]
    [InlineData("CanSetStatus", "PATCH", "/{id}", """{"status":"resolved"}""")]
    [InlineData("CanDelete", "DELETE", "/{id}", null)]
    public async Task Each_endpoint_asks_its_own_permission(string permission, string method, string path, string? json)
    {
        var token = (await real.CreateRoom()).Token;
        path = "/api/comments" + path.Replace("{id}", (await List(token))[0].Id.ToString());
        var refuses = new TestPermissions(refused: permission);
        var allows = new TestPermissions();

        var refused = await ClientWith(api, refuses).Send(new HttpMethod(method), path, token, Json(json));
        var allowed = await ClientWith(api, allows).Send(new HttpMethod(method), path, token, Json(json));

        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.True(allowed.IsSuccessStatusCode);
        Assert.Equal([permission], refuses.Asked);
        Assert.Equal([permission], allows.Asked);
    }

    [Theory]
    [InlineData("CanEditText")]
    [InlineData("CanSetStatus")]
    public async Task Changing_text_and_status_needs_both_permissions(string refused)
    {
        var token = (await real.CreateRoom()).Token;
        var before = (await List(token))[0];

        var response = await ClientWith(api, new TestPermissions(refused))
            .Send(HttpMethod.Patch, $"/api/comments/{before.Id}", token, new { text = "Changed", status = "resolved" });

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equivalent(before, (await List(token))[0], strict: true);
    }

    [Theory]
    [InlineData("PATCH", "", """{"text":"Changed"}""")]
    [InlineData("DELETE", "", null)]
    [InlineData("POST", "/replies", """{"text":"Hello"}""")]
    public async Task Other_room_comment_is_404(string method, string path, string? json)
    {
        var mine = (await real.CreateRoom()).Token;
        var theirs = (await real.CreateRoom()).Token;
        var comment = (await List(theirs))[0];
        var permissions = new TestPermissions();

        var response = await ClientWith(api, permissions)
            .Send(new HttpMethod(method), $"/api/comments/{comment.Id}{path}", mine, Json(json));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Empty(permissions.Asked);
        Assert.Equivalent(comment, (await List(theirs))[0], strict: true);
    }

    [Theory]
    [InlineData("GET", "/api/comments")]
    [InlineData("POST", "/api/comments")]
    [InlineData("PATCH", "/api/comments/00000000-0000-0000-0000-000000000001")]
    [InlineData("DELETE", "/api/comments/00000000-0000-0000-0000-000000000001")]
    [InlineData("POST", "/api/comments/00000000-0000-0000-0000-000000000001/replies")]
    [InlineData("GET", "/api/history")]
    public async Task No_token_is_401(string method, string path)
    {
        var response = await client.Send(new HttpMethod(method), path, token: null);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // What a request may contain.

    [Fact]
    public async Task Text_501_is_400()
    {
        var token = (await client.CreateRoom()).Token;
        var path = $"/api/comments/{(await List(token))[0].Id}";
        var tooLong = new string('x', 501);

        Assert.Equal(HttpStatusCode.BadRequest, (await client.Post("/api/comments", NewComment(tooLong), token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.Post($"{path}/replies", new { text = tooLong }, token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await client.Send(HttpMethod.Patch, path, token, new { text = tooLong })).StatusCode);
    }

    [Theory]
    [InlineData("\"\"")]
    [InlineData("\"  \\n \"")]
    [InlineData("\"\\ufeff \\ufeff\"")] // An invisible character that JavaScript trims too.
    [InlineData("null")]
    [InlineData("5")]
    [InlineData("\"a\\u0000b\"")] // PostgreSQL cannot store this character.
    [InlineData("\"a\\ud800b\"")] // Half of a character.
    public async Task Bad_text_is_400(string text)
    {
        var token = (await client.CreateRoom()).Token;
        var path = $"/api/comments/{(await List(token))[0].Id}";
        var comment = Json($$"""{"text":{{text}},"point":[1,2,3],"camera":{"position":[1,2,3],"target":[1,2,3]} }""")!;
        object OnlyText() => Json($$"""{"text":{{text}} }""")!;

        Assert.Equal(HttpStatusCode.BadRequest, (await client.Post("/api/comments", comment, token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.Post($"{path}/replies", OnlyText(), token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.Send(HttpMethod.Patch, path, token, OnlyText())).StatusCode);
    }

    [Fact]
    public async Task Text_is_trimmed_before_it_is_measured()
    {
        var token = (await client.CreateRoom()).Token;
        var text = new string('x', 500);

        var padded = $" \uFEFF {text}\n\uFEFF";

        var comment = await Add(token, padded);
        var edited = await Patch(token, comment.Id, new { text = padded });
        var reply = await RoomClient.Read<ReplyJson>(
            await client.Post($"/api/comments/{comment.Id}/replies", new { text = padded }, token));

        Assert.Equal(text, comment.Text);
        Assert.Equal(text, edited.Text);
        Assert.Equal(text, reply.Text);
    }

    [Theory]
    [InlineData("[1,2]", "[1,2,3]", "[1,2,3]")]
    [InlineData("[1,2,3,4]", "[1,2,3]", "[1,2,3]")]
    [InlineData("[1,2,1e999]", "[1,2,3]", "[1,2,3]")] // Read as infinity.
    [InlineData("[1,2,null]", "[1,2,3]", "[1,2,3]")]
    [InlineData("[1,2,\"NaN\"]", "[1,2,3]", "[1,2,3]")]
    [InlineData("null", "[1,2,3]", "[1,2,3]")]
    [InlineData("[1000000001,2,3]", "[1,2,3]", "[1,2,3]")]
    [InlineData("[1,2,3]", "[1,-1000000001,3]", "[1,2,3]")]
    [InlineData("[1,2,3]", "[1,2,3]", "[1,2,1e300]")]
    [InlineData("[1,2,3]", "[1,2]", "[1,2,3]")]
    [InlineData("[1,2,3]", "[1,-1e999,3]", "[1,2,3]")]
    [InlineData("[1,2,3]", "[1,2,3]", "[]")]
    [InlineData("[1,2,3]", "[1,2,3]", "[1e999,2,3]")]
    [InlineData("[1,2,3]", "[1,2,3]", "null")]
    public async Task Bad_position_is_400(string point, string position, string target)
    {
        var token = (await client.CreateRoom()).Token;
        var body = Json($$"""{"text":"Hi","point":{{point}},"camera":{"position":{{position}},"target":{{target}} } }""")!;

        var response = await client.Post("/api/comments", body, token);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData("""{"status":"closed"}""")]
    [InlineData("""{"status":1}""")]
    [InlineData("""{"status":"1"}""")]
    [InlineData("""{"status":""}""")]
    [InlineData("""{"status":"OPEN"}""")]
    [InlineData("""{"status":" resolved "}""")]
    [InlineData("""{"status":"open,resolved"}""")]
    [InlineData("""{"status":"\ud800"}""")] // Half of a character.
    [InlineData("{}")]
    public async Task Bad_change_is_400(string json)
    {
        var token = (await client.CreateRoom()).Token;
        var comment = (await List(token))[0];

        var response = await client.Send(HttpMethod.Patch, $"/api/comments/{comment.Id}", token, Json(json));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    // What the endpoints do.

    [Fact]
    public async Task Added_comment_is_in_the_list()
    {
        var lead = await client.CreateRoom();
        var guestId = Guid.Parse(RoomClient.Claim(lead.Token, "guestId"));

        var added = await Add(lead.Token, "Loose bolt");

        Assert.Equal(4, added.Number);
        Assert.Equal(Point, added.Point);
        Assert.Equal([1.5, 2, 3], added.Camera.Position);
        Assert.Equal([4, 5, 6.5], added.Camera.Target);
        Assert.Equal("open", added.Status);
        Assert.Equal(guestId, added.AuthorId);
        Assert.NotEmpty(added.AuthorName);
        Assert.Empty(added.Replies);
        var list = await List(lead.Token);
        Assert.Equal([1, 2, 3, 4], list.Select(c => c.Number));
        Assert.Equal(added.Id, list[3].Id);
        Assert.Equal("resolved", list[2].Status);
    }

    [Fact]
    public async Task Author_and_status_in_the_request_are_ignored()
    {
        var token = (await client.CreateRoom()).Token;

        var response = await client.Post("/api/comments", new
        {
            text = "Hi",
            point = Point,
            camera = Camera,
            id = Guid.Empty,
            number = 99,
            status = "resolved",
            authorId = Guid.Empty,
            authorName = "Somebody else",
        }, token);

        var comment = await RoomClient.Read<CommentJson>(response);
        Assert.NotEqual(Guid.Empty, comment.Id);
        Assert.Equal(4, comment.Number);
        Assert.Equal("open", comment.Status);
        Assert.NotEqual(Guid.Empty, comment.AuthorId);
        Assert.NotEqual("Somebody else", comment.AuthorName);
    }

    [Fact]
    public async Task Patch_changes_only_what_it_names()
    {
        var token = (await client.CreateRoom()).Token;
        var comment = await Add(token, "Before");

        var resolved = await Patch(token, comment.Id, new { status = "resolved" });
        var edited = await Patch(token, comment.Id, new { text = " After " });
        await Patch(token, comment.Id, new { text = "After" }); // Changes nothing, so it is not in the history.
        var reopened = await Patch(token, comment.Id, new { status = "open" });

        Assert.Equal(("Before", "resolved"), (resolved.Text, resolved.Status));
        Assert.Equal(("After", "resolved"), (edited.Text, edited.Status));
        Assert.Equal(("After", "open"), (reopened.Text, reopened.Status));
        var history = await History(token);
        Assert.Equal(["reopened", "edited", "resolved", "added"], history.Select(h => h.Action));
        Assert.All(history, h => Assert.Equal((comment.Id, 4, comment.AuthorName), (h.CommentId, h.CommentNumber, h.GuestName)));
    }

    [Fact]
    public async Task Replies_are_in_the_order_they_were_made()
    {
        var token = (await client.CreateRoom()).Token;
        var comment = await Add(token, "Question");
        string[] texts = ["one", "two", "three", "four", "five"];

        foreach (var text in texts)
        {
            var reply = await RoomClient.Read<ReplyJson>(
                await client.Post($"/api/comments/{comment.Id}/replies", new { text = $" {text} " }, token));
            Assert.Equal(text, reply.Text);
            Assert.Equal(comment.AuthorName, reply.AuthorName);
        }

        Assert.Equal(texts, (await List(token))[3].Replies.Select(r => r.Text));
        Assert.Equal(texts, (await Patch(token, comment.Id, new { status = "resolved" })).Replies.Select(r => r.Text));
        Assert.Equal("replied", (await History(token))[1].Action);
    }

    [Fact]
    public async Task Delete_is_in_history()
    {
        var token = (await client.CreateRoom()).Token;
        var comment = await Add(token, "Wrong place");
        await client.Post($"/api/comments/{comment.Id}/replies", new { text = "Agreed" }, token);

        var response = await client.Send(HttpMethod.Delete, $"/api/comments/{comment.Id}", token);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(3, (await List(token)).Length);
        var history = await History(token);
        Assert.Equal(["deleted", "replied", "added"], history.Select(h => h.Action));
        Assert.All(history, h => Assert.Equal((comment.Id, 4), (h.CommentId, h.CommentNumber)));
        await using var db = api.OpenDb();
        Assert.False(await db.Replies.AnyAsync(r => r.CommentId == comment.Id, cancel));
    }

    [Fact]
    public async Task Patch_deleted_comment_is_404()
    {
        var token = (await client.CreateRoom()).Token;
        var path = $"/api/comments/{(await List(token))[0].Id}";
        await client.Send(HttpMethod.Delete, path, token);

        Assert.Equal(HttpStatusCode.NotFound,
            (await client.Send(HttpMethod.Patch, path, token, new { status = "resolved" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.Post($"{path}/replies", new { text = "Hi" }, token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.Send(HttpMethod.Delete, path, token)).StatusCode);
    }

    [Fact]
    public async Task Number_of_a_deleted_comment_is_not_used_again()
    {
        var token = (await client.CreateRoom()).Token;
        var comment = await Add(token, "First");
        await client.Send(HttpMethod.Delete, $"/api/comments/{comment.Id}", token);

        Assert.Equal(5, (await Add(token, "Second")).Number);
    }

    [Fact]
    public async Task Comment_101_is_409()
    {
        var token = (await client.CreateRoom()).Token;
        await FillRoom(token, 99);

        var comment100 = await Add(token, "Last");
        var comment101 = await client.Post("/api/comments", NewComment(), token);
        await client.Send(HttpMethod.Delete, $"/api/comments/{comment100.Id}", token);
        var afterDelete = await client.Post("/api/comments", NewComment(), token);

        Assert.Equal(HttpStatusCode.Conflict, comment101.StatusCode);
        Assert.Equal(HttpStatusCode.OK, afterDelete.StatusCode);
    }

    [Fact]
    public async Task Position_of_one_billion_is_allowed()
    {
        var token = (await client.CreateRoom()).Token;
        double[] far = [1e9, -1e9, 0];

        var response = await client.Post("/api/comments",
            new { text = "Far", point = far, camera = new { position = far, target = far } }, token);

        Assert.Equal(far, (await RoomClient.Read<CommentJson>(response)).Point);
    }

    [Fact]
    public async Task Reply_51_is_409()
    {
        var token = (await client.CreateRoom()).Token;
        var comments = await List(token);
        await AddReplies(comments[0].Id, 49);

        var reply50 = await Reply(token, comments[0].Id);
        var reply51 = await Reply(token, comments[0].Id);
        var otherComment = await Reply(token, comments[1].Id);

        Assert.Equal(HttpStatusCode.OK, reply50.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, reply51.StatusCode);
        Assert.Equal(HttpStatusCode.OK, otherComment.StatusCode);
        Assert.Equal(50, (await List(token))[0].Replies.Length);
        Assert.Equal(2, (await History(token)).Length);
    }

    [Fact]
    public async Task Reply_limit_holds_when_many_reply_at_once()
    {
        var token = (await client.CreateRoom()).Token;
        var comment = (await List(token))[0];
        await AddReplies(comment.Id, 45);

        var answers = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => Reply(token, comment.Id)));

        Assert.Equal(5, answers.Count(a => a.StatusCode == HttpStatusCode.OK));
        Assert.Equal(15, answers.Count(a => a.StatusCode == HttpStatusCode.Conflict));
    }

    [Fact]
    public async Task Viewer_reply_to_a_full_comment_is_403()
    {
        var viewer = await NewViewer();
        var comment = (await List(viewer))[0];
        await AddReplies(comment.Id, 50);

        var response = await real.Post($"/api/comments/{comment.Id}/replies", new { text = "Hi" }, viewer);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Comment_limit_and_numbers_hold_when_many_post_at_once()
    {
        var token = (await client.CreateRoom()).Token;
        await FillRoom(token, 90);

        var answers = await Task.WhenAll(
            Enumerable.Range(0, 20).Select(_ => client.Post("/api/comments", NewComment(), token)));

        Assert.Equal(10, answers.Count(a => a.StatusCode == HttpStatusCode.OK));
        Assert.Equal(10, answers.Count(a => a.StatusCode == HttpStatusCode.Conflict));
        Assert.Equal(Enumerable.Range(1, 100), (await List(token)).Select(c => c.Number));
    }

    [Fact]
    public async Task Every_change_keeps_the_room_active()
    {
        var token = (await client.CreateRoom()).Token;
        var roomId = RoomId(token);
        var comment = await Add(token, "Hi");

        foreach (var change in new Func<Task>[]
        {
            () => Add(token, "Hi"),
            () => Patch(token, comment.Id, new { text = "Changed" }),
            () => client.Post($"/api/comments/{comment.Id}/replies", new { text = "Hi" }, token),
            () => client.Send(HttpMethod.Delete, $"/api/comments/{comment.Id}", token),
        })
        {
            await using var db = api.OpenDb();
            var old = DateTimeOffset.UtcNow.AddDays(-6);
            await db.Rooms.Where(r => r.Id == roomId)
                .ExecuteUpdateAsync(set => set.SetProperty(r => r.LastActiveAt, old), cancel);

            await change();

            var room = await db.Rooms.SingleAsync(r => r.Id == roomId, cancel);
            Assert.InRange(room.LastActiveAt, DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow);
        }
    }

    [Fact]
    public async Task Everything_in_a_closed_room_is_404()
    {
        var token = (await client.CreateRoom()).Token;
        var roomId = RoomId(token);
        await using var db = api.OpenDb();
        await db.Rooms.Where(r => r.Id == roomId).ExecuteDeleteAsync(cancel);

        Assert.Equal(HttpStatusCode.NotFound, (await client.Send(HttpMethod.Get, "/api/comments", token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.Send(HttpMethod.Get, "/api/history", token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.Post("/api/comments", NewComment(), token)).StatusCode);
    }

    [Fact]
    public async Task History_has_the_newest_100_of_this_room_only()
    {
        var token = (await client.CreateRoom()).Token;
        var other = (await client.CreateRoom()).Token;
        await Add(other, "Elsewhere");
        var start = DateTimeOffset.UtcNow;
        await using var db = api.OpenDb();
        for (var i = 1; i <= 101; i++)
        {
            db.AuditEntries.Add(new AuditEntry
            {
                RoomId = RoomId(token),
                GuestName = $"Guest {i}",
                Action = "added",
                At = start.AddSeconds(i),
            });
        }
        await db.SaveChangesAsync(cancel);

        var history = await History(token);

        Assert.Equal(Enumerable.Range(2, 100).Reverse().Select(i => $"Guest {i}"), history.Select(h => h.GuestName));
    }

    [Fact]
    public async Task History_at_the_same_moment_has_the_last_saved_first()
    {
        var token = (await client.CreateRoom()).Token;
        var at = DateTimeOffset.UtcNow;
        // The newest id is saved first, so the ids can't give the order.
        Guid[] ids = [.. Enumerable.Range(1, 5).Select(i => Guid.CreateVersion7(at.AddSeconds(-i)))];
        await using var db = api.OpenDb();
        foreach (var id in ids)
        {
            db.AuditEntries.Add(new AuditEntry { Id = id, RoomId = RoomId(token), GuestName = "Guest", Action = "added", At = at });
            await db.SaveChangesAsync(cancel);
        }

        Assert.Equal(ids.Reverse(), (await History(token)).Select(h => h.Id));
    }

    [Fact]
    public async Task Text_and_status_changed_together_are_in_history_in_that_order()
    {
        // With a stopped clock both lines have the same time. Many, because a wrong order can be right by chance.
        await using var stopped = new ApiFactory { Clock = new StoppedClock(DateTimeOffset.UtcNow) };
        var http = new RoomClient(stopped.CreateClient());
        var token = (await http.CreateRoom()).Token;
        var comment = await RoomClient.Read<CommentJson>(await http.Post("/api/comments", NewComment(), token));

        for (var i = 0; i < 10; i++)
            await http.Send(HttpMethod.Patch, $"/api/comments/{comment.Id}", token,
                new { text = $"Text {i}", status = i % 2 == 0 ? "resolved" : "open" });

        var history = await RoomClient.Read<HistoryJson[]>(await http.Send(HttpMethod.Get, "/api/history", token));
        string[] twoRounds = ["reopened", "edited", "resolved", "edited"];
        Assert.Equal([.. Enumerable.Repeat(twoRounds, 5).SelectMany(x => x), "added"], history.Select(h => h.Action));
    }

    [Theory]
    [InlineData("add", 1)]
    [InlineData("edit and resolve", 2)]
    [InlineData("reply", 1)]
    [InlineData("delete", 1)]
    public async Task History_keeps_the_newest_500_of_a_room(string change, int added)
    {
        var token = (await client.CreateRoom()).Token;
        var other = (await client.CreateRoom()).Token;
        var comment = (await List(token))[0];
        await AddOldHistory(token, 500);
        await AddOldHistory(other, 501);

        if (change == "add") await Add(token, "Hi");
        else if (change == "edit and resolve") await Patch(token, comment.Id, new { text = "Changed", status = "resolved" });
        else if (change == "reply") await Reply(token, comment.Id);
        else await client.Send(HttpMethod.Delete, $"/api/comments/{comment.Id}", token);

        await using var db = api.OpenDb();
        var left = await db.AuditEntries.Where(a => a.RoomId == RoomId(token)).OrderBy(a => a.At).ToListAsync(cancel);
        Assert.Equal(500, left.Count);
        Assert.Equal($"Guest {added + 1}", left[0].GuestName); // The oldest went first.
        Assert.All(left[^added..], a => Assert.NotEqual("old", a.Action));
        Assert.Equal(501, await db.AuditEntries.CountAsync(a => a.RoomId == RoomId(other), cancel));
    }

    // The same request sent again, when its answer was lost.

    [Theory]
    [InlineData("comment")]
    [InlineData("reply")]
    public async Task Same_request_again_gives_the_first_one_back(string kind)
    {
        var token = (await real.CreateRoom()).Token;
        var post = Poster(kind, (await List(token))[0].Id);
        var id = Guid.NewGuid();

        var first = await PostedId(await post(token, id));
        var again = await PostedId(await post(token, id));
        var other = await PostedId(await post(token, Guid.NewGuid()));

        Assert.Equal(first, again);
        Assert.NotEqual(first, other);
        Assert.Equal(2, await Posted(token));
        Assert.Equal(2, (await History(token)).Length);
    }

    [Theory]
    [InlineData("comment")]
    [InlineData("reply")]
    public async Task Same_request_many_times_at_once_makes_one(string kind)
    {
        var token = (await real.CreateRoom()).Token;
        var post = Poster(kind, (await List(token))[0].Id);
        var id = Guid.NewGuid();

        var answers = await Task.WhenAll(Enumerable.Range(0, 10).Select(async _ => await PostedId(await post(token, id))));

        Assert.Single(answers.Distinct());
        Assert.Equal(1, await Posted(token));
    }

    [Theory]
    [InlineData("comment")]
    [InlineData("reply")]
    public async Task Request_id_of_another_person_gives_nothing_of_theirs(string kind)
    {
        var lead = (await real.CreateRoom()).Token;
        var reviewer = await NewReviewer(lead);
        var elsewhere = (await real.CreateRoom()).Token;
        var id = Guid.NewGuid();
        var first = await PostedId(await Poster(kind, (await List(lead))[0].Id)(lead, id));

        var sameRoom = await PostedId(await Poster(kind, (await List(lead))[0].Id)(reviewer, id));
        var otherRoom = await PostedId(await Poster(kind, (await List(elsewhere))[0].Id)(elsewhere, id));

        Assert.Equal(3, new[] { first, sameRoom, otherRoom }.Distinct().Count());
        Assert.Equal(2, await Posted(lead));
        Assert.Equal(1, await Posted(elsewhere));
    }

    [Theory]
    [InlineData("comment")]
    [InlineData("reply")]
    public async Task Same_request_again_still_needs_permission(string kind)
    {
        var joined = await real.CreateRoom();
        var post = Poster(kind, (await List(joined.Token))[0].Id);
        var id = Guid.NewGuid();
        await PostedId(await post(joined.Token, id));
        var asViewer = (await real.StartSession(joined.GuestKey, "Viewer")).Token;

        Assert.Equal(HttpStatusCode.Forbidden, (await post(asViewer, id)).StatusCode);
    }

    [Fact]
    public async Task Same_request_again_works_when_it_took_the_last_place()
    {
        var token = (await real.CreateRoom()).Token;
        var comment = (await List(token))[0];
        await FillRoom(token, 99);
        await AddReplies(comment.Id, 49);
        var id = Guid.NewGuid();

        foreach (var kind in new[] { "comment", "reply" })
        {
            var post = Poster(kind, comment.Id);
            var first = await PostedId(await post(token, id));
            Assert.Equal(first, await PostedId(await post(token, id)));
            Assert.Equal(HttpStatusCode.Conflict, (await post(token, Guid.NewGuid())).StatusCode);
        }
    }

    [Fact]
    public async Task Comment_given_back_is_as_it_is_now()
    {
        var token = (await real.CreateRoom()).Token;
        var post = Poster("comment", Guid.Empty);
        var id = Guid.NewGuid();
        var first = await PostedId(await post(token, id));
        await Reply(token, first);

        var again = await RoomClient.Read<CommentJson>(await post(token, id));

        Assert.Single(again.Replies);
    }

    [Fact]
    public async Task Request_id_of_a_reply_to_another_comment_is_400()
    {
        var token = (await real.CreateRoom()).Token;
        var comments = await List(token);
        var id = Guid.NewGuid();
        await PostedId(await Poster("reply", comments[0].Id)(token, id));

        var response = await Poster("reply", comments[1].Id)(token, id);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(1, await Posted(token));
    }

    [Fact]
    public async Task Posts_without_a_request_id_are_all_kept()
    {
        var token = (await real.CreateRoom()).Token;
        var comment = (await List(token))[0];

        foreach (var kind in new[] { "comment", "comment", "reply", "reply" })
            await PostedId(await Poster(kind, comment.Id)(token, null));

        Assert.Equal(4, await Posted(token));
    }

    /// <summary>Posts a comment, or a reply to this comment, with a request id.</summary>
    private Func<string, Guid?, Task<HttpResponseMessage>> Poster(string kind, Guid commentId) => (token, requestId) =>
        kind == "comment"
            ? real.Post("/api/comments", new { text = "Loose rock", point = Point, camera = Camera, requestId }, token)
            : real.Post($"/api/comments/{commentId}/replies", new { text = "Loose rock", requestId }, token);

    private record WithId(Guid Id);

    private static async Task<Guid> PostedId(HttpResponseMessage response) =>
        (await RoomClient.Read<WithId>(response)).Id;

    /// <summary>How many comments and replies the room has, without its 3 sample comments.</summary>
    private async Task<int> Posted(string token) => (await List(token)).Sum(c => 1 + c.Replies.Length) - 3;

    private async Task AddOldHistory(string token, int count)
    {
        var start = DateTimeOffset.UtcNow.AddDays(-1);
        await using var db = api.OpenDb();
        for (var i = 1; i <= count; i++)
            db.AuditEntries.Add(new AuditEntry { RoomId = RoomId(token), GuestName = $"Guest {i}", Action = "old", At = start.AddSeconds(i) });
        await db.SaveChangesAsync(cancel);
    }

    private static object NewComment(string text = "Loose rock") => new { text, point = Point, camera = Camera };

    /// <summary>Sends this text as it is, also when it is not what C# would write.</summary>
    private static object? Json(string? json) =>
        json is null ? null : new StringContent(json, Encoding.UTF8, MediaTypeHeaderValue.Parse("application/json"));

    private static Guid RoomId(string token) => Guid.Parse(RoomClient.Claim(token, "roomId"));

    private async Task<string> NewViewer()
    {
        var lead = await real.CreateRoom();
        return (await real.Join(await real.Invite(lead.Token, "Viewer"))).Token;
    }

    private async Task<string> NewReviewer(string leadToken) =>
        (await real.Join(await real.Invite(leadToken, "Reviewer"))).Token;

    private async Task<CommentJson> Add(string token, string text) =>
        await RoomClient.Read<CommentJson>(await client.Post("/api/comments", NewComment(text), token));

    private async Task<CommentJson> Patch(string token, Guid id, object change) =>
        await RoomClient.Read<CommentJson>(await client.Send(HttpMethod.Patch, $"/api/comments/{id}", token, change));

    private async Task<CommentJson[]> List(string token) =>
        await RoomClient.Read<CommentJson[]>(await real.Send(HttpMethod.Get, "/api/comments", token));

    private async Task<HistoryJson[]> History(string token) =>
        await RoomClient.Read<HistoryJson[]>(await real.Send(HttpMethod.Get, "/api/history", token));

    private Task<HttpResponseMessage> Reply(string token, Guid commentId) =>
        client.Post($"/api/comments/{commentId}/replies", new { text = "Hi" }, token);

    private async Task AddReplies(Guid commentId, int count)
    {
        await using var db = api.OpenDb();
        for (var i = 0; i < count; i++)
        {
            db.Replies.Add(new ReplyEntity
            {
                CommentId = commentId,
                Text = "Hi",
                AuthorName = "Test guest",
                CreatedAt = DateTimeOffset.UtcNow,
            });
        }
        await db.SaveChangesAsync(cancel);
    }

    /// <summary>Adds comments straight to the database until the room has this many.</summary>
    private async Task FillRoom(string token, int count)
    {
        await using var db = api.OpenDb();
        var room = await db.Rooms.SingleAsync(r => r.Id == RoomId(token), cancel);
        while (room.NextCommentNumber <= count)
        {
            db.Comments.Add(new CommentEntity
            {
                RoomId = room.Id,
                Number = room.NextCommentNumber++,
                Point = Point,
                CameraPosition = Point,
                CameraTarget = Point,
                Text = "Loose rock",
                AuthorId = Guid.Parse(RoomClient.Claim(token, "guestId")),
                AuthorName = "Test guest",
                CreatedAt = DateTimeOffset.UtcNow,
            });
        }
        await db.SaveChangesAsync(cancel);
    }
}
