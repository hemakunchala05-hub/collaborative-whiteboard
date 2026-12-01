import { Bell, Check, X } from "lucide-react";

export default function RoomRequestsDialog({
  roomName,
  requests,
  open,
  error,
  loading,
  processingRequest,
  onToggle,
  onAllow,
  onReject,
}) {
  const pendingCount = requests.length;

  return (
    <div className="room-requests-widget">
      <button
        className="room-requests-trigger"
        type="button"
        aria-label={`Room requests${pendingCount ? `, ${pendingCount} pending` : ""}`}
        aria-expanded={open}
        aria-controls={open ? "room-requests-popover" : undefined}
        title="Room requests"
        onClick={onToggle}
      >
        <Bell size={18} />
        {pendingCount > 0 && <span className="room-requests-trigger__dot" aria-hidden="true" />}
      </button>
      {open && (
        <section
          id="room-requests-popover"
          className="room-requests-popover"
          role="dialog"
          aria-labelledby="room-requests-title"
        >
          <header className="room-requests-popover__header">
            <div>
              <h2 id="room-requests-title">Join requests</h2>
              <p>{roomName}</p>
            </div>
            <button
              className="room-requests-popover__close"
              type="button"
              aria-label="Close join requests"
              onClick={onToggle}
            >
              <X size={17} />
            </button>
          </header>
          {error && <p className="room-requests-error" role="alert">{error}</p>}
          {loading ? (
            <p className="room-requests-popover__empty">Loading requests…</p>
          ) : requests.length === 0 ? (
            <p className="room-requests-popover__empty">There are no pending requests.</p>
          ) : (
            <ul className="room-requests-list">
              {requests.map((request) => {
                const isProcessing = processingRequest?.userId === request.userId;
                return (
                  <li className="room-requests-list__item" key={request.userId}>
                    <span className="room-requests-list__name">{request.displayName}</span>
                    <div className="room-requests-list__actions">
                      <button
                        className="room-request-allow"
                        type="button"
                        disabled={isProcessing}
                        onClick={() => onAllow(request)}
                      >
                        <Check size={14} />
                        {isProcessing && processingRequest.action === "allow" ? "Allowing…" : "Allow"}
                      </button>
                      <button
                        className="room-request-reject"
                        type="button"
                        disabled={isProcessing}
                        onClick={() => onReject(request)}
                      >
                        {isProcessing && processingRequest.action === "reject" ? "Rejecting…" : "No"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {error && !open && (
        <p className="room-requests-error room-requests-error--toast" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
