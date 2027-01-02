using System.Text.Json;
using System.Text.Json.Serialization;

namespace Drift.Api;

/// <summary>
/// A value is exactly one of the names in JSON, such as "open". The converter of .NET also takes
/// "OPEN", " open " and "open,resolved".
/// </summary>
public class ExactEnumConverter<T>(JsonNamingPolicy? naming = null) : JsonConverter<T> where T : struct, Enum
{
    public override T Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.String)
            foreach (var value in Enum.GetValues<T>())
                if (reader.ValueTextEquals(NameOf(value))) return value;
        throw new JsonException();
    }

    public override void Write(Utf8JsonWriter writer, T value, JsonSerializerOptions options) =>
        writer.WriteStringValue(NameOf(value));

    private string NameOf(T value) => naming?.ConvertName(value.ToString()) ?? value.ToString();
}
