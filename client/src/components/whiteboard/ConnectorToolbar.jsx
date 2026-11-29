import { Trash2 } from "lucide-react";

export default function ConnectorToolbar({ object, onChange, onDelete }) {
  if (!object) return null;

  return (
    <div className="connector-toolbar" role="toolbar" aria-label="Connector properties">
      <label className="property-control">
        <span>Route</span>
        <select
          value={object.route}
          aria-label="Connector route"
          onChange={(event) => onChange({ route: event.target.value })}
        >
          <option value="straight">Straight</option>
          <option value="elbow">Elbow</option>
          <option value="curved">Curved</option>
        </select>
      </label>

      <label className="property-control">
        <span>Ends</span>
        <select
          value={object.arrowStyle}
          aria-label="Arrow style"
          onChange={(event) => onChange({ arrowStyle: event.target.value })}
        >
          <option value="none">None</option>
          <option value="end">End arrow</option>
          <option value="both">Double arrow</option>
        </select>
      </label>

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
    </div>
  );
}
