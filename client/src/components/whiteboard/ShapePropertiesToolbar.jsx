import {
  BringToFront,
  Copy,
  Lock,
  SendToBack,
  Trash2,
  Unlock,
} from "lucide-react";

const COLORS = [
  "#17243b", "#667085", "#ffffff", "#ef4444", "#f97316",
  "#eab308", "#22c55e", "#14b8a6", "#3b82f6", "#6366f1",
  "#a855f7", "#ec4899", "#dbeafe", "#dcfce7", "#fef3c7",
];

export default function ShapePropertiesToolbar({
  objects,
  onChange,
  onDuplicate,
  onDelete,
  onBringForward,
  onSendBackward,
  onToggleLock,
}) {
  const first = objects[0];
  if (!first) return null;
  const mixed = (key) => objects.some((object) => object[key] !== first[key]);

  return (
    <div className="shape-properties-toolbar" role="toolbar" aria-label="Shape properties">
      <div className="property-group property-colors" aria-label="Fill color">
        {COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className={`color-swatch ${first.fill === color ? "color-swatch--active" : ""}`}
            style={{ backgroundColor: color }}
            title={`Fill ${color}`}
            aria-label={`Fill ${color}`}
            onClick={() => onChange({ fill: color })}
          />
        ))}
        <label className="custom-color" title="Custom fill color">
          <input
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(first.fill) ? first.fill : "#ffffff"}
            aria-label="Custom fill color"
            onChange={(event) => onChange({ fill: event.target.value })}
          />
        </label>
      </div>

      <span className="property-divider" />

      <label className="property-control">
        <span>Stroke</span>
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(first.stroke) ? first.stroke : "#17243b"}
          aria-label="Stroke color"
          onChange={(event) => onChange({ stroke: event.target.value })}
        />
      </label>

      <label className="property-control property-control--number">
        <span>Width</span>
        <input
          type="number"
          min="1"
          max="24"
          value={mixed("strokeWidth") ? "" : first.strokeWidth}
          placeholder={mixed("strokeWidth") ? "Mixed" : undefined}
          aria-label="Stroke width"
          onChange={(event) => onChange({ strokeWidth: Math.max(1, Number(event.target.value) || 1) })}
        />
      </label>

      <label className="property-control property-control--range">
        <span>Opacity</span>
        <input
          type="range"
          min="10"
          max="100"
          value={Math.round(first.opacity * 100)}
          aria-label="Opacity"
          onChange={(event) => onChange({ opacity: Number(event.target.value) / 100 })}
        />
      </label>

      <label className="property-control">
        <span>Border</span>
        <select
          value={mixed("dash") ? "" : (first.dash?.length ? "dashed" : "solid")}
          aria-label="Border style"
          onChange={(event) => onChange({
            dash: event.target.value === "solid" ? [] : event.target.value === "dashed" ? [10, 6] : [2, 5],
          })}
        >
          <option value="solid">Solid</option>
          <option value="dashed">Dashed</option>
          <option value="dotted">Dotted</option>
        </select>
      </label>

      {first.type === "roundedRect" && (
        <label className="property-control property-control--number">
          <span>Radius</span>
          <input
            type="number"
            min="0"
            max="64"
            value={first.cornerRadius ?? 16}
            aria-label="Corner radius"
            onChange={(event) => onChange({ cornerRadius: Math.max(0, Number(event.target.value) || 0) })}
          />
        </label>
      )}

      <span className="property-divider" />

      <button className="property-icon-button" type="button" title="Duplicate" aria-label="Duplicate" onClick={onDuplicate}>
        <Copy size={17} />
      </button>
      <button className="property-icon-button" type="button" title="Bring forward" aria-label="Bring forward" onClick={onBringForward}>
        <BringToFront size={17} />
      </button>
      <button className="property-icon-button" type="button" title="Send backward" aria-label="Send backward" onClick={onSendBackward}>
        <SendToBack size={17} />
      </button>
      <button className="property-icon-button" type="button" title={first.locked ? "Unlock" : "Lock"} aria-label={first.locked ? "Unlock" : "Lock"} onClick={onToggleLock}>
        {first.locked ? <Unlock size={17} /> : <Lock size={17} />}
      </button>
      <button className="property-icon-button property-icon-button--danger" type="button" title="Delete" aria-label="Delete" onClick={onDelete}>
        <Trash2 size={17} />
      </button>
    </div>
  );
}
