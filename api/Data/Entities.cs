namespace Drift.Api.Data;

/// <summary>What a guest may do in a room. A higher number may do more.</summary>
public enum Role
{
    Viewer = 0,
    Reviewer = 1,
    Lead = 2,
}

public enum CommentStatus
{
    Open = 0,
    Resolved = 1,
}

/// <summary>One shared review. Everything else belongs to a room and is deleted with it.</summary>
public class Room
{
    public Guid Id { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset LastActiveAt { get; set; }

    /// <summary>
    /// Who started it, to count the rooms of one address on one day. A keyed hash, never the address.
    /// Null for a room from before this was noted.
    /// </summary>
    public string? CreatorHash { get; set; }

    /// <summary>The number for the next comment. It only goes up, so a deleted comment's number is never used again.</summary>
    public int NextCommentNumber { get; set; } = 1;
}

/// <summary>Lets a person join a room with a role. Only a hash of the code is stored, never the code.</summary>
public class Invite
{
    public required string CodeHash { get; set; }
    public Guid RoomId { get; set; }
    public Role Role { get; set; }
}

/// <summary>A person in a room. Only a hash of their key is stored, never the key.</summary>
public class Guest
{
    public Guid Id { get; set; }
    public Guid RoomId { get; set; }
    public required string Name { get; set; }
    public Role Role { get; set; }
    public required string KeyHash { get; set; }
}

/// <summary>A comment pinned to the scan. Each position is [x, y, z] in the scan file's coordinates.</summary>
public class CommentEntity
{
    public const int MaxTextLength = 500;

    public Guid Id { get; set; }
    public Guid RoomId { get; set; }

    /// <summary>Shown on the pin. Counts from 1 in each room.</summary>
    public int Number { get; set; }

    public required double[] Point { get; set; }
    public required double[] CameraPosition { get; set; }
    public required double[] CameraTarget { get; set; }
    public required string Text { get; set; }
    public CommentStatus Status { get; set; }

    /// <summary>The <see cref="Guest"/> who wrote it.</summary>
    public Guid AuthorId { get; set; }
    public required string AuthorName { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>
    /// Made by the web app for each post, and the same when it sends that post again. Null for a comment
    /// that came without one, or from before this was noted.
    /// </summary>
    public Guid? RequestId { get; set; }
    public List<ReplyEntity> Replies { get; set; } = [];
}

public class ReplyEntity
{
    public Guid Id { get; set; }
    public Guid CommentId { get; set; }
    public required string Text { get; set; }

    /// <summary>The <see cref="Guest"/> who wrote it. Null for a reply from before this was noted.</summary>
    public Guid? AuthorId { get; set; }
    public required string AuthorName { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>As <see cref="CommentEntity.RequestId"/>.</summary>
    public Guid? RequestId { get; set; }
}

/// <summary>One line of a room's history.</summary>
public class AuditEntry
{
    public Guid Id { get; set; }
    public Guid RoomId { get; set; }
    public required string GuestName { get; set; }
    public required string Action { get; set; }

    /// <summary>The comment it was about, if any. That comment may be deleted since, so this is not a foreign key.</summary>
    public Guid? CommentId { get; set; }

    /// <summary>That comment's number, to show also after it is deleted.</summary>
    public int? CommentNumber { get; set; }
    public DateTimeOffset At { get; set; }

    /// <summary>The database counts up for each new line, so it orders lines with the same time.</summary>
    public long Sequence { get; private set; }
}
