# Saved boards and room history

Sign in or create an account to see the board dashboard. A personal board is
private to its owner, requires a name, and does not create a room or start a
Socket.IO session. Collaborative rooms remain separate: users can create a
room or request to join one with its room code. Accepted room members can open
active or ended room boards; hosts can end a session from the board toolbar or
dashboard.

Personal and room board snapshots are saved automatically after edits with an
800 ms debounce. Personal boards use the authenticated HTTP API and database;
they do not use live room connections. A compact JPEG thumbnail is stored with
each snapshot and displayed on the dashboard. The server stores the current
Konva object data without restricting it to the older legacy drawing-element
schema.

Active rooms still honor drawing permissions. After a room has ended, every
accepted member can reopen and edit its board. Saves use a board version to
detect concurrent edits; on conflict, reload the board before continuing so a
stale snapshot cannot overwrite the newer one.

## API

- `GET /api/rooms/mine` — list rooms the authenticated user hosts or has been
  accepted into, including board thumbnails.
- `POST /api/boards` with `{"boardName":"..."}` — create a named personal board.
- `GET /api/boards/mine` — list the authenticated user's personal boards.
- `GET /api/boards/:boardId` — load an owned personal board.
- `PUT /api/boards/:boardId` — save `objects`, a JPEG `thumbnail`, and the
  `expectedVersion` returned by the previous load/save.
- `GET /api/rooms/:roomId/board` — load the snapshot for an accepted member.
- `PUT /api/rooms/:roomId/board` — save `objects`, a JPEG `thumbnail`, and the
  `expectedVersion` returned by the previous load/save.
- `PATCH /api/rooms/:roomId/name` with `{"roomName":"..."}` — rename a board;
  host-only.
- `POST /api/rooms` accepts an optional `roomName`.

Board snapshots are limited to 2,000 objects and 14 MiB of serialized object
data plus thumbnail. The larger JSON parser limit is scoped to board-save
routes; other API routes retain the 16 KiB limit.
