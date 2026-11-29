import {
  Menu,
  MousePointer2,
  Redo2,
  Undo2,
  Play,
  Users,
} from "lucide-react";

export default function TopNavigation({ canUndo, canRedo, onUndo, onRedo }) {
  return (
    <header className="top-navigation">
      <div className="top-navigation__left">
        <button className="icon-button" type="button" aria-label="Open menu" title="Menu unavailable yet" disabled>
          <Menu size={19} />
        </button>
        <div className="board-name">
          <span className="board-name__mark" aria-hidden="true">
            <MousePointer2 size={15} />
          </span>
          <span>Untitled board</span>
        </div>
      </div>

      <div className="top-navigation__right">
        <button className="icon-button" type="button" aria-label="Undo" title="Undo (⌘Z)" disabled={!canUndo} onClick={onUndo}>
          <Undo2 size={18} />
        </button>
        <button className="icon-button" type="button" aria-label="Redo" title="Redo (⌘⇧Z)" disabled={!canRedo} onClick={onRedo}>
          <Redo2 size={18} />
        </button>
        <button className="icon-button" type="button" aria-label="View collaborators" title="Collaboration unavailable yet" disabled>
          <Users size={18} />
        </button>
        <button className="icon-button" type="button" aria-label="Presentation mode" title="Presentation mode unavailable yet" disabled>
          <Play size={17} />
        </button>
        <button className="share-button" type="button" disabled title="Sharing will be connected in a later phase">
          Share
        </button>
      </div>
    </header>
  );
}
