using System.Text.Json;
using System.Text.Json.Serialization;
using Drift.Api.Data;

namespace Drift.Api.Comments;

/// <summary>
/// A comment's status is exactly "open" or "resolved" in JSON. The converter of .NET also takes
/// "OPEN", " open " and "open,resolved".
/// </summary>
public class CommentStatusConverter : JsonConverter<CommentStatus>
{
    public override CommentStatus Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) =>
        reader.TokenType != JsonTokenType.String ? throw new JsonException()
        : reader.ValueTextEquals("open") ? CommentStatus.Open
        : reader.ValueTextEquals("resolved") ? CommentStatus.Resolved
        : throw new JsonException();

    public override void Write(Utf8JsonWriter writer, CommentStatus status, JsonSerializerOptions options) =>
        writer.WriteStringValue(status == CommentStatus.Open ? "open" : "resolved");
}
