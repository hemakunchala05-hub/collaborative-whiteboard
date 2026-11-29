import { useCallback, useState } from "react";
import InfiniteCanvas from "./components/whiteboard/InfiniteCanvas.jsx";
import TopNavigation from "./components/layout/TopNavigation.jsx";
import LeftToolPanel from "./components/layout/LeftToolPanel.jsx";
import BottomCanvasControls from "./components/layout/BottomCanvasControls.jsx";
import ShapePropertiesToolbar from "./components/whiteboard/ShapePropertiesToolbar.jsx";
import DrawingToolbar from "./components/whiteboard/DrawingToolbar.jsx";
import TextToolbar from "./components/whiteboard/TextToolbar.jsx";
import ConnectorToolbar from "./components/whiteboard/ConnectorToolbar.jsx";

export default function App() {
  const [tool, setTool] = useState("select");
  const [gridVisible, setGridVisible] = useState(true);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [objects, setObjects] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [drawingColor, setDrawingColor] = useState("#17243b");
  const [drawingSize, setDrawingSize] = useState(3);
  const [drawingOpacity, setDrawingOpacity] = useState(1);
  const [smartDrawing, setSmartDrawing] = useState(false);

  const centerCanvas = useCallback(() => {
    setView((current) => ({ ...current, x: 0, y: 0 }));
  }, []);

  const fitToScreen = useCallback(() => {
    setView({ x: 0, y: 0, scale: 1 });
  }, []);

  const zoomBy = useCallback((factor) => {
    setView((current) => ({
      ...current,
      scale: Math.min(4, Math.max(0.1, current.scale * factor)),
    }));
  }, []);

  const updateObject = useCallback((id, patch) => {
    setObjects((current) =>
      current.map((object) => (
        object.id === id ? { ...object, ...patch } : object
      )),
    );
  }, []);

  const updateSelected = useCallback((patch) => {
    setObjects((current) =>
      current.map((object) => (
        selectedIds.includes(object.id) ? { ...object, ...patch } : object
      )),
    );
  }, [selectedIds]);

  const duplicateSelected = useCallback(() => {
    setObjects((current) => {
      const copies = current
        .filter((object) => selectedIds.includes(object.id))
        .map((object) => ({
          ...object,
          id: crypto.randomUUID(),
          x: object.x + 24,
          y: object.y + 24,
        }));
      setSelectedIds(copies.map((object) => object.id));
      return [...current, ...copies];
    });
  }, [selectedIds]);

  const deleteSelected = useCallback(() => {
    setObjects((current) => current.filter((object) => !selectedIds.includes(object.id)));
    setSelectedIds([]);
  }, [selectedIds]);

  const moveSelectedInStack = useCallback((direction) => {
    setObjects((current) => {
      const selected = new Set(selectedIds);
      if (direction === "forward") {
        const next = [...current];
        for (let index = next.length - 2; index >= 0; index -= 1) {
          if (selected.has(next[index].id) && !selected.has(next[index + 1].id)) {
            [next[index], next[index + 1]] = [next[index + 1], next[index]];
          }
        }
        return next;
      }

      const next = [...current];
      for (let index = 1; index < next.length; index += 1) {
        if (selected.has(next[index].id) && !selected.has(next[index - 1].id)) {
          [next[index], next[index - 1]] = [next[index - 1], next[index]];
        }
      }
      return next;
    });
  }, [selectedIds]);

  const toggleLockSelected = useCallback(() => {
    const shouldLock = objects
      .filter((object) => selectedIds.includes(object.id))
      .some((object) => !object.locked);
    updateSelected({ locked: shouldLock });
  }, [objects, selectedIds, updateSelected]);

  return (
    <div className="workspace-shell">
      <TopNavigation />
      <LeftToolPanel activeTool={tool} onToolChange={setTool} />
      <main className="canvas-region" aria-label="Infinite whiteboard canvas">
        <InfiniteCanvas
          tool={tool}
          view={view}
          onViewChange={setView}
          gridVisible={gridVisible}
          objects={objects}
          setObjects={setObjects}
          selectedIds={selectedIds}
          setSelectedIds={setSelectedIds}
          updateObject={updateObject}
          deleteSelected={deleteSelected}
          drawingColor={drawingColor}
          drawingSize={drawingSize}
          drawingOpacity={drawingOpacity}
          smartDrawing={smartDrawing}
        />
      </main>
      {(tool === "pen" || tool === "highlighter") && (
        <DrawingToolbar
          tool={tool}
          color={drawingColor}
          onColorChange={setDrawingColor}
          size={tool === "highlighter" ? Math.max(drawingSize, 16) : drawingSize}
          onSizeChange={setDrawingSize}
          opacity={tool === "highlighter" ? Math.min(drawingOpacity, 0.35) : drawingOpacity}
          onOpacityChange={setDrawingOpacity}
          smartDrawing={smartDrawing}
          onSmartDrawingChange={setSmartDrawing}
          onClear={() => setObjects((current) => current.filter((object) =>
            !["stroke", "highlighter", "arrow"].includes(object.type),
          ))}
        />
      )}
      {selectedIds.length > 0 && (
        (() => {
          const selectedObjects = objects.filter((object) => selectedIds.includes(object.id));
          const connectorObject = selectedObjects.find((object) => object.type === "connector");
          if (connectorObject) {
            return (
              <ConnectorToolbar
                object={connectorObject}
                onChange={updateSelected}
                onDelete={deleteSelected}
              />
            );
          }
          const textObject = selectedObjects.find((object) => object.type === "text");
          if (textObject) {
            return (
              <TextToolbar
                object={textObject}
                onChange={updateSelected}
              />
            );
          }
          return (
            <ShapePropertiesToolbar
              objects={selectedObjects}
              onChange={updateSelected}
              onDuplicate={duplicateSelected}
              onDelete={deleteSelected}
              onBringForward={() => moveSelectedInStack("forward")}
              onSendBackward={() => moveSelectedInStack("backward")}
              onToggleLock={toggleLockSelected}
            />
          );
        })()
      )}
      <BottomCanvasControls
        scale={view.scale}
        gridVisible={gridVisible}
        onGridVisibleChange={setGridVisible}
        onZoomIn={() => zoomBy(1.2)}
        onZoomOut={() => zoomBy(1 / 1.2)}
        onFit={fitToScreen}
        onCenter={centerCanvas}
      />
    </div>
  );
}