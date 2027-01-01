using Drift.Api.Data;

namespace Drift.Api.Rooms;

/// <summary>
/// The comments in every new room. The positions are on web/public/sample.ply, each seen from
/// inside the tunnel. Choose new ones when that file changes: RoomTests checks them.
/// </summary>
public static class SampleComments
{
    public static CommentEntity[] For(Guest author, DateTimeOffset now)
    {
        return
        [
            Comment(1, [600052.527, 5100017.671, 303.2], [600049.2, 5100014.03, 303.18],
                "Seepage on the east wall, about 1.6 m above the floor.", CommentStatus.Open),
            Comment(2, [600038.063, 5100006.011, 305.755], [600035, 5100005.91, 302.8],
                "Loose rock in the roof near the bend. Check before entry.", CommentStatus.Open),
            Comment(3, [600050.015, 5100005.494, 301.5], [600045.5, 5100005.81, 303.26],
                "Rubble on the floor at the junction. Cleared.", CommentStatus.Resolved),
        ];

        CommentEntity Comment(int number, double[] point, double[] camera, string text, CommentStatus status) => new()
        {
            RoomId = author.RoomId,
            Number = number,
            Point = point,
            CameraPosition = camera,
            CameraTarget = point,
            Text = text,
            Status = status,
            AuthorId = author.Id,
            AuthorName = author.Name,
            CreatedAt = now,
        };
    }
}
