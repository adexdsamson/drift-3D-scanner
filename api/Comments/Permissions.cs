using Drift.Api.Auth;
using Drift.Api.Data;

namespace Drift.Api.Comments;

// Who may do what with a comment. Each cell of this table has a test in api.tests/PermissionsTests.cs.
//
// Action            | Viewer | Reviewer own | Reviewer other | Lead own | Lead other
// Add or reply      | no     | yes          | yes (reply)    | yes      | yes
// Edit text         | no     | yes          | no             | yes      | no
// Resolve or reopen | no     | yes          | no             | yes      | yes
// Delete            | no     | no           | no             | yes      | yes
//
// "Own" means that this guest wrote the comment.
// Every action on a comment from another room is refused for every role.
// Each rule names the roles that may, so a role that is not named is refused.
public class Permissions
{
    // There is no comment to check here. For a reply, the endpoint has already looked for the
    // comment in this guest's room only.
    public virtual bool CanAdd(Actor a)
    {
        return a.Role == Role.Reviewer || a.Role == Role.Lead;
    }

    // Only the author, so a lead cannot change the words of someone else.
    public virtual bool CanEditText(Actor a, CommentEntity c)
    {
        if (!IsSameRoom(a, c)) return false;

        return IsOwn(a, c) && (a.Role == Role.Reviewer || a.Role == Role.Lead);
    }

    // A lead: any comment. A reviewer: only their own.
    public virtual bool CanSetStatus(Actor a, CommentEntity c)
    {
        if (!IsSameRoom(a, c)) return false;
        if (a.Role == Role.Lead) return true;

        return a.Role == Role.Reviewer && IsOwn(a, c);
    }

    // Only a lead. A reviewer cannot delete even their own comment.
    public virtual bool CanDelete(Actor a, CommentEntity c)
    {
        if (!IsSameRoom(a, c)) return false;

        return a.Role == Role.Lead;
    }

    private static bool IsSameRoom(Actor a, CommentEntity c) => c.RoomId == a.RoomId;

    private static bool IsOwn(Actor a, CommentEntity c) => c.AuthorId == a.GuestId;
}
