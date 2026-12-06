import { Share2, Trash2 } from "lucide-react";

function validColor(value, fallback) {
  return /^#[0-9a-f]{6}$/i.test(value ?? "") ? value : fallback;
}

export default function StickyNoteToolbar({
  object,
  onChange,
  onDelete,
  onSave,
  saveMessage,
  isSaving,
  readOnly = false,
}) {
  if (!object) return null;

  return (
    <div className="text-toolbar sticky-note-toolbar" role="toolbar" aria-label="Sticky note properties">
      {!readOnly && (
        <>
          <label className="property-control">
            <span>Note</span>
            <input
              type="color"
              value={validColor(object.background, "#fff2a8")}
              aria-label="Sticky note color"
              onChange={(event) => onChange({ background: event.target.value })}
            />
          </label>
          <label className="property-control property-control--range">
            <span>Opacity</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round((object.backgroundOpacity ?? 1) * 100)}
              aria-label="Sticky note opacity"
              onChange={(event) => onChange({
                backgroundOpacity: Number(event.target.value) / 100,
              })}
            />
          </label>
          <label className="property-control">
            <span>Text</span>
            <input
              type="color"
              value={validColor(object.textColor, "#40351b")}
              aria-label="Sticky note text color"
              onChange={(event) => onChange({ textColor: event.target.value })}
            />
          </label>
          <span className="property-divider" />
        </>
      )}
      <button
        className="sticky-note-toolbar__save"
        type="button"
        title="Opens the share menu; choose Notes to save there"
        disabled={isSaving || typeof object.text !== "string" || !object.text.trim()}
        onClick={onSave}
      >
        <Share2 size={16} />
        <span>{readOnly ? "Share note" : "Save note"}</span>
      </button>
      {!readOnly && (
        <button
          className="property-icon-button property-icon-button--danger"
          type="button"
          title="Delete sticky note"
          aria-label="Delete sticky note"
          onClick={onDelete}
        >
          <Trash2 size={17} />
        </button>
      )}
      {saveMessage && (
        <span className="sticky-note-toolbar__status" role="status">
          {saveMessage}
        </span>
      )}
    </div>
  );
}
