export default function LaserPointerToolbar({ duration, onDurationChange }) {
  return (
    <div className="drawing-toolbar laser-pointer-toolbar" role="toolbar" aria-label="Laser pointer options">
      <div className="drawing-mode-label">Laser Pointer</div>
      <label className="property-control property-control--range">
        <span>Visible {duration}s</span>
        <input
          type="range"
          min="1"
          max="10"
          step="1"
          value={duration}
          aria-label="Laser mark duration in seconds"
          onChange={(event) => onDurationChange(Number(event.target.value))}
        />
      </label>
    </div>
  );
}
