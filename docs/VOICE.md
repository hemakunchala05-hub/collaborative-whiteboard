# Audio-only voice module

The voice module uses LiveKit Cloud for WebRTC media. Socket.IO remains the
application signaling channel for microphone-lock notifications; audio itself
does not pass through Socket.IO.

## Configuration

Set these variables in the server environment:

```env
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
```

Keep the API key and secret on the server only. Never expose them in Vite
variables or commit real credentials.

## API

- `POST /api/rooms/:roomId/voice-token` — authenticated accepted room members
  receive a short-lived LiveKit join token. Waiting, left, and non-member users
  are denied. A microphone-locked member receives a subscribe-only token.
- `PUT /api/rooms/:roomId/members/:userId/microphone-lock` with
  `{"locked":true|false}` — only the room host can set or clear a member's
  persistent microphone lock. Connected participants have their LiveKit
  publishing permission changed immediately; disconnected members receive the
  stored permission in their next token.

The `microphoneLocked` field is included in the room members response and
`voice:microphone-lock-updated` is emitted to the Socket.IO room.

## Client behavior

`client/src/services/voiceService.js` exports functions to request a room token,
connect/disconnect a LiveKit `Room`, attach remote audio, and control the local
microphone. Joining does not capture or publish microphone audio. The user must
call `setVoiceMicrophoneEnabled(room, true, microphoneLocked)` from an explicit
user action; browsers do not allow the host to activate another user's physical
microphone remotely. A host lock blocks publishing until the host clears it.

The active room's People popover shows Socket.IO presence, draw permission,
microphone state, and the presenter badge. Host controls can grant/revoke
drawing, lock/unlock another member's microphone, and assign the presenter.
Accepted members connect to LiveKit while viewing an active room, but their
microphone remains off until they explicitly enable it from their own People
row. The host can lock a member at any time; their local microphone is then
muted and cannot be re-enabled until unlocked.

LiveKit active-speaker events drive the speaking indicator. Socket.IO
remains responsible for member/presence updates and does not carry audio.
