using Drift.Api.Data;

namespace Drift.Api.Auth;

/// <summary>Who makes a request. It comes only from the signed token, never from the request body.</summary>
public record Actor(Guid GuestId, Guid RoomId, Role Role);
