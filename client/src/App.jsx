import { useCallback, useEffect, useRef, useState } from "react";
import InfiniteCanvas from "./components/whiteboard/InfiniteCanvas.jsx";
import TopNavigation from "./components/layout/TopNavigation.jsx";
import LeftToolPanel from "./components/layout/LeftToolPanel.jsx";
import BottomCanvasControls from "./components/layout/BottomCanvasControls.jsx";
import ShapePropertiesToolbar from "./components/whiteboard/ShapePropertiesToolbar.jsx";
import DrawingToolbar from "./components/whiteboard/DrawingToolbar.jsx";
import TextToolbar from "./components/whiteboard/TextToolbar.jsx";
import ConnectorToolbar from "./components/whiteboard/ConnectorToolbar.jsx";
import EraserToolbar from "./components/whiteboard/EraserToolbar.jsx";
import LaserPointerToolbar from "./components/whiteboard/LaserPointerToolbar.jsx";
import ShapeToolToolbar from "./components/whiteboard/ShapeToolToolbar.jsx";
import ImageToolbar from "./components/whiteboard/ImageToolbar.jsx";
import ImagePropertiesToolbar from "./components/whiteboard/ImagePropertiesToolbar.jsx";
import { exportBoard } from "./services/boardExport.js";

function cloneObjects(sourceObjects) {
  const selectedIds = new Set(sourceObjects.map((object) => object.id));
  const idMap = new Map(sourceObjects.map((object) => [object.id, crypto.randomUUID()]));
  return sourceObjects.map((object) => ({
    ...object,
    id: idMap.get(object.id),
    x: (object.x ?? 0) + 24,
    y: (object.y ?? 0) + 24,
    ...(object.type === "connector" && {
      sourceShapeId: selectedIds.has(object.sourceShapeId)
        ? idMap.get(object.sourceShapeId)
        : object.sourceShapeId,
      targetShapeId: selectedIds.has(object.targetShapeId)
        ? idMap.get(object.targetShapeId)
        : object.targetShapeId,
    }),
  }));
}

