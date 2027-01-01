using Drift.Api.Data;

namespace Drift.Api.Rooms;

/// <summary>
/// The comments in every new room. The positions are on web/public/sample.ply, each seen from
/// inside the tunnel. Choose new ones when that file changes: RoomTests checks them. It is a real
/// mine, so the texts say only what the scan shows, and report no faults.
/// </summary>
public static class SampleComments
{
    public static CommentEntity[] For(Guest author, DateTimeOffset now)
    {
        return
        [
            Comment(1, [33.964, -53.415, 282.707], [31.56, -48.02, 282.9],
                "Timber post where the drift splits. Is it still straight? Compare it with the next scan.", CommentStatus.Open),
            Comment(2, [25.743, -46.235, 281.456], [29.34, -45.64, 282.8],
                "The ground drops about 6 m behind this edge. Keep people back.", CommentStatus.Open),
            Comment(3, [8.174, -21.064, 283.51], [11, -24.3, 282.7],
                "Frames along the entrance passage. Checked.", CommentStatus.Resolved),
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
