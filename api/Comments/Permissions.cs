using Drift.Api.Auth;
using Drift.Api.Data;

namespace Drift.Api.Comments;

// The repository owner writes the rules here, and their tests in api.tests/PermissionsTests.cs.
// Until then every answer is no.
//
// Action            | Viewer | Reviewer own | Reviewer other | Lead own | Lead other
// Add or reply      | no     | yes          | yes (reply)    | yes      | yes
// Edit text         | no     | yes          | no             | yes      | no
// Resolve or reopen | no     | yes          | no             | yes      | yes
// Delete            | no     | no           | no             | yes      | yes
//
// Every action on a comment from another room is refused for every role.
public class Permissions
{
    public virtual bool CanAdd(Actor a) => false;

    public virtual bool CanEditText(Actor a, CommentEntity c) => false;

    public virtual bool CanSetStatus(Actor a, CommentEntity c) => false;

    public virtual bool CanDelete(Actor a, CommentEntity c) => false;
}
