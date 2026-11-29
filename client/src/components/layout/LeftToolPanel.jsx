import {
  Circle,
  Eraser,
  Hand,
  Highlighter,
  Image,
  MousePointer2,
  PenTool,
  RectangleHorizontal,
  Shapes,
  Square,
  Triangle,
  Diamond,
  MoveRight,
  CornerDownRight,
  Route,
  StickyNote,
  TextCursorInput,
} from "lucide-react";

const tools = [
  { id: "select", label: "Select", icon: MousePointer2, available: true, shortcut: "V" },
  { id: "hand", label: "Hand", icon: Hand, available: true, shortcut: "H" },
  { id: "pen", label: "Pen", icon: PenTool, available: true, shortcut: "P" },
  { id: "highlighter", label: "Highlighter", icon: Highlighter, available: true },
  { id: "eraser", label: "Eraser", icon: Eraser, available: true, shortcut: "E" },
  { id: "line", label: "Line", icon: MoveRight, available: true },
  { id: "elbow", label: "Elbow connector", icon: CornerDownRight, available: true },
  { id: "curved", label: "Curved connector", icon: Route, available: true },
  { id: "arrow", label: "Arrow", icon: MoveRight, available: true },
  { id: "rectangle", label: "Rectangle", icon: RectangleHorizontal, available: true, shortcut: "R" },
  { id: "roundedRect", label: "Rounded rectangle", icon: Square, available: true },
  { id: "ellipse", label: "Ellipse", icon: Circle, available: true, shortcut: "O" },
  { id: "triangle", label: "Triangle", icon: Triangle, available: true },
  { id: "diamond", label: "Diamond", icon: Diamond, available: true },
  { id: "shape", label: "More shapes", icon: Shapes, available: false },
  { id: "text", label: "Text", icon: TextCursorInput, available: true, shortcut: "T" },
  { id: "sticky", label: "Sticky note", icon: StickyNote, available: false },
  { id: "image", label: "Image", icon: Image, available: false },
];

export default function LeftToolPanel({ activeTool, onToolChange }) {
  return (
    <aside className="left-tool-panel" aria-label="Whiteboard tools">
      {tools.map(({ id, label, icon: Icon, available, shortcut }) => (
        <button
          key={id}
          className={`tool-button ${activeTool === id ? "tool-button--active" : ""}`}
          type="button"
          title={available ? `${label}${shortcut ? ` (${shortcut})` : ""}` : `${label} - available in a later phase`}
          aria-label={label}
          aria-pressed={activeTool === id}
          disabled={!available}
          onClick={() => available && onToolChange(id)}
        >
          <Icon size={20} strokeWidth={1.8} />
        </button>
      ))}
    </aside>
  );
}
