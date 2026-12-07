import { useCallback, useEffect, useRef, useState } from "react";
import {
  createPersonalBoard,
  createRoom,
  deletePersonalBoard,
  deleteRoomBoard,
  endMeeting,
  getCurrentUser,
  joinRoom,
  leaveRoom,
  listMyRooms,
  listMyPersonalBoards,
  login,
  logout,
  register,
  renameRoom,
} from "./services/authService.js";
import {
  connectSocket,
  disconnectSocket,
  getSocket,
  joinSocketRoom,
  leaveSocketRoom,
} from "./services/socketService.js";
import Whiteboard from "./App.jsx";

function AuthScreen({ onLogin, initialError }) {
  const [mode, setMode] = useState("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialError);
  const [duplicateLogin, setDuplicateLogin] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setDuplicateLogin(false);
    try {
      if (mode === "register") {
        await register({ displayName, email, password });
      }
      const result = await login({ email, password });
      onLogin(result);
    } catch (requestError) {
      if (requestError.code === "SESSION_ALREADY_ACTIVE") {
        setDuplicateLogin(true);
      } else {
        setError(requestError.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-card__mark" aria-hidden="true">W</div>
        <p className="eyebrow">Collaborative whiteboard</p>
        <h1 id="auth-title">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="auth-card__description">
          Sign in to open your saved boards and rooms.
        </p>
        {duplicateLogin && (
          <section className="auth-duplicate-session-card" role="alert">
            <h2>Account already signed in</h2>
            <p>
              This account has an active sign-in elsewhere. Sign out there or
              wait for the session to expire before trying again.
            </p>
          </section>
        )}
        <form className="auth-form" onSubmit={submit}>
          {mode === "register" && (
            <label>
              Display name
              <input
                autoComplete="name"
                minLength={2}
                maxLength={80}
                required
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </label>
          )}
          <label>
            Email
            <input
              autoComplete="email"
              type="email"
              maxLength={254}
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label>
            Password
            <input
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              type="password"
              minLength={mode === "register" ? 8 : 1}
              maxLength={128}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error && <p className="form-message form-message--error" role="alert">{error}</p>}
          <button className="primary-button auth-form__submit" type="submit" disabled={busy}>
            {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>
        <p className="auth-card__switch">
          {mode === "login" ? "New here?" : "Already have an account?"}{" "}
          <button
            type="button"
            onClick={() => {
              setMode((current) => current === "login" ? "register" : "login");
              setError("");
              setDuplicateLogin(false);
            }}
          >
            {mode === "login" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </section>
    </main>
  );
}

function formatUpdatedAt(value) {
  if (!value) return "Not saved yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not saved yet";
  return `Updated ${new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)}`;
}

function RoomDashboard({ token, user, onOpen, onLogout }) {
  const [recentBoards, setRecentBoards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [joinRoomError, setJoinRoomError] = useState("");
  const [personalBoardName, setPersonalBoardName] = useState("");
  const [roomName, setRoomName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [roomAction, setRoomAction] = useState("join");
  const [boardToDelete, setBoardToDelete] = useState(null);
  const [deletingBoard, setDeletingBoard] = useState(false);
  const activeMeeting = !loading && recentBoards.find((board) => (
    board.boardType === "room" &&
    board.status === "active" &&
    board.membershipStatus === "accepted"
  ));

  const loadBoards = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [roomResult, personalBoardResult] = await Promise.all([
        listMyRooms(token),
        listMyPersonalBoards(token),
      ]);
      const boards = [
        ...roomResult.rooms.map((room) => ({ ...room, boardType: "room" })),
        ...personalBoardResult.boards,
      ].sort((a, b) => new Date(b.updatedAt ?? b.createdAt) - new Date(a.updatedAt ?? a.createdAt));
      setRecentBoards(boards);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadBoards();
  }, [loadBoards]);

  useEffect(() => {
    const socket = getSocket();
    const handleRequest = ({ user }) => {
      setNotice(`${user?.displayName ?? "Someone"} requested to join a room. Open the room to review.`);
    };
    const handleAccepted = () => {
      setNotice("Your room access was approved.");
      void loadBoards();
    };
    const handleRejected = () => {
      setNotice("The host declined your room request.");
    };
    const handleEnded = ({ boardCopied }) => {
      void loadBoards();
      setNotice(boardCopied
        ? "The session ended. Your personal board copy is available in Recent boards."
        : "The meeting ended.");
    };
    const handleRenamed = () => {
      void loadBoards();
    };
    const handleHostUpdated = ({ hostId }) => {
      if (hostId !== user.id) return;
      setNotice("You are now the host of an active meeting.");
      void loadBoards();
    };
    socket.on("room:request", handleRequest);
    socket.on("room:accepted", handleAccepted);
    socket.on("room:rejected", handleRejected);
    socket.on("room:ended", handleEnded);
    socket.on("room:renamed", handleRenamed);
    socket.on("room:host:updated", handleHostUpdated);
    return () => {
      socket.off("room:request", handleRequest);
      socket.off("room:accepted", handleAccepted);
      socket.off("room:rejected", handleRejected);
      socket.off("room:ended", handleEnded);
      socket.off("room:renamed", handleRenamed);
      socket.off("room:host:updated", handleHostUpdated);
    };
  }, [loadBoards, user.id]);

  const handleCreatePersonalBoard = async (event) => {
    event.preventDefault();
    const boardName = personalBoardName.trim();
    if (!boardName) {
      setError("Enter a board name.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await createPersonalBoard(token, boardName);
      setPersonalBoardName("");
      await onOpen({ ...result.board, boardType: "personal" });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRoom = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await createRoom(token, roomName.trim() || undefined);
      setRoomName("");
      await onOpen({
        ...result.room,
        boardType: "room",
        status: "active",
        canDraw: true,
        thumbnail: null,
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    setJoinRoomError("");
    try {
      const result = await joinRoom(token, roomCode.trim());
      setRoomCode("");
      if (result.room.membershipStatus !== "accepted") {
        setNotice("Your request was sent. You can open the board after the host approves it.");
        return;
      }
      await loadBoards();
      await onOpen({ ...result.room, boardType: "room", status: "active" });
    } catch (requestError) {
      if (requestError.code === "ROOM_NOT_FOUND") {
        setJoinRoomError("This room no longer exists. You are not allowed to join it.");
      } else if (requestError.code === "ROOM_NOT_ACTIVE") {
        setJoinRoomError("This room has ended. You are not allowed to join it.");
      } else {
        setError(requestError.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenBoard = async (board) => {
    setError("");
    try {
      await onOpen(board);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const handleLeaveActiveMeeting = async () => {
    if (!activeMeeting || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await leaveRoom(token, activeMeeting.roomId);
      disconnectSocket();
      setNotice(result.room.status === "ended"
        ? "The meeting ended because no active members remained."
        : activeMeeting.role === "host"
          ? "You left the meeting. It will remain active for everyone else."
          : "You left the meeting.");
      await loadBoards();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const closeRoom = async (room) => {
    if (!window.confirm(`End "${room.roomName}"? Each member will receive a personal board copy.`)) {
      return;
    }
    setError("");
    try {
      await endMeeting(token, room.roomId);
      await loadBoards();
      setNotice("Session ended. Your personal board copy is available in Recent boards.");
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const confirmDeleteBoard = async () => {
    if (!boardToDelete || deletingBoard) return;
    setDeletingBoard(true);
    setError("");
    try {
      if (boardToDelete.boardType === "personal") {
        await deletePersonalBoard(token, boardToDelete.boardId);
      } else {
        await deleteRoomBoard(token, boardToDelete.roomId);
      }
      const deletedId = boardToDelete.boardType === "personal"
        ? boardToDelete.boardId
        : boardToDelete.roomId;
      setRecentBoards((current) => current.filter((board) => (
        board.boardType === "personal"
          ? board.boardId !== deletedId
          : board.roomId !== deletedId
      )));
      setNotice(`"${boardToDelete.boardName ?? boardToDelete.roomName}" was deleted.`);
      setBoardToDelete(null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDeletingBoard(false);
    }
  };

  return (
    <main className="room-home">
      <header className="room-home__header">
        <a className="brand-lockup" href="/" aria-label="Whiteboard home">
          <span className="brand-lockup__mark">W</span>
          <span>Whiteboard</span>
        </a>
        <div className="account-menu">
          <span>{user.displayName}</span>
          <button type="button" className="quiet-button" onClick={onLogout}>Sign out</button>
        </div>
      </header>

      <div className="room-home__content">
        <section className="room-home__intro">
          <p className="eyebrow">Your workspace</p>
          <h1>Your boards, all in one place.</h1>
          <p>Create a private board or collaborate in a room.</p>
        </section>

        <section className="room-actions" aria-label="Create a board or collaborate in a room">
          <form className="room-action-card" onSubmit={handleCreatePersonalBoard}>
            <span className="room-action-card__icon" aria-hidden="true">+</span>
            <div>
              <h2>Start a new board</h2>
              <p>A private whiteboard saved to your workspace.</p>
            </div>
            <label className="visually-hidden" htmlFor="new-board-name">Board name</label>
            <input
              id="new-board-name"
              autoComplete="off"
              required
              maxLength={80}
              placeholder="Board name"
              value={personalBoardName}
              onChange={(event) => setPersonalBoardName(event.target.value)}
            />
            <button className="primary-button" type="submit" disabled={busy || !personalBoardName.trim()}>
              Create board
            </button>
          </form>
          <section className="room-action-card room-action-card--join">
            <span className="room-action-card__icon room-action-card__icon--join" aria-hidden="true">↗</span>
            <div>
              <h2>Collaborate with others</h2>
              <p>Create a room or join with a room code.</p>
            </div>
            <div className="room-choice-switch" role="group" aria-label="Room action">
              <button
                className={roomAction === "create" ? "room-choice-switch__selected" : ""}
                type="button"
                aria-pressed={roomAction === "create"}
                onClick={() => {
                  setRoomAction("create");
                  setJoinRoomError("");
                }}
              >
                Create room
              </button>
              <button
                className={roomAction === "join" ? "room-choice-switch__selected" : ""}
                type="button"
                aria-pressed={roomAction === "join"}
                onClick={() => {
                  setRoomAction("join");
                  setJoinRoomError("");
                }}
              >
                Join room
              </button>
            </div>
            {roomAction === "create" ? (
              <form className="room-action-form" onSubmit={handleCreateRoom}>
                <label className="visually-hidden" htmlFor="new-room-title">Room name</label>
                <input
                  id="new-room-title"
                  maxLength={80}
                  placeholder="Room name (optional)"
                  value={roomName}
                  onChange={(event) => setRoomName(event.target.value)}
                />
                <button className="secondary-button" type="submit" disabled={busy}>
                  Create room
                </button>
              </form>
            ) : (
              <form className="room-action-form" onSubmit={handleJoin}>
                <label className="visually-hidden" htmlFor="room-code">Room code</label>
                <input
                  id="room-code"
                  maxLength={32}
                  placeholder="Room code"
                  value={roomCode}
                  onChange={(event) => {
                    setRoomCode(event.target.value);
                    setJoinRoomError("");
                  }}
                />
                <button className="secondary-button" type="submit" disabled={busy || !roomCode.trim()}>
                  Request access
                </button>
              </form>
            )}
            {joinRoomError && (
              <div className="room-not-found-card" role="alert">
                <strong>Room unavailable</strong>
                <span>{joinRoomError}</span>
              </div>
            )}
          </section>
        </section>

        {(error || notice) && (
          <div className={`dashboard-message ${error ? "dashboard-message--error" : ""}`} role={error ? "alert" : "status"}>
            {error || notice}
          </div>
        )}

        <section className="board-history" aria-labelledby="history-heading">
          <div className="board-history__heading">
            <div>
              <h2 id="history-heading">Recent boards</h2>
              <p>Your private boards, meeting archives, and active rooms.</p>
            </div>
            <button className="quiet-button" type="button" onClick={loadBoards} disabled={loading}>
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>

          {loading && recentBoards.length === 0 ? (
            <p className="history-empty">Loading your boards…</p>
          ) : recentBoards.length === 0 ? (
            <div className="history-empty">
              <strong>No boards yet</strong>
              <span>New and previously saved boards will appear here.</span>
            </div>
          ) : (
            <div className="board-grid">
              {recentBoards.map((board) => {
                const isPersonal = board.boardType === "personal";
                const boardId = isPersonal ? board.boardId : board.roomId;
                const boardName = isPersonal ? board.boardName : board.roomName;
                return (
                  <article className="board-card" key={`${board.boardType}-${boardId}`}>
                    <button
                      className="board-card__preview"
                      type="button"
                      onClick={() => void handleOpenBoard(board)}
                      aria-label={`Open ${boardName}`}
                    >
                      {board.thumbnail ? (
                        <img src={board.thumbnail} alt="" />
                      ) : (
                        <span className="board-card__blank" aria-hidden="true">W</span>
                      )}
                      {isPersonal ? (
                        <span className="room-status room-status--personal">
                          {board.archivedFromRoomId ? "Meeting archive" : "Personal"}
                        </span>
                      ) : (
                        <span className={`room-status room-status--${board.status}`}>
                          {board.status === "ended" ? "Ended" : "Active"}
                        </span>
                      )}
                    </button>
                    <div className="board-card__details">
                      <div className="board-card__title-row">
                        <h3 title={boardName}>{boardName}</h3>
                        <span className="board-card__role">
                          {isPersonal
                            ? board.archivedFromRoomId ? "Read-only archive" : "Personal"
                            : board.role}
                        </span>
                      </div>
                      <p>{formatUpdatedAt(board.updatedAt)}</p>
                      {!isPersonal && board.role === "host" && board.status === "active" && (
                        <p className="board-card__code">Room code: <strong>{board.roomCode}</strong></p>
                      )}
                      <div className="board-card__actions">
                        <button
                          className="primary-button"
                          type="button"
                          onClick={() => void handleOpenBoard(board)}
                        >
                          Open board
                        </button>
                        {!isPersonal && board.role === "host" && board.status === "active" && (
                          <button
                            className="text-button text-button--danger"
                            type="button"
                            onClick={() => void closeRoom(board)}
                          >
                            End session
                          </button>
                        )}
                        <button
                          className="text-button text-button--danger"
                          type="button"
                          disabled={!isPersonal && board.status === "active"}
                          title={!isPersonal && board.status === "active" ? "End the room before deleting its board." : "Delete this board"}
                          onClick={() => setBoardToDelete(board)}
                        >
                          {isPersonal && board.archivedFromRoomId ? "Delete archive" : "Delete board"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
      {boardToDelete && (
        <div className="delete-board-overlay">
          <section
            className="delete-board-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-board-title"
            aria-describedby="delete-board-description"
          >
            <p className="eyebrow">Permanent action</p>
            <h2 id="delete-board-title">Delete this board?</h2>
            <p id="delete-board-description">
              {boardToDelete.boardType === "personal"
                ? `"${boardToDelete.boardName}" and its saved drawings will be permanently removed from your database. This cannot be undone.`
                : `"${boardToDelete.roomName}" will be removed from your Recent boards. Other members may still retain their own copy.`}
            </p>
            {error && <p className="form-message form-message--error" role="alert">{error}</p>}
            <div className="delete-board-dialog__actions">
              <button
                className="quiet-button"
                type="button"
                disabled={deletingBoard}
                onClick={() => setBoardToDelete(null)}
              >
                Cancel
              </button>
              <button
                className="delete-board-confirm"
                type="button"
                disabled={deletingBoard}
                onClick={() => void confirmDeleteBoard()}
              >
                {deletingBoard ? "Deleting…" : "Delete permanently"}
              </button>
            </div>
          </section>
        </div>
      )}
      {activeMeeting && (
        <div className="delete-board-overlay">
          <section
            className="delete-board-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="resume-meeting-title"
            aria-describedby="resume-meeting-description"
          >
            <p className="eyebrow">Active meeting</p>
            <h2 id="resume-meeting-title">Stay in this meeting?</h2>
            <p id="resume-meeting-description">
              You are about to leave “{activeMeeting.roomName}”. Choose whether to leave it or stay in the meeting.
              {activeMeeting.role === "host" && " If other participants remain, host controls will pass to one of them and the meeting will continue."}
            </p>
            {error && <p className="form-message form-message--error" role="alert">{error}</p>}
            <div className="delete-board-dialog__actions">
              <button
                className="quiet-button"
                type="button"
                disabled={busy}
                onClick={() => void handleLeaveActiveMeeting()}
              >
                {busy ? "Leaving…" : "Leave meeting"}
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={busy}
                onClick={() => void handleOpenBoard(activeMeeting)}
              >
                Stay in meeting
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

export default function Root() {
  const [session, setSession] = useState(null);
  const [currentRoom, setCurrentRoom] = useState(null);
  const currentRoomRef = useRef(currentRoom);
  const [currentPersonalBoard, setCurrentPersonalBoard] = useState(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [initialError, setInitialError] = useState("");

  useEffect(() => {
    const token = sessionStorage.getItem("whiteboard-token");
    if (!token) {
      setLoadingSession(false);
      return;
    }
    getCurrentUser(token)
      .then(({ user }) => setSession({ token, user }))
      .catch((error) => {
        sessionStorage.removeItem("whiteboard-token");
        setInitialError(`Your saved sign-in has expired. ${error.message}`);
      })
      .finally(() => setLoadingSession(false));
  }, []);

  useEffect(() => {
    currentRoomRef.current = currentRoom;
  }, [currentRoom]);

  useEffect(() => {
    if (!session?.token || currentPersonalBoard) {
      disconnectSocket();
      return undefined;
    }
    connectSocket(session.token);
    const handlePageHide = () => disconnectSocket();
    const handlePageShow = (event) => {
      if (!event.persisted) return;
      connectSocket(session.token);
      const room = currentRoomRef.current;
      if (room?.status === "active" && room.membershipStatus === "accepted") {
        joinSocketRoom(room.roomId).catch((error) => {
          setInitialError(`Could not reconnect to the live room. ${error.message}`);
        });
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      disconnectSocket();
    };
  }, [currentPersonalBoard?.boardId, session?.token]);

  useEffect(() => {
    const socket = getSocket();
    const handleEnded = ({ roomId }) => {
      leaveSocketRoom(roomId);
      setCurrentRoom((current) => current?.roomId === roomId ? null : current);
    };
    const handleHostUpdated = ({ roomId, hostId }) => {
      setCurrentRoom((current) => {
        if (current?.roomId !== roomId) return current;
        return {
          ...current,
          hostId,
          role: hostId === session?.user.id
            ? "host"
            : current.role === "host" ? "participant" : current.role,
        };
      });
    };
    const handleRenamed = ({ roomId, roomName }) => {
      setCurrentRoom((current) => current?.roomId === roomId
        ? { ...current, roomName }
        : current);
    };
    socket.on("room:ended", handleEnded);
    socket.on("room:host:updated", handleHostUpdated);
    socket.on("room:renamed", handleRenamed);
    return () => {
      socket.off("room:ended", handleEnded);
      socket.off("room:host:updated", handleHostUpdated);
      socket.off("room:renamed", handleRenamed);
    };
  }, [session?.user.id]);

  const handleLogin = (result) => {
    sessionStorage.setItem("whiteboard-token", result.token);
    setSession(result);
    setInitialError("");
  };

  const updateCurrentRoom = useCallback((updates) => {
    setCurrentRoom((current) => current ? { ...current, ...updates } : current);
  }, []);

  const updateCurrentPersonalBoard = useCallback((updates) => {
    setCurrentPersonalBoard((current) => current ? { ...current, ...updates } : current);
  }, []);

  const handleRename = useCallback(async (name) => {
    if (!currentRoom || !name.trim()) throw new Error("Enter a board name.");
    const result = await renameRoom(session.token, currentRoom.roomId, name.trim());
    updateCurrentRoom(result.room);
    return result.room;
  }, [currentRoom, session, updateCurrentRoom]);

  const handleEndRoom = useCallback(async () => {
    if (!currentRoom) return;
    await endMeeting(session.token, currentRoom.roomId);
    leaveSocketRoom(currentRoom.roomId);
    setCurrentRoom(null);
  }, [currentRoom, session]);

  const handleLeaveRoom = useCallback(async () => {
    if (
      !currentRoom ||
      currentRoom.membershipStatus === "left"
    ) return;
    await leaveRoom(session.token, currentRoom.roomId);
    disconnectSocket();
  }, [currentRoom, session]);

  const handleLogout = async () => {
    try {
      await logout(session.token);
    } catch (error) {
      setInitialError(error.message);
    } finally {
      sessionStorage.removeItem("whiteboard-token");
      setCurrentRoom(null);
      setCurrentPersonalBoard(null);
      setSession(null);
    }
  };

  if (loadingSession) {
    return <main className="auth-page"><p>Loading your workspace…</p></main>;
  }
  if (!session) {
    return <AuthScreen onLogin={handleLogin} initialError={initialError} />;
  }
  if (currentRoom) {
    return (
      <Whiteboard
        token={session.token}
        currentUserId={session.user.id}
        room={currentRoom}
        onBack={() => {
          leaveSocketRoom(currentRoom.roomId);
          setCurrentRoom(null);
        }}
        onRoomUpdate={updateCurrentRoom}
        onRename={handleRename}
        onEndRoom={handleEndRoom}
        onLeaveRoom={handleLeaveRoom}
      />
    );
  }
  if (currentPersonalBoard) {
    return (
      <Whiteboard
        token={session.token}
        personalBoard={currentPersonalBoard}
        onBack={() => setCurrentPersonalBoard(null)}
        onPersonalBoardUpdate={updateCurrentPersonalBoard}
      />
    );
  }
  return (
    <RoomDashboard
      token={session.token}
      user={session.user}
      onOpen={async (board) => {
        if (board.boardType === "personal") setCurrentPersonalBoard(board);
        else {
          await joinSocketRoom(board.roomId);
          setCurrentRoom(board);
        }
      }}
      onLogout={handleLogout}
    />
  );
}
