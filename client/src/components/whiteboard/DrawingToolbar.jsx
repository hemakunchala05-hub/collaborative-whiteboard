import { Sparkles, Trash2 } from "lucide-react";

const COLORS = [
  "#17243b", "#ef4444", "#f97316", "#eab308", "#22c55e",
  "#14b8a6", "#3b82f6", "#6366f1", "#a855f7", "#ec4899",
];

export default function DrawingToolbar({
  tool,
  color,
  onColorChange,
  size,
  onSizeChange,
  opacity,
  onOpacityChange,
  smartDrawing,
  onSmartDrawingChange,
  onClear,
}) {
  return (
    <div className="drawing-toolbar" role="toolbar" aria-label="Drawing properties">
      <div className="drawing-mode-label">
        {tool === "highlighter" ? "Highlighter" : "Pen"}
      </div>
      <div className="property-colors" aria-label="Stroke color">
        {COLORS.map((value) => (
          <button
            key={value}
            type="button"
            className={`color-swatch ${color === value ? "color-swatch--active" : ""}`}
            style={{ backgroundColor: value }}
            title={`Stroke ${value}`}
            aria-label={`Stroke ${value}`}
            onClick={() => onColorChange(value)}
          />
        ))}
        <label className="custom-color" title="Custom stroke color">
          <input
            type="color"
            value={color}
            aria-label="Custom stroke color"
            onChange={(event) => onColorChange(event.target.value)}
          />
        </label>
      </div>
      <label className="property-control property-control--number">
        <span>Size</span>
        <input
          type="number"
          min="1"
          max="40"
          value={size}
          aria-label="Stroke thickness"
          onChange={(event) => onSizeChange(Math.max(1, Math.min(40, Number(event.target.value) || 1)))}
        />
      </label>
      <label className="property-control property-control--range">
        <span>Opacity</span>
        <input
          type="range"
          min="0"
          max="100"
          value={Math.round(opacity * 100)}
          aria-label="Drawing opacity"
          onChange={(event) => onOpacityChange(Number(event.target.value) / 100)}
        />
      </label>
      <button
        type="button"
        className={`smart-drawing-toggle ${smartDrawing ? "smart-drawing-toggle--active" : ""}`}
        aria-pressed={smartDrawing}
        title="Recognize simple shapes and arrows while drawing"
        onClick={() => onSmartDrawingChange(!smartDrawing)}
      >
        <Sparkles size={15} />
        Smart
      </button>
      <button className="property-icon-button property-icon-button--danger" type="button" title="Clear drawings" aria-label="Clear drawings" onClick={onClear}>
        <Trash2 size={17} />
      </button>
    </div>
  );
}
