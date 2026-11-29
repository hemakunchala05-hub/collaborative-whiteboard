import { Trash2 } from "lucide-react";

export default function ConnectorToolbar({
  object,
  route,
  arrowStyle,
  onChange,
  onDelete,
  onOptionsChange,
}) {
  if (!object && !onOptionsChange) return null;
  const connector = object ?? { route, arrowStyle };
  const applyChange = object ? onChange : onOptionsChange;

  return (
    <div
      className="connector-toolbar"
      role="toolbar"
      aria-label={object ? "Connector properties" : "Connector options"}
    >
      <label className="property-control">
        <span>Route</span>
        <select
          value={connector.route}
          aria-label="Connector route"
          onChange={(event) => applyChange({ route: event.target.value })}
        >
          <option value="straight">Straight</option>
          <option value="elbow">Elbow</option>
          <option value="curved">Curved</option>
        </select>
      </label>

      <label className="property-control">
        <span>Ends</span>
        <select
          value={connector.arrowStyle}
          aria-label="Arrow style"
          onChange={(event) => applyChange({ arrowStyle: event.target.value })}
        >
          <option value="none">None</option>
          <option value="end">End arrow</option>
          <option value="both">Double arrow</option>
        </select>
      </label>

      {object && (
        <>
          <label className="property-control">
            <span>Color</span>
            <input
              type="color"
              value={object.stroke}
              aria-label="Connector color"
              onChange={(event) => onChange({ stroke: event.target.value })}
            />
          </label>

          <label className="property-control property-control--number">
            <span>Width</span>
            <input
              type="number"
              min="1"
              max="24"
              value={object.strokeWidth}
              aria-label="Connector thickness"
              onChange={(event) => onChange({
                strokeWidth: Math.max(1, Math.min(24, Number(event.target.value) || 1)),
              })}
            />
          </label>

          <button
            className="property-icon-button property-icon-button--danger"
            type="button"
            title="Delete connector"
            aria-label="Delete connector"
            onClick={onDelete}
          >
            <Trash2 size={17} />
          </button>
        </>
      )}
    </div>
  );
}
