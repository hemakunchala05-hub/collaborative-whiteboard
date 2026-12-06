import {
  Crown,
  MessageCircle,
  Mic,
  MicOff,
  Pencil,
  PencilOff,
  Users,
  X,
} from "lucide-react";

function getInitials(displayName) {
  return displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

export default function RoomParticipantsPopover({
  roomName,
  members,
  currentUserId,
  isHost,
  open,
  loading,
  error,
  voiceState,
  voiceError,
  actionBusy,
  onToggle,
  onToggleDrawing,
  onToggleMicrophoneLock,
  onTogglePresenter,
  onToggleOwnMicrophone,
  onChat,
  unreadPrivateChatIds = new Set(),
}) {
  const connectedCount = members.filter((member) => member.isConnected).length;
  const sortedMembers = [...members].sort((first, second) => (
    Number(second.isConnected) - Number(first.isConnected) ||
    Number(second.role === "host") - Number(first.role === "host") ||
    first.displayName.localeCompare(second.displayName)
  ));

  return (
    <div className="room-participants-widget">
      <button
        className="room-requests-trigger"
        type="button"
        aria-label={`Participants, ${connectedCount} connected`}
        aria-expanded={open}
        aria-controls={open ? "room-participants-popover" : undefined}
        title="Participants"
        onClick={onToggle}
      >
        <Users size={18} />
      </button>
      {open && (
        <section
          id="room-participants-popover"
          className="room-participants-popover"
          role="dialog"
          aria-labelledby="room-participants-title"
        >
          <header className="room-requests-popover__header">
            <div>
              <h2 id="room-participants-title">People</h2>
              <p>{connectedCount} of {members.length} connected · {roomName}</p>
            </div>
            <button
              className="room-requests-popover__close"
              type="button"
              aria-label="Close participants"
              onClick={onToggle}
            >
              <X size={17} />
            </button>
          </header>
          {error && <p className="room-requests-error" role="alert">{error}</p>}
          {voiceError && (
            <p className="room-participants-voice-error" role="status">
              Voice unavailable: {voiceError}
            </p>
          )}
          {!voiceError && voiceState !== "connected" && (
            <p className="room-participants-voice-state" role="status">
              {voiceState === "connecting" ? "Connecting to voice…" : "Voice is disconnected."}
            </p>
          )}
          {loading ? (
            <p className="room-requests-popover__empty">Loading participants…</p>
          ) : members.length === 0 ? (
            <p className="room-requests-popover__empty">No participants have joined yet.</p>
          ) : (
            <ul className="room-participants-list">
              {sortedMembers.map((member) => {
                const isSelf = member.userId === currentUserId;
                const isBusy = actionBusy?.userId === member.userId;
                const speaking = member.isSpeaking;
                const microphoneEnabled = member.isMicrophoneEnabled;
                const hasMicrophoneStatus = typeof microphoneEnabled === "boolean";
                const status = !member.isConnected
                  ? "Offline"
                  : member.microphoneLocked
                    ? "Mic locked"
                    : !hasMicrophoneStatus
                      ? "Mic status unavailable"
                      : microphoneEnabled
                        ? "Mic on"
                        : "Muted";

                return (
                  <li
                    className={`room-participant${speaking ? " room-participant--speaking" : ""}`}
                    key={member.userId}
                  >
                    <span className="room-participant__avatar" aria-hidden="true">
                      {getInitials(member.displayName)}
                    </span>
                    <span className="room-participant__identity">
                      <span className="room-participant__name">
                        {member.displayName}{isSelf ? " (you)" : ""}
                      </span>
                      <span className="room-participant__badges">
                        <span className={`room-participant__connection${member.isConnected ? " is-online" : ""}`}>
                          <span aria-hidden="true" />
                          {member.isConnected ? "Connected" : "Offline"}
                        </span>
                        {member.isPresenter && (
                          <span className="room-participant__presenter-badge">
                            <Crown size={11} /> Presenter
                          </span>
                        )}
                        <span className="room-participant__mic-status">
                          {member.microphoneLocked
                            ? <MicOff size={12} aria-hidden="true" />
                            : hasMicrophoneStatus && microphoneEnabled
                            ? <Mic size={12} aria-hidden="true" />
                            : hasMicrophoneStatus
                              ? <MicOff size={12} aria-hidden="true" />
                              : null}
                          {status}
                        </span>
                        {speaking && (
                          <span className="room-participant__speaking-status">Speaking</span>
                        )}
                      </span>
                    </span>
                    <span className="room-participant__actions">
                      {isHost && member.role !== "host" && (
                        <>
                          <button
                            className={`room-participant__action${member.canDraw ? " is-enabled" : ""}`}
                            type="button"
                            aria-label={`${member.canDraw ? "Disable" : "Allow"} drawing for ${member.displayName}`}
                            title={member.canDraw ? "Disable drawing" : "Allow drawing"}
                            disabled={isBusy}
                            onClick={() => onToggleDrawing(member)}
                          >
                            {member.canDraw
                              ? <Pencil size={15} />
                              : <PencilOff size={15} />}
                          </button>
                          <button
                            className={`room-participant__action${member.microphoneLocked ? " is-locked" : ""}`}
                            type="button"
                            aria-label={`${member.microphoneLocked ? "Unlock" : "Lock"} microphone for ${member.displayName}`}
                            title={member.microphoneLocked ? "Unlock microphone" : "Lock microphone"}
                            disabled={isBusy}
                            onClick={() => onToggleMicrophoneLock(member)}
                          >
                            {member.microphoneLocked ? <MicOff size={15} /> : <Mic size={15} />}
                          </button>
                          <button
                            className={`room-participant__action${member.isPresenter ? " is-enabled" : ""}`}
                            type="button"
                            aria-label={`${member.isPresenter ? "Remove" : "Assign"} presenter badge ${member.isPresenter ? "from" : "to"} ${member.displayName}`}
                            title={member.isPresenter ? "Remove presenter badge" : "Assign presenter badge"}
                            disabled={isBusy}
                            onClick={() => onTogglePresenter(member)}
                          >
                            <Crown size={15} />
                          </button>
                        </>
                      )}
                      {!isSelf && (
                        <button
                          className="room-participant__action"
                          type="button"
                          aria-label={`Chat privately with ${member.displayName}${unreadPrivateChatIds.has(member.userId) ? ", unread messages" : ""}`}
                          title="Chat privately"
                          onClick={() => onChat(member)}
                        >
                          <MessageCircle size={15} />
                          {unreadPrivateChatIds.has(member.userId) && (
                            <span className="room-requests-trigger__dot" aria-hidden="true" />
                          )}
                        </button>
                      )}
                      {isSelf && !member.microphoneLocked && (
                        <button
                          className={`room-participant__action${microphoneEnabled ? " is-enabled" : ""}`}
                          type="button"
                          aria-label={`${microphoneEnabled ? "Mute" : "Unmute"} your microphone`}
                          title={microphoneEnabled ? "Mute microphone" : "Unmute microphone"}
                          disabled={voiceState !== "connected" || isBusy}
                          onClick={onToggleOwnMicrophone}
                        >
                          {microphoneEnabled ? <Mic size={15} /> : <MicOff size={15} />}
                        </button>
                      )}
                      {isSelf && member.microphoneLocked && (
                        isHost ? (
                          <button
                            className="room-participant__action is-locked"
                            type="button"
                            aria-label="Unlock your microphone"
                            title="Unlock your microphone"
                            disabled={isBusy}
                            onClick={() => onToggleMicrophoneLock(member)}
                          >
                            <MicOff size={15} />
                          </button>
                        ) : (
                          <button
                            className="room-participant__action is-locked"
                            type="button"
                            aria-label="Your microphone is locked by the host"
                            title="Your microphone is locked by the host"
                            disabled
                          >
                            <MicOff size={15} />
                          </button>
                        )
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
