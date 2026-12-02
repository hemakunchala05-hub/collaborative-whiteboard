# Socket.IO room events

Authenticated sockets join a user-scoped room (`user:<userId>`). A participant
requesting access to a room triggers `room:request` to the host's user-scoped
room, so the host can receive it from either the dashboard or while viewing the
whiteboard.

`room:request` payload:

```json
{
  "roomId": "room-id",
  "user": {
    "id": "requester-id",
    "displayName": "Participant"
  }
}
```

Hosts manage requests from the active whiteboard. The participant receives
`room:accepted` or `room:rejected` in their user-scoped room after the host
responds.

Both response events include the room and participant IDs:

```json
{
  "roomId": "room-id",
  "userId": "requester-id"
}
```

`room:participants:updated` is emitted to the room whenever authenticated
Socket.IO room presence changes. It contains unique user IDs for the accepted
members with at least one connected socket in the room. The members API also
includes an `isConnected` value based on this socket presence.

```json
{
  "roomId": "room-id",
  "userIds": ["connected-user-id"]
}
```

`room:members:updated` indicates that member permissions, microphone locks,
or presenter assignment changed; clients should refresh the members list.

Every successful room-board save broadcasts the latest snapshot to that room
as `room:board:updated`:

```json
{
  "roomId": "room-id",
  "board": {
    "objects": [],
    "thumbnail": "data:image/jpeg;base64,...",
    "version": 1,
    "updatedAt": "2026-12-01T00:00:00.000Z"
  }
}
```

Laser strokes are ephemeral and are relayed to other authorized room members
through `room:laser:update`. They are not written to the board database. The
sender follows with `room:laser:end` so recipients can display the stroke for
its selected duration.

```json
{
  "roomId": "room-id",
  "userId": "sender-id",
  "stroke": {
    "id": "stroke-id",
    "type": "laser",
    "points": [10, 20, 30, 40],
    "strokeWidth": 3,
    "opacity": 1,
    "tension": 0.45
  }
}
```

`room:laser:end` includes `roomId`, `userId`, `strokeId`, and `durationMs`.

When a host ends a session, each accepted or departed member receives an
independent personal board copy. The shared room and board records are then
removed; each owner can permanently delete their own copy from Recent boards.