import {
  Eraser,
  Hand,
  Highlighter,
  Image,
  MousePointer2,
  PenTool,
  Sparkles,
  Shapes,
  Route,
  StickyNote,
  TextCursorInput,
} from "lucide-react";

const tools = [
  { id: "select", label: "Select", icon: MousePointer2, available: true, shortcut: "V" },
  { id: "hand", label: "Hand", icon: Hand, available: true, shortcut: "H" },
  { id: "pen", label: "Pen", icon: PenTool, available: true, shortcut: "P" },
  { id: "highlighter", label: "Highlighter", icon: Highlighter, available: true },
  { id: "laser", label: "Laser Pointer", icon: Sparkles, available: true, hint: "temporary neon drawing" },
  { id: "eraser", label: "Eraser", icon: Eraser, available: true, shortcut: "E" },
  { id: "connector", label: "Connector", icon: Route, available: true, hint: "connect two shapes" },
  { id: "shapes", label: "Shapes", icon: Shapes, available: true, hint: "draw a shape" },
  { id: "text", label: "Text", icon: TextCursorInput, available: true, shortcut: "T" },
  { id: "sticky", label: "Sticky note", icon: StickyNote, available: true, shortcut: "N" },
  { id: "image", label: "Image", icon: Image, available: true },
];

export default function LeftToolPanel({ activeTool, onToolChange }) {
  return (
    <aside className="left-tool-panel" aria-label="Whiteboard tools">
      {tools.map(({ id, label, icon: Icon, available, shortcut, hint }) => (
        <button
          key={id}
          className={`tool-button ${activeTool === id ? "tool-button--active" : ""}`}
          type="button"
          title={available
            ? `${label}${shortcut ? ` (${shortcut})` : ""}${hint ? ` - ${hint}` : ""}`
            : `${label} - available in a later phase`}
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
