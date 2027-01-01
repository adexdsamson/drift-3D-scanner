using Drift.Api.Auth;
using Drift.Api.Comments;
using Drift.Api.Data;

namespace Drift.Api.Tests;

/// <summary>
/// Checks every cell of the table in Permissions.cs. No database and no HTTP: these tests only ask
/// the rules a question and compare the answer.
/// </summary>
public class PermissionsTests
{
    private static readonly Guid Room = Guid.NewGuid();
    private static readonly Guid OtherRoom = Guid.NewGuid();
    private static readonly Guid Me = Guid.NewGuid();
    private static readonly Guid SomeoneElse = Guid.NewGuid();

    // A role that does not exist. C# allows this: an enum is a number underneath.
    private const Role BelowAllRoles = (Role)(-1);
    private const Role AboveAllRoles = (Role)3;

    private readonly Permissions permissions = new();

    // Adding and replying are the same question. It is not about one comment, so there is no "own".
    [Theory]
    [InlineData(Role.Viewer, false)]
    [InlineData(Role.Reviewer, true)]
    [InlineData(Role.Lead, true)]
    [InlineData(BelowAllRoles, false)]
    [InlineData(AboveAllRoles, false)]
    public void Add_or_reply(Role role, bool expected)
    {
        Assert.Equal(expected, permissions.CanAdd(Actor(role)));
    }

    [Theory]
    [InlineData(Role.Viewer, true, false)]
    [InlineData(Role.Viewer, false, false)]
    [InlineData(Role.Reviewer, true, true)]
    [InlineData(Role.Reviewer, false, false)]
    [InlineData(Role.Lead, true, true)]
    [InlineData(Role.Lead, false, false)]
    [InlineData(BelowAllRoles, true, false)]
    [InlineData(BelowAllRoles, false, false)]
    [InlineData(AboveAllRoles, true, false)]
    [InlineData(AboveAllRoles, false, false)]
    public void Edit_text(Role role, bool own, bool expected)
    {
        Assert.Equal(expected, permissions.CanEditText(Actor(role), Comment(own)));
    }

    [Theory]
    [InlineData(Role.Viewer, true, false)]
    [InlineData(Role.Viewer, false, false)]
    [InlineData(Role.Reviewer, true, true)]
    [InlineData(Role.Reviewer, false, false)]
    [InlineData(Role.Lead, true, true)]
    [InlineData(Role.Lead, false, true)]
    [InlineData(BelowAllRoles, true, false)]
    [InlineData(BelowAllRoles, false, false)]
    [InlineData(AboveAllRoles, true, false)]
    [InlineData(AboveAllRoles, false, false)]
    public void Resolve_or_reopen(Role role, bool own, bool expected)
    {
        Assert.Equal(expected, permissions.CanSetStatus(Actor(role), Comment(own)));
    }

    [Theory]
    [InlineData(Role.Viewer, true, false)]
    [InlineData(Role.Viewer, false, false)]
    [InlineData(Role.Reviewer, true, false)]
    [InlineData(Role.Reviewer, false, false)]
    [InlineData(Role.Lead, true, true)]
    [InlineData(Role.Lead, false, true)]
    [InlineData(BelowAllRoles, true, false)]
    [InlineData(BelowAllRoles, false, false)]
    [InlineData(AboveAllRoles, true, false)]
    [InlineData(AboveAllRoles, false, false)]
    public void Delete(Role role, bool own, bool expected)
    {
        Assert.Equal(expected, permissions.CanDelete(Actor(role), Comment(own)));
    }

    // CanAdd is not here because it gets no comment. For a reply, the endpoint looks for the comment
    // only in the caller's room: see Other_room_comment_is_404 in CommentTests.cs.
    [Theory]
    [InlineData(Role.Viewer, true)]
    [InlineData(Role.Viewer, false)]
    [InlineData(Role.Reviewer, true)]
    [InlineData(Role.Reviewer, false)]
    [InlineData(Role.Lead, true)]
    [InlineData(Role.Lead, false)]
    public void A_comment_in_another_room_is_always_refused(Role role, bool own)
    {
        var actor = Actor(role);
        var comment = Comment(own, OtherRoom);

        Assert.False(permissions.CanEditText(actor, comment));
        Assert.False(permissions.CanSetStatus(actor, comment));
        Assert.False(permissions.CanDelete(actor, comment));
    }

    private static Actor Actor(Role role) => new(Me, Room, role);

    private static CommentEntity Comment(bool own, Guid? room = null) => new()
    {
        RoomId = room ?? Room,
        AuthorId = own ? Me : SomeoneElse,
        AuthorName = "Guest",
        Text = "Loose rock",
        Point = [1, 2, 3],
        CameraPosition = [1, 2, 3],
        CameraTarget = [1, 2, 3],
    };
}
