import {
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  LogOut,
  Menu,
  MousePointer2,
  Pencil,
  Play,
  Redo2,
  Undo2,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";

export default function TopNavigation({
  boardName = "Untitled board",
  canRename = false,
  onRename,
  onBack,
  onEndRoom,
  onLeaveRoom,
  canLeaveRoom = false,
  leaveRoomLabel = "Leave room",
  roomCode,
  isHost = false,
  showShare = false,
  roomIsActive = false,
  readOnly = false,
  readOnlyMessage = "Read-only: drawing disabled by host",
  saveState,
  saveError,
  onRetrySave,
  onReloadBoard,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onExport,
  isExporting,
  exportError,
}) {
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(boardName);
  const [renameError, setRenameError] = useState("");
  const [roomActionError, setRoomActionError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [displaySaveState, setDisplaySaveState] = useState(saveState);
  const exportFormat = async (format) => {
    if (await onExport(format)) setExportMenuOpen(false);
  };

  useEffect(() => {
    if (saveState !== "saving") {
      setDisplaySaveState(saveState);
      return undefined;
    }
    const timer = window.setTimeout(() => setDisplaySaveState("saving"), 250);
    return () => window.clearTimeout(timer);
  }, [saveState]);

  useEffect(() => {
    if (!editingName) setNameDraft(boardName);
  }, [boardName, editingName]);

  const saveName = async (event) => {
    event.preventDefault();
    setRenameError("");
    try {
      await onRename(nameDraft);
      setEditingName(false);
    } catch (error) {
      setRenameError(error.message);
    }
  };

  const endRoom = async () => {
    setRoomActionError("");
    try {
      await onEndRoom();
    } catch (error) {
      setRoomActionError(error.message);
    }
  };

  const leaveRoom = async () => {
    setRoomActionError("");
    try {
      await onLeaveRoom();
    } catch (error) {
      setRoomActionError(error.message);
    }
  };

  const copyRoomCode = async () => {
    setCopyMessage("");
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopyMessage("Copied");
    } catch {
      setCopyMessage("Copy unavailable; select the code to copy it.");
    }
  };

  const saveStatusLabel = {
    loading: "Loading board…",
    saving: "Saving…",
    saved: "Saved",
    error: "Save failed",
    conflict: "Changes conflict",
  }[displaySaveState];

  return (
    <header className="top-navigation">
      <div className="top-navigation__left">
        <button
          className="icon-button"
          type="button"
          aria-label={onBack ? "Back to boards" : "Open menu"}
          title={onBack ? "Back to boards" : "Menu unavailable yet"}
          disabled={!onBack}
          onClick={onBack}
        >
          {onBack ? <ArrowLeft size={19} /> : <Menu size={19} />}
        </button>
        <div className="board-name">
          <span className="board-name__mark" aria-hidden="true">
            <MousePointer2 size={15} />
          </span>
          {editingName ? (
            <form className="board-name__form" onSubmit={saveName}>
              <input
                aria-label="Board name"
                maxLength={80}
                value={nameDraft}
                onChange={(event) => setNameDraft(event.target.value)}
                autoFocus
              />
              <button className="icon-button" type="submit" aria-label="Save board name">
                <Check size={16} />
              </button>
            </form>
          ) : (
            <>
              <span className="board-name__text">{boardName}</span>
              {canRename && (
                <button
                  className="icon-button board-name__edit"
                  type="button"
                  aria-label="Rename board"
                  title="Rename board"
                  onClick={() => {
                    setRenameError("");
                    setEditingName(true);
                  }}
                >
                  <Pencil size={14} />
                </button>
              )}
            </>
          )}
        </div>
        {renameError && <span className="board-name__error" role="alert">{renameError}</span>}
      </div>

      <div className="top-navigation__right">
        <button className="icon-button" type="button" aria-label="Undo" title="Undo (⌘Z)" disabled={!canUndo} onClick={onUndo}>
          <Undo2 size={18} />
        </button>
        <button className="icon-button" type="button" aria-label="Redo" title="Redo (⌘⇧Z)" disabled={!canRedo} onClick={onRedo}>
          <Redo2 size={18} />
        </button>
        {saveStatusLabel && (
          <div
            className={`board-save-status board-save-status--${displaySaveState}`}
            role={displaySaveState === "error" || displaySaveState === "conflict" ? "alert" : "status"}
            title={saveError || undefined}
          >
            <span>{saveStatusLabel}</span>
            {displaySaveState === "error" && (
              <button type="button" onClick={onRetrySave}>Retry</button>
            )}
            {readOnly && (
              <span className="board-readonly-status" role="status">
                {readOnlyMessage}
              </span>
            )}
            {displaySaveState === "conflict" && (
              <button type="button" onClick={onReloadBoard}>Reload</button>
            )}
            {saveError && <span className="board-save-status__error">{saveError}</span>}
          </div>
        )}
        {roomCode && roomIsActive && (
          <div className="invite-code">
            <button
              className="invite-code__button"
              type="button"
              aria-label={`Copy room code ${roomCode}`}
              title="Copy room code"
              onClick={copyRoomCode}
            >
              <Users size={16} />
              <span>{roomCode}</span>
            </button>
            {copyMessage && <span className="invite-code__message" role="status">{copyMessage}</span>}
          </div>
        )}
        <div className="export-menu">
          <button
            className="export-button"
            type="button"
            aria-label="Export board"
            aria-haspopup="menu"
            aria-expanded={exportMenuOpen}
            onClick={() => setExportMenuOpen((open) => !open)}
          >
            <Download size={16} />
            <span>Export</span>
            <ChevronDown size={14} />
          </button>
          {exportMenuOpen && (
            <div className="export-menu__popover" role="menu" aria-label="Export board">
              <button
                type="button"
                role="menuitem"
                disabled={isExporting}
                onClick={() => exportFormat("png")}
              >
                Download as PNG
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isExporting}
                onClick={() => exportFormat("pdf")}
              >
                Download as PDF
              </button>
              {isExporting && <span className="export-menu__status">Preparing download…</span>}
              {exportError && <span className="export-menu__error" role="alert">{exportError}</span>}
            </div>
          )}
        </div>
        <button className="icon-button" type="button" aria-label="Presentation mode" title="Presentation mode unavailable yet" disabled>
          <Play size={17} />
        </button>
        {isHost && roomIsActive && (
          <button className="end-session-button" type="button" onClick={endRoom}>
            End session
          </button>
        )}
        {canLeaveRoom && (
          <button className="leave-room-button" type="button" onClick={leaveRoom}>
            <LogOut size={15} />
            {leaveRoomLabel}
          </button>
        )}
        {roomActionError && (
          <span className="board-name__error" role="alert">{roomActionError}</span>
        )}
        {showShare && !isHost && (
          <button className="share-button" type="button" disabled title="Sharing will be connected in a later phase">
            Share
          </button>
        )}
      </div>
    </header>
  );
}