export default function App() {
  const [tool, setTool] = useState("select");
  const [gridVisible, setGridVisible] = useState(true);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [objects, setObjectsState] = useState([]);
  const [history, setHistory] = useState({ past: [], future: [] });
  const objectsRef = useRef(objects);
  const historyRef = useRef(history);
  const clipboardRef = useRef([]);
  const objectNodeRefs = useRef({});
  const [selectedIds, setSelectedIds] = useState([]);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [drawingColor, setDrawingColor] = useState("#17243b");
  const [drawingSize, setDrawingSize] = useState(3);
  const [drawingOpacity, setDrawingOpacity] = useState(1);
  const [smartDrawing, setSmartDrawing] = useState(false);
  const [eraserSize, setEraserSize] = useState(24);
  const [laserDuration, setLaserDuration] = useState(3);
  const [shapeType, setShapeType] = useState("rectangle");
  const [connectorOptions, setConnectorOptions] = useState({
    route: "straight",
    arrowStyle: "none",
  });
  const [imageError, setImageError] = useState("");

  const setObjects = useCallback((update) => {
    const previous = objectsRef.current;
    const next = typeof update === "function" ? update(previous) : update;
    if (next === previous || (
      next.length === previous.length &&
      next.every((object, index) => object === previous[index])
    )) return;

    objectsRef.current = next;
    const nextHistory = {
      past: [...historyRef.current.past, previous].slice(-50),
      future: [],
    };
    historyRef.current = nextHistory;
    setObjectsState(next);
    setHistory(nextHistory);
  }, []);

  const undo = useCallback(() => {
    const { past, future } = historyRef.current;
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const nextHistory = {
      past: past.slice(0, -1),
      future: [objectsRef.current, ...future].slice(0, 50),
    };
    objectsRef.current = previous;
    historyRef.current = nextHistory;
    setObjectsState(previous);
    setHistory(nextHistory);
    setSelectedIds([]);
  }, []);

  const redo = useCallback(() => {
    const { past, future } = historyRef.current;
    if (future.length === 0) return;
    const next = future[0];
    const nextHistory = {
      past: [...past, objectsRef.current].slice(-50),
      future: future.slice(1),
    };
    objectsRef.current = next;
    historyRef.current = nextHistory;
    setObjectsState(next);
    setHistory(nextHistory);
    setSelectedIds([]);
  }, []);

  const pasteObjects = useCallback((sourceObjects = clipboardRef.current) => {
    if (sourceObjects.length === 0) return;
    const copies = cloneObjects(sourceObjects);
    setObjects((current) => [...current, ...copies]);
    setSelectedIds(copies.map((object) => object.id));
  }, [setObjects]);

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
    const copies = cloneObjects(
      objectsRef.current.filter((object) => selectedIds.includes(object.id)),
    );
    setObjects((current) => [...current, ...copies]);
    setSelectedIds(copies.map((object) => object.id));
  }, [selectedIds, setObjects]);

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

  const addImage = useCallback((src, width, height, source) => {
    if (
      width <= 0 ||
      height <= 0 ||
      width > 8000 ||
      height > 8000 ||
      width * height > 40_000_000
    ) {
      setImageError("Image dimensions must be at most 8,000 px per side and 40 megapixels.");
      return;
    }
    const maxWidth = 260;
    const maxHeight = 200;
    const ratio = Math.min(1, maxWidth / width, maxHeight / height);
    const object = {
      id: crypto.randomUUID(),
      type: "image",
      src,
      source,
      x: (window.innerWidth / 2 - view.x) / view.scale - width * ratio / 2,
      y: ((window.innerHeight - 64) / 2 - view.y) / view.scale - height * ratio / 2,
      width: width * ratio,
      height: height * ratio,
      aspectRatio: width / height,
      opacity: 1,
      rotation: 0,
      locked: false,
    };
    setObjects((current) => [...current, object]);
    setSelectedIds([object.id]);
    setTool("select");
    setImageError("");
  }, [setObjects, view]);

  const handleImageFile = useCallback((file) => {
    setImageError("");
    if (!file) return;
    const supportedTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
    if (!supportedTypes.includes(file.type)) {
      setImageError("Choose a PNG, JPEG, WebP, or GIF image.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setImageError("Image files must be 10 MiB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setImageError("Could not read the selected image.");
    reader.onload = () => {
      const image = new window.Image();
      image.onerror = () => setImageError("The selected file is not a readable image.");
      image.onload = () => addImage(String(reader.result), image.naturalWidth, image.naturalHeight, "file");
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }, [addImage]);

  const handleImageUrl = useCallback((value) => {
    setImageError("");
    let url;
    try {
      url = new URL(value);
    } catch {
      setImageError("Enter a valid image URL.");
      return;
    }
    if (url.protocol !== "https:" || url.username || url.password) {
      setImageError("Use an HTTPS image URL without embedded credentials.");
      return;
    }
    const image = new window.Image();
    image.onerror = () => setImageError("Could not load that image. Check the URL and host access.");
    image.onload = () => addImage(url.href, image.naturalWidth, image.naturalHeight, "url");
    image.src = url.href;
  }, [addImage]);

  const handleShortcuts = useCallback((event) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.isContentEditable
    ) return;

    const key = event.key.toLowerCase();
    const modifier = event.metaKey || event.ctrlKey;
    if (modifier && key === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (modifier && key === "y") {
      event.preventDefault();
      redo();
      return;
    }
    if (modifier && key === "c") {
      clipboardRef.current = objectsRef.current.filter((object) => selectedIds.includes(object.id));
      return;
    }
    if (modifier && key === "x") {
      clipboardRef.current = objectsRef.current.filter((object) => selectedIds.includes(object.id));
      if (clipboardRef.current.length > 0) deleteSelected();
      event.preventDefault();
      return;
    }
    if (modifier && key === "v") {
      event.preventDefault();
      pasteObjects();
      return;
    }
    if (modifier && key === "d") {
      event.preventDefault();
      duplicateSelected();
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selectedIds.length > 0) {
      event.preventDefault();
      deleteSelected();
      return;
    }
    if (!modifier && key === "r") {
      setShapeType("rectangle");
      setSelectedIds([]);
      setTool("shapes");
      return;
    }
    if (!modifier && key === "o") {
      setShapeType("ellipse");
      setSelectedIds([]);
      setTool("shapes");
      return;
    }
    if (!modifier && key === "e") {
      setSelectedIds([]);
      setTool("eraser");
      return;
    }
    const toolByKey = {
      v: "select", h: "hand", p: "pen",
      t: "text",
    };
    if (!modifier && toolByKey[key]) setTool(toolByKey[key]);
  }, [deleteSelected, duplicateSelected, pasteObjects, redo, selectedIds, undo]);

  const changeTool = useCallback((nextTool) => {
    setTool(nextTool);
    if (["image", "connector", "shapes", "eraser", "laser"].includes(nextTool)) {
      setSelectedIds([]);
    }
    if (nextTool !== "image") setImageError("");
  }, []);

  const updateConnectorOptions = useCallback((updates) => {
    setConnectorOptions((current) => ({ ...current, ...updates }));
  }, []);

  const handleExport = useCallback(async (format) => {
    setIsExporting(true);
    setExportError("");
    try {
      await exportBoard(objectsRef.current, objectNodeRefs.current, format);
      return true;
    } catch (error) {
      console.error("Could not export the whiteboard.", error);
      setExportError("Export failed. Try again or check that board images can be accessed.");
      return false;
    } finally {
      setIsExporting(false);
    }
  }, []);

  useEffect(() => {
    window.addEventListener("keydown", handleShortcuts);
    return () => window.removeEventListener("keydown", handleShortcuts);
  }, [handleShortcuts]);

  return (
    <div className="workspace-shell">
      <TopNavigation
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        onUndo={undo}
        onRedo={redo}
        onExport={handleExport}
        isExporting={isExporting}
        exportError={exportError}
      />
      <LeftToolPanel activeTool={tool} onToolChange={changeTool} />
      <main className="canvas-region" aria-label="Infinite whiteboard canvas">
        <InfiniteCanvas
          tool={tool}
          onToolChange={changeTool}
          shapeType={shapeType}
          connectorRoute={connectorOptions.route}
          connectorArrowStyle={connectorOptions.arrowStyle}
          eraserSize={eraserSize}
          laserDuration={laserDuration}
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
          onImageError={setImageError}
          objectNodeRefs={objectNodeRefs}
        />
      </main>
      {tool === "image" && (
        <ImageToolbar
          onUpload={handleImageFile}
          onAddUrl={handleImageUrl}
          error={imageError}
          onClearError={() => setImageError("")}
        />
      )}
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
      {tool === "eraser" && (
        <EraserToolbar size={eraserSize} onSizeChange={setEraserSize} />
      )}
      {tool === "laser" && (
        <LaserPointerToolbar
          duration={laserDuration}
          onDurationChange={setLaserDuration}
        />
      )}
      {tool === "connector" && (
        <ConnectorToolbar
          route={connectorOptions.route}
          arrowStyle={connectorOptions.arrowStyle}
          onOptionsChange={updateConnectorOptions}
        />
      )}
      {tool === "shapes" && (
        <ShapeToolToolbar
          shapeType={shapeType}
          onShapeTypeChange={setShapeType}
        />
      )}
      {selectedIds.length > 0 && (
        (() => {
          const selectedObjects = objects.filter((object) => selectedIds.includes(object.id));
          const imageObject = selectedObjects.find((object) => object.type === "image");
          if (imageObject) {
            return (
              <ImagePropertiesToolbar
                onDuplicate={duplicateSelected}
                onDelete={deleteSelected}
                onBringForward={() => moveSelectedInStack("forward")}
                onSendBackward={() => moveSelectedInStack("backward")}
              />
            );
          }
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