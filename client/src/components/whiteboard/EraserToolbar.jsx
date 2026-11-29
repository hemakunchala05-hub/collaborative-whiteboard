export default function EraserToolbar({ size, onSizeChange }) {
  return (
    <div className="drawing-toolbar eraser-toolbar" role="toolbar" aria-label="Eraser options">
      <div className="drawing-mode-label">Eraser</div>
      <label className="property-control property-control--range">
        <span>Width {size}px</span>
        <input
          type="range"
          min="8"
          max="80"
          step="2"
          value={size}
          aria-label="Eraser width"
          onChange={(event) => onSizeChange(Number(event.target.value))}
        />
      </label>
    </div>
  );
}
