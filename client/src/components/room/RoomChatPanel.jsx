import { ArrowLeft, MessageCircle, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getSocket } from "../../services/socketService.js";

function mergeMessages(current, incoming) {
  const messagesById = new Map(
    [...current, ...incoming].map((message) => [message.id, message]),
  );
  return [...messagesById.values()]
    .sort((first, second) => (
      new Date(first.createdAt) - new Date(second.createdAt)
    ))
    .slice(-100);
}

function formatMessageTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function RoomChatPanel({
  roomId,
  roomName,
  members,
  currentUserId,
  open,
  recipient,
  hasUnread,
  onToggle,
  onClose,
  onBackToRoom,
}) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const messagesEndRef = useRef(null);
  const recipientId = recipient?.userId ?? null;

  useEffect(() => {
    if (!open || !roomId) return undefined;
    let cancelled = false;
    const socket = getSocket();
    const conversationMatches = (message) => (
      message.roomId === roomId &&
      (recipientId
        ? (
            (message.senderId === currentUserId && message.recipientId === recipientId) ||
            (message.senderId === recipientId && message.recipientId === currentUserId)
          )
        : message.recipientId == null)
    );
    const handleMessage = (message) => {
      if (conversationMatches(message)) {
        setMessages((current) => mergeMessages(current, [message]));
        if (message.senderId !== currentUserId) {
          markConversationRead();
        }
      }
    };
    const markConversationRead = () => {
      socket.timeout(5000).emit(
        "room:chat:read",
        { roomId, recipientId },
        (timeoutError, result) => {
          if (timeoutError || !result?.ok) {
            setError(
              timeoutError
                ? "Could not update chat read status."
                : result?.error ?? "Could not update chat read status.",
            );
          }
        },
      );
    };

    setMessages([]);
    setDraft("");
    setLoading(true);
    setError("");
    socket.on("room:chat:message", handleMessage);
    socket.timeout(5000).emit(
      "room:chat:history",
      { roomId, recipientId },
      (timeoutError, result) => {
        if (cancelled) return;
        setLoading(false);
        if (timeoutError) {
          setError("Chat history could not be loaded. Try reopening chat.");
        } else if (!result?.ok) {
          setError(result?.error ?? "Chat history could not be loaded.");
        } else {
          setMessages((current) => mergeMessages(current, result.messages ?? []));
          markConversationRead();
        }
      },
    );

    return () => {
      cancelled = true;
      socket.off("room:chat:message", handleMessage);
    };
  }, [currentUserId, open, recipientId, roomId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  const sendMessage = (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    getSocket().timeout(5000).emit(
      "room:chat:send",
      { roomId, recipientId, text },
      (timeoutError, result) => {
        setSending(false);
        if (timeoutError) {
          setError("Message could not be sent. Check your connection and try again.");
        } else if (!result?.ok) {
          setError(result?.error ?? "Message could not be sent.");
        } else {
          setMessages((current) => mergeMessages(current, [result.message]));
          setDraft("");
        }
      },
    );
  };

  const getSenderName = (userId) => (
    userId === currentUserId
      ? "You"
      : members.find((member) => member.userId === userId)?.displayName ?? "Room member"
  );

  return (
    <div className="room-chat-widget">
      <button
        className="room-requests-trigger"
        type="button"
        aria-label={`Room chat${hasUnread ? ", unread messages" : ""}`}
        aria-expanded={open}
        aria-controls={open ? "room-chat-panel" : undefined}
        title="Room chat"
        onClick={onToggle}
      >
        <MessageCircle size={18} />
        {hasUnread && <span className="room-requests-trigger__dot" aria-hidden="true" />}
      </button>
      {open && (
        <section
          id="room-chat-panel"
          className="room-chat-panel"
          role="dialog"
          aria-labelledby="room-chat-title"
        >
          <header className="room-chat-panel__header">
            {recipient ? (
              <button
                className="room-requests-popover__close"
                type="button"
                aria-label="Back to room chat"
                title="Back to room chat"
                onClick={onBackToRoom}
              >
                <ArrowLeft size={17} />
              </button>
            ) : null}
            <div className="room-chat-panel__heading">
              <h2 id="room-chat-title">
                {recipient ? recipient.displayName : "Room chat"}
              </h2>
              <p>{recipient ? `Private chat · ${roomName}` : `Everyone · ${roomName}`}</p>
            </div>
            <button
              className="room-requests-popover__close"
              type="button"
              aria-label="Close chat"
              onClick={onClose}
            >
              <X size={17} />
            </button>
          </header>
          <div className="room-chat-panel__messages" role="log" aria-live="polite">
            {loading ? (
              <p className="room-requests-popover__empty">Loading messages…</p>
            ) : messages.length === 0 ? (
              <p className="room-requests-popover__empty">
                {recipient ? "Start a private conversation." : "No messages yet. Say hello to the room."}
              </p>
            ) : (
              messages.map((message) => (
                <article
                  className={`room-chat-message${message.senderId === currentUserId ? " is-own" : ""}`}
                  key={message.id}
                >
                  <div className="room-chat-message__meta">
                    <span>{getSenderName(message.senderId)}</span>
                    <time dateTime={message.createdAt}>
                      {formatMessageTime(message.createdAt)}
                    </time>
                  </div>
                  <p>{message.text}</p>
                </article>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>
          {error && <p className="room-chat-panel__error" role="alert">{error}</p>}
          <form className="room-chat-panel__composer" onSubmit={sendMessage}>
            <textarea
              aria-label={recipient ? `Message ${recipient.displayName}` : "Message everyone"}
              maxLength={2000}
              rows={2}
              placeholder={recipient ? "Message privately…" : "Message everyone…"}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button
              className="room-chat-panel__send"
              type="submit"
              aria-label="Send message"
              title="Send message"
              disabled={!draft.trim() || sending}
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
