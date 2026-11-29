import {
  Circle,
  Diamond,
  RectangleHorizontal,
  Square,
  Triangle,
} from "lucide-react";

const shapeOptions = [
  { type: "rectangle", label: "Rectangle", Icon: RectangleHorizontal },
  { type: "roundedRect", label: "Rounded rectangle", Icon: Square },
  { type: "ellipse", label: "Ellipse", Icon: Circle },
  { type: "triangle", label: "Triangle", Icon: Triangle },
  { type: "diamond", label: "Diamond", Icon: Diamond },
];

export default function ShapeToolToolbar({ shapeType, onShapeTypeChange }) {
  return (
    <div className="shape-tool-toolbar" role="toolbar" aria-label="Shape options">
      {shapeOptions.map(({ type, label, Icon }) => (
        <button
          key={type}
          className={`shape-tool-option ${shapeType === type ? "shape-tool-option--active" : ""}`}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={shapeType === type}
          onClick={() => onShapeTypeChange(type)}
        >
          <Icon size={17} />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
