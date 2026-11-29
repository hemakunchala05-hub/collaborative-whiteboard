import {
  ChevronDown,
  Menu,
  MousePointer2,
  Play,
  Users,
} from "lucide-react";

export default function TopNavigation() {
  return (
    <header className="top-navigation">
      <div className="top-navigation__left">
        <button className="icon-button" type="button" aria-label="Open menu" title="Menu">
          <Menu size={19} />
        </button>
        <div className="board-name">
          <span className="board-name__mark" aria-hidden="true">
            <MousePointer2 size={15} />
          </span>
          <span>Untitled board</span>
          <ChevronDown size={14} aria-hidden="true" />
        </div>
      </div>

      <div className="top-navigation__right">
        <button className="icon-button" type="button" aria-label="View collaborators" title="Collaborators">
          <Users size={18} />
        </button>
        <button className="icon-button" type="button" aria-label="Presentation mode" title="Presentation mode">
          <Play size={17} />
        </button>
        <button className="share-button" type="button" disabled title="Sharing will be connected in a later phase">
          Share
        </button>
      </div>
    </header>
  );
}
