import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Trash2,
  Underline,
} from "lucide-react";

const FONTS = [
  "Inter",
  "Arial",
  "Georgia",
  "Verdana",
  "Courier New",
  "Trebuchet MS",
];

export default function TextToolbar({ object, onChange, onDelete }) {
  if (!object) return null;

  return (
    <div className="text-toolbar" role="toolbar" aria-label="Text properties">
      <select
        className="text-font-family"
        value={object.fontFamily}
        style={{ fontFamily: object.fontFamily }}
        aria-label="Font family"
        onChange={(event) => onChange({ fontFamily: event.target.value })}
      >
        {FONTS.map((font) => (
          <option key={font} value={font} style={{ fontFamily: font }}>
            {font}
          </option>
        ))}
      </select>

      <label className="property-control">
        <span>Box</span>
        <select
          value={object.boxShape ?? "roundedRect"}
          aria-label="Text box shape"
          onChange={(event) => onChange({ boxShape: event.target.value })}
        >
          <option value="rectangle">Rectangle</option>
          <option value="roundedRect">Rounded</option>
          <option value="ellipse">Ellipse</option>
          <option value="triangle">Triangle</option>
          <option value="diamond">Diamond</option>
        </select>
      </label>

      <label className="property-control property-control--number">
        <span>Size</span>
        <input
          type="number"
          min="8"
          max="144"
          value={object.fontSize}
          aria-label="Font size"
          onChange={(event) => onChange({
            fontSize: Math.max(8, Math.min(144, Number(event.target.value) || 8)),
          })}
        />
      </label>

      <button
        type="button"
        className={`property-icon-button ${object.bold ? "property-icon-button--active" : ""}`}
        title="Bold"
        aria-label="Bold"
        aria-pressed={object.bold}
        onClick={() => onChange({ bold: !object.bold })}
      >
        <Bold size={17} />
      </button>
      <button
        type="button"
        className={`property-icon-button ${object.italic ? "property-icon-button--active" : ""}`}
        title="Italic"
        aria-label="Italic"
        aria-pressed={object.italic}
        onClick={() => onChange({ italic: !object.italic })}
      >
        <Italic size={17} />
      </button>
      <button
        type="button"
        className={`property-icon-button ${object.underline ? "property-icon-button--active" : ""}`}
        title="Underline"
        aria-label="Underline"
        aria-pressed={object.underline}
        onClick={() => onChange({ underline: !object.underline })}
      >
        <Underline size={17} />
      </button>

      <span className="property-divider" />

      {[
        ["left", AlignLeft],
        ["center", AlignCenter],
        ["right", AlignRight],
      ].map(([alignment, Icon]) => (
        <button
          key={alignment}
          type="button"
          className={`property-icon-button ${object.align === alignment ? "property-icon-button--active" : ""}`}
          title={`Align ${alignment}`}
          aria-label={`Align ${alignment}`}
          aria-pressed={object.align === alignment}
          onClick={() => onChange({ align: alignment })}
        >
          <Icon size={17} />
        </button>
      ))}

      <label className="property-control">
        <span>Text</span>
        <input
          type="color"
          value={object.textColor}
          aria-label="Text color"
          onChange={(event) => onChange({ textColor: event.target.value })}
        />
      </label>

      <label className="property-control">
        <span>Fill</span>
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(object.background) ? object.background : "#ffffff"}
          aria-label="Text background"
          onChange={(event) => onChange({ background: event.target.value })}
        />
      </label>

      <label className="property-control property-control--range">
        <span>Opacity</span>
        <input
          type="range"
          min="0"
          max="100"
          value={Math.round(object.opacity * 100)}
          aria-label="Text opacity"
          onChange={(event) => onChange({ opacity: Number(event.target.value) / 100 })}
        />
      </label>

      <button
        className="property-icon-button property-icon-button--danger"
        type="button"
        title="Delete text box"
        aria-label="Delete text box"
        onClick={onDelete}
      >
        <Trash2 size={17} />
      </button>
    </div>
  );
}
