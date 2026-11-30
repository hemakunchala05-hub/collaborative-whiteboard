import {
  ChevronDown,
  Download,
  Menu,
  MousePointer2,
  Redo2,
  Undo2,
  Play,
  Users,
} from "lucide-react";
import { useState } from "react";

export default function TopNavigation({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onExport,
  isExporting,
  exportError,
}) {
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportFormat = async (format) => {
    if (await onExport(format)) setExportMenuOpen(false);
  };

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
        <div className="export-menu">
          <button
            className="export-button"
            type="button"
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
        <button className="share-button" type="button" disabled title="Sharing will be connected in a later phase">
          Share
        </button>
      </div>
    </header>
  );
}
