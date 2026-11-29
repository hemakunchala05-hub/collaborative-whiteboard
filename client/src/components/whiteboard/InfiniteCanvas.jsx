import { useEffect, useRef, useState } from "react";
import {
  Ellipse,
  Group,
  Layer,
  Line,
  Rect,
  RegularPolygon,
  Stage,
  Text,
  Transformer,
} from "react-konva";

const MIN_SCALE = 0.1;
const MAX_SCALE = 4;
const GRID_SIZE = 24;

function clampScale(scale) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

function attachmentPoint(shape, side) {
  const centerX = shape.x + shape.width / 2;
  const centerY = shape.y + shape.height / 2;
  if (side === "top") return { x: centerX, y: shape.y };
  if (side === "right") return { x: shape.x + shape.width, y: centerY };
  if (side === "bottom") return { x: centerX, y: shape.y + shape.height };
  return { x: shape.x, y: centerY };
}

function nearestSide(shape, point) {
  const distances = [
    { side: "top", point: attachmentPoint(shape, "top") },
    { side: "right", point: attachmentPoint(shape, "right") },
    { side: "bottom", point: attachmentPoint(shape, "bottom") },
    { side: "left", point: attachmentPoint(shape, "left") },
  ];
  return distances.reduce((nearest, candidate) =>
    distance(point, candidate.point) < distance(point, nearest.point)
      ? candidate
      : nearest,
  ).side;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointToSegmentDistance(point, start, end) {
  const lengthSquared = (end.x - start.x) ** 2 + (end.y - start.y) ** 2;
  if (lengthSquared === 0) return distance(point, start);
  const amount = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * (end.x - start.x) +
        (point.y - start.y) * (end.y - start.y)) /
        lengthSquared,
    ),
  );
  return distance(point, {
    x: start.x + amount * (end.x - start.x),
    y: start.y + amount * (end.y - start.y),
  });
}

function recognizeStroke(points) {
  if (points.length < 5) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const width = maxX - minX;
  const height = maxY - minY;
  if (width < 20 && height < 20) return null;

  const start = points[0];
  const end = points[points.length - 1];
  let perimeter = 0;
  for (let index = 1; index < points.length; index += 1) {
    perimeter += distance(points[index - 1], points[index]);
  }
  const closed = distance(start, end) < Math.max(width, height) * 0.28;

  if (closed && perimeter > 40) {
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const radii = points.map((point) =>
      Math.hypot(point.x - centerX, point.y - centerY),
    );
    const meanRadius = radii.reduce((sum, radius) => sum + radius, 0) / radii.length;
    const radialError = radii.reduce(
      (sum, radius) => sum + Math.abs(radius - meanRadius),
      0,
    ) / radii.length;

    if (
      width / Math.max(height, 1) > 0.65 &&
      width / Math.max(height, 1) < 1.35 &&
      radialError / Math.max(meanRadius, 1) < 0.22
    ) {
      return {
        id: crypto.randomUUID(),
        type: "ellipse",
        x: minX,
        y: minY,
        width,
        height,
        fill: "#ffffff",
        stroke: "#17243b",
        strokeWidth: 2,
        opacity: 1,
        dash: [],
        cornerRadius: 16,
        locked: false,
        rotation: 0,
      };
    }
    if (width / Math.max(height, 1) > 0.45) {
      return {
        id: crypto.randomUUID(),
        type: "rectangle",
        x: minX,
        y: minY,
        width,
        height,
        fill: "#ffffff",
        stroke: "#17243b",
        strokeWidth: 2,
        opacity: 1,
        dash: [],
        cornerRadius: 16,
        locked: false,
        rotation: 0,
      };
    }
  }

  const endpointDistance = distance(start, end);
  let deviation = 0;
  for (const point of points) {
    deviation += pointToSegmentDistance(point, start, end);
  }
  const straightness = deviation / Math.max(points.length * endpointDistance, 1);
  if (!closed && endpointDistance > 30 && straightness < 0.025) {
    const isArrow =
      points.length > 8 &&
      points.slice(-Math.ceil(points.length * 0.18)).some((point) =>
        pointToSegmentDistance(point, start, end) >
        endpointDistance * 0.08,
      );
    if (isArrow) {
      return {
        id: crypto.randomUUID(),
        type: "arrow",
        points: [start.x, start.y, end.x, end.y],
        stroke: "#17243b",
        strokeWidth: 2,
        opacity: 1,
      };
    }
  }
  return null;
}

export default function InfiniteCanvas({
  tool,
  view,
  onViewChange,
  gridVisible,
  objects,
  setObjects,
  selectedIds,
  setSelectedIds,
  updateObject,
  deleteSelected,
  drawingColor,
  drawingSize,
  drawingOpacity,
  smartDrawing,
}) {
  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [draft, setDraft] = useState(null);
  const [draftStroke, setDraftStroke] = useState(null);
  const [draftConnector, setDraftConnector] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const nodeRefs = useRef({});
  const transformerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const transformer = transformerRef.current;
    if (!transformer) return;
    const nodes = selectedIds
      .map((id) => nodeRefs.current[id])
      .filter(Boolean);
    transformer.nodes(nodes);
    transformer.getLayer()?.batchDraw();
  }, [selectedIds, objects]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if ((event.key === "Delete" || event.key === "Backspace") && selectedIds.length > 0) {
        event.preventDefault();
        deleteSelected();
      }
      if (event.key === "Escape") {
        setEditingId(null);
        setSelectedIds([]);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedIds, deleteSelected, setSelectedIds]);

  const zoomAtPoint = (point, factor) => {
    const nextScale = clampScale(view.scale * factor);
    const worldX = (point.x - view.x) / view.scale;
    const worldY = (point.y - view.y) / view.scale;
    onViewChange({
      scale: nextScale,
      x: point.x - worldX * nextScale,
      y: point.y - worldY * nextScale,
    });
  };

  const handleWheel = (event) => {
    event.evt.preventDefault();

    if (event.evt.ctrlKey || event.evt.metaKey) {
      const stage = stageRef.current;
      const pointer = stage?.getPointerPosition();
      if (!pointer) return;
      const factor = Math.exp(-event.evt.deltaY * 0.002);
      zoomAtPoint(pointer, factor);
      return;
    }

    onViewChange((current) => ({
      ...current,
      x: current.x - event.evt.deltaX,
      y: current.y - event.evt.deltaY,
    }));
  };

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === "=" || event.key === "+") {
        event.preventDefault();
        const point = { x: size.width / 2, y: size.height / 2 };
        zoomAtPoint(point, 1.2);
      } else if (event.key === "-") {
        event.preventDefault();
        const point = { x: size.width / 2, y: size.height / 2 };
        zoomAtPoint(point, 1 / 1.2);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [size, view]);

  const handleStageDragEnd = (event) => {
    onViewChange((current) => ({
      ...current,
      x: event.target.x(),
      y: event.target.y(),
    }));
  };

  const getWorldPoint = (event) => {
    const stage = event.target.getStage();
    return stage.getRelativePointerPosition();
  };

  const isShapeTool = [
    "rectangle",
    "roundedRect",
    "ellipse",
    "triangle",
    "diamond",
  ].includes(tool);

  const isConnectorTool = ["line", "elbow", "curved", "arrow"].includes(tool);

  const eraseAt = (point) => {
    setObjects((current) => current.filter((object) => {
      if (object.type === "stroke" || object.type === "highlighter" || object.type === "arrow") {
        if (!object.points || object.points.length < 4) return true;
        for (let index = 0; index < object.points.length - 2; index += 2) {
          if (pointToSegmentDistance(
            point,
            { x: object.points[index], y: object.points[index + 1] },
            { x: object.points[index + 2], y: object.points[index + 3] },
          ) < 18) {
            return false;
          }
        }
        return true;
      }

      if (!Number.isFinite(object.x) || !Number.isFinite(object.width)) return true;
      const inside =
        point.x >= object.x - 18 &&
        point.x <= object.x + object.width + 18 &&
        point.y >= object.y - 18 &&
        point.y <= object.y + object.height + 18;
      return !inside;
    }));
  };

  const handleMouseDown = (event) => {
    if (tool === "hand") return;
    const point = getWorldPoint(event);

    if (isConnectorTool) {
      if (!point) return;
      const sourceShape = [...objects]
        .reverse()
        .find((object) =>
          ["rectangle", "roundedRect", "ellipse", "triangle", "diamond", "text"].includes(object.type) &&
          point.x >= object.x &&
          point.x <= object.x + object.width &&
          point.y >= object.y &&
          point.y <= object.y + object.height,
        );
      setDraftConnector({
        tool,
        start: point,
        end: point,
        sourceShapeId: sourceShape?.id,
        sourceSide: sourceShape ? nearestSide(sourceShape, point) : null,
      });
      setSelectedIds([]);
      return;
    }

    if (tool === "pen" || tool === "highlighter") {
      if (!point) return;
      setDraftStroke({
        id: crypto.randomUUID(),
        type: tool,
        points: [point.x, point.y],
        stroke: drawingColor,
        strokeWidth: tool === "highlighter" ? Math.max(drawingSize, 16) : drawingSize,
        opacity: tool === "highlighter" ? Math.min(drawingOpacity, 0.35) : drawingOpacity,
        tension: 0.45,
        lineCap: "round",
        lineJoin: "round",
      });
      setSelectedIds([]);
      return;
    }

    if (tool === "eraser") {
      if (point) eraseAt(point);
      return;
    }

    if (event.target !== event.target.getStage()) return;

    if (isShapeTool) {
      const point = getWorldPoint(event);
      if (!point) return;
      setDraft({ type: tool, startX: point.x, startY: point.y, x: point.x, y: point.y, width: 0, height: 0 });
    } else if (tool === "select") {
      setSelectedIds([]);
    }
  };

  const handleMouseMove = (event) => {
    if (draftConnector) {
      const point = getWorldPoint(event);
      if (point) setDraftConnector((current) => ({ ...current, end: point }));
      return;
    }

    if (draftStroke) {
      const point = getWorldPoint(event);
      if (!point) return;
      setDraftStroke((current) => ({
        ...current,
        points: [...current.points, point.x, point.y],
      }));
      return;
    }

    if (tool === "eraser") {
      const point = getWorldPoint(event);
      if (point) eraseAt(point);
      return;
    }

    if (!draft) return;
    const point = getWorldPoint(event);
    if (!point) return;
    setDraft((current) => ({
      ...current,
      x: Math.min(current.startX, point.x),
      y: Math.min(current.startY, point.y),
      width: Math.abs(point.x - current.startX),
      height: Math.abs(point.y - current.startY),
    }));
  };

  const handleMouseUp = () => {
    if (draftConnector) {
      const targetShape = [...objects]
        .reverse()
        .find((object) =>
          ["rectangle", "roundedRect", "ellipse", "triangle", "diamond", "text"].includes(object.type) &&
          draftConnector.end.x >= object.x &&
          draftConnector.end.x <= object.x + object.width &&
          draftConnector.end.y >= object.y &&
          draftConnector.end.y <= object.y + object.height,
        );
      const sourceShape = objects.find((object) => object.id === draftConnector.sourceShapeId);

      if (sourceShape && targetShape && sourceShape.id !== targetShape.id) {
        const sourceSide = nearestSide(sourceShape, draftConnector.start);
        const targetSide = nearestSide(targetShape, draftConnector.end);
        const connector = {
          id: crypto.randomUUID(),
          type: "connector",
          sourceShapeId: sourceShape.id,
          targetShapeId: targetShape.id,
          sourceSide,
          targetSide,
          route: draftConnector.tool === "elbow"
            ? "elbow"
            : draftConnector.tool === "curved"
              ? "curved"
              : "straight",
          arrowStyle: draftConnector.tool === "arrow" ? "end" : "none",
          stroke: "#5368cf",
          strokeWidth: 2,
          opacity: 1,
        };
        setObjects((current) => [...current, connector]);
        setSelectedIds([connector.id]);
      }
      setDraftConnector(null);
      return;
    }

    if (draftStroke) {
      const pairs = [];
      for (let index = 0; index < draftStroke.points.length; index += 2) {
        pairs.push({ x: draftStroke.points[index], y: draftStroke.points[index + 1] });
      }
      const stroke = { ...draftStroke };
      setObjects((current) => {
        if (smartDrawing && pairs.length >= 5) {
          const recognized = recognizeStroke(pairs);
          if (recognized) return [...current, recognized];
        }
        return [...current, stroke];
      });
      setDraftStroke(null);
      return;
    }

    if (!draft) return;
    const width = draft.width > 8 ? draft.width : 160;
    const height = draft.height > 8 ? draft.height : 120;
    const object = {
      id: crypto.randomUUID(),
      type: draft.type,
      x: draft.width > 8 ? draft.x : draft.startX,
      y: draft.height > 8 ? draft.y : draft.startY,
      width,
      height,
      fill: "#ffffff",
      stroke: "#17243b",
      strokeWidth: 2,
      opacity: 1,
      dash: [],
      cornerRadius: 16,
      locked: false,
      rotation: 0,
    };
    setObjects((current) => [...current, object]);
    setSelectedIds([object.id]);
    setDraft(null);
  };

  const selectObject = (event, object) => {
    event.cancelBubble = true;
    if (object.locked && !event.evt.shiftKey) {
      setSelectedIds([object.id]);
      return;
    }
    if (event.evt.shiftKey) {
      setSelectedIds((current) =>
        current.includes(object.id)
          ? current.filter((id) => id !== object.id)
          : [...current, object.id],
      );
    } else {
      setSelectedIds([object.id]);
    }
  };

  const handleStageClick = (event) => {
    if (tool !== "text" || event.target !== event.target.getStage()) return;
    const point = getWorldPoint(event);
    if (!point) return;
    const object = {
      id: crypto.randomUUID(),
      type: "text",
      x: point.x,
      y: point.y,
      width: 240,
      height: 48,
      text: "",
      fontFamily: "Inter",
      fontSize: 24,
      bold: false,
      italic: false,
      underline: false,
      align: "left",
      textColor: "#17243b",
      background: "#ffffff",
      opacity: 1,
      lineHeight: 1.2,
      locked: false,
      rotation: 0,
    };
    setObjects((current) => [...current, object]);
    setSelectedIds([object.id]);
    setEditingId(object.id);
  };

  const handleCanvasPointerDown = (event) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const point = {
      x: (event.clientX - rect.left - view.x) / view.scale,
      y: (event.clientY - rect.top - view.y) / view.scale,
    };
    if (isShapeTool) {
      setDraft({
        type: tool,
        startX: point.x,
        startY: point.y,
        x: point.x,
        y: point.y,
        width: 0,
        height: 0,
      });
      setSelectedIds([]);
      return;
    }
    if (isConnectorTool) {
      const sourceShape = [...objects].reverse().find((object) =>
        ["rectangle", "roundedRect", "ellipse", "triangle", "diamond", "text"].includes(object.type) &&
        point.x >= object.x &&
        point.x <= object.x + object.width &&
        point.y >= object.y &&
        point.y <= object.y + object.height,
      );
      setDraftConnector({
        tool,
        start: point,
        end: point,
        sourceShapeId: sourceShape?.id,
        sourceSide: sourceShape ? nearestSide(sourceShape, point) : null,
      });
      setSelectedIds([]);
      return;
    }
    if (tool !== "text") return;
    const object = {
      id: crypto.randomUUID(),
      type: "text",
      x: point.x,
      y: point.y,
      width: 240,
      height: 48,
      text: "",
      fontFamily: "Inter",
      fontSize: 24,
      bold: false,
      italic: false,
      underline: false,
      align: "left",
      textColor: "#17243b",
      background: "#ffffff",
      opacity: 1,
      lineHeight: 1.2,
      locked: false,
      rotation: 0,
    };
    setObjects((current) => [...current, object]);
    setSelectedIds([object.id]);
    setEditingId(object.id);
  };

  const handleCanvasPointerMove = (event) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const point = {
      x: (event.clientX - rect.left - view.x) / view.scale,
      y: (event.clientY - rect.top - view.y) / view.scale,
    };
    if (draft) {
      setDraft((current) => ({
        ...current,
        x: Math.min(current.startX, point.x),
        y: Math.min(current.startY, point.y),
        width: Math.abs(point.x - current.startX),
        height: Math.abs(point.y - current.startY),
      }));
    }
    if (draftConnector) {
      setDraftConnector((current) => ({ ...current, end: point }));
    }
  };

  const handleCanvasPointerUp = () => {
    if (draft) {
      const width = draft.width > 8 ? draft.width : 160;
      const height = draft.height > 8 ? draft.height : 120;
      const object = {
        id: crypto.randomUUID(),
        type: draft.type,
        x: draft.width > 8 ? draft.x : draft.startX,
        y: draft.height > 8 ? draft.y : draft.startY,
        width,
        height,
        fill: "#ffffff",
        stroke: "#17243b",
        strokeWidth: 2,
        opacity: 1,
        dash: [],
        cornerRadius: 16,
        locked: false,
        rotation: 0,
      };
      setObjects((current) => [...current, object]);
      setSelectedIds([object.id]);
      setDraft(null);
    }
    if (draftConnector) {
      const targetShape = [...objects].reverse().find((object) =>
        ["rectangle", "roundedRect", "ellipse", "triangle", "diamond", "text"].includes(object.type) &&
        draftConnector.end.x >= object.x &&
        draftConnector.end.x <= object.x + object.width &&
        draftConnector.end.y >= object.y &&
        draftConnector.end.y <= object.y + object.height,
      );
      const sourceShape = objects.find((object) => object.id === draftConnector.sourceShapeId);
      if (sourceShape && targetShape && sourceShape.id !== targetShape.id) {
        const connector = {
          id: crypto.randomUUID(),
          type: "connector",
          sourceShapeId: sourceShape.id,
          targetShapeId: targetShape.id,
          sourceSide: nearestSide(sourceShape, draftConnector.start),
          targetSide: nearestSide(targetShape, draftConnector.end),
          route: draftConnector.tool === "elbow"
            ? "elbow"
            : draftConnector.tool === "curved"
              ? "curved"
              : "straight",
          arrowStyle: draftConnector.tool === "arrow" ? "end" : "none",
          stroke: "#5368cf",
          strokeWidth: 2,
          opacity: 1,
        };
        setObjects((current) => [...current, connector]);
        setSelectedIds([connector.id]);
      }
      setDraftConnector(null);
    }
  };

  const renderShape = (object, preview = false) => {
    const common = {
      fill: object.fill,
      stroke: object.stroke,
      strokeWidth: object.strokeWidth,
      opacity: object.opacity,
      dash: object.dash,
    };

    const getConnectorPoints = (connector) => {
      const source = objects.find((object) => object.id === connector.sourceShapeId);
      const target = objects.find((object) => object.id === connector.targetShapeId);
      if (!source || !target) return null;

      const start = attachmentPoint(source, connector.sourceSide);
      const end = attachmentPoint(target, connector.targetSide);

      if (connector.route === "elbow") {
        const horizontal = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y);
        if (horizontal) {
          const middleX = (start.x + end.x) / 2;
          return [start.x, start.y, middleX, start.y, middleX, end.y, end.x, end.y];
        }
        const middleY = (start.y + end.y) / 2;
        return [start.x, start.y, start.x, middleY, end.x, middleY, end.x, end.y];
      }
      if (connector.route === "curved") {
        const dx = (end.x - start.x) * 0.45;
        const dy = (end.y - start.y) * 0.45;
        return [
          start.x,
          start.y,
          start.x + dx,
          start.y,
          end.x - dx,
          end.y,
          end.x,
          end.y,
        ];
      }
      return [start.x, start.y, end.x, end.y];
    };

    if (object.type === "ellipse") {
      return (
        <Ellipse
          {...common}
          x={object.width / 2}
          y={object.height / 2}
          radiusX={Math.max(object.width / 2, 1)}
          radiusY={Math.max(object.height / 2, 1)}
        />
      );
    }
    if (object.type === "triangle" || object.type === "diamond") {
      return (
        <RegularPolygon
          {...common}
          x={object.width / 2}
          y={object.height / 2}
          sides={object.type === "triangle" ? 3 : 4}
          radius={Math.max(Math.min(object.width, object.height) / 2, 1)}
          rotation={object.type === "diamond" ? 45 : 0}
        />
      );
    }
    return (
      <Rect
        {...common}
        width={object.width}
        height={object.height}
        cornerRadius={object.type === "roundedRect" ? object.cornerRadius : 0}
      />
    );
  };

  return (
    <div
      ref={containerRef}
      className="infinite-canvas"
      onMouseDown={handleCanvasPointerDown}
      onMouseMove={handleCanvasPointerMove}
      onMouseUp={handleCanvasPointerUp}
      style={{
        backgroundImage: gridVisible
          ? "linear-gradient(to right, #e8edf4 1px, transparent 1px), linear-gradient(to bottom, #e8edf4 1px, transparent 1px)"
          : "none",
        backgroundSize: `${GRID_SIZE * view.scale}px ${GRID_SIZE * view.scale}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
    >
      {(() => {
        const editingObject = objects.find((object) => object.id === editingId);
        if (!editingObject) return null;
        const style = {
          left: editingObject.x * view.scale + view.x,
          top: editingObject.y * view.scale + view.y,
          width: Math.max(40, editingObject.width * view.scale),
          minHeight: Math.max(20, editingObject.height * view.scale),
          fontFamily: editingObject.fontFamily,
          fontSize: editingObject.fontSize * view.scale,
          fontStyle: editingObject.italic ? "italic" : "normal",
          fontWeight: editingObject.bold ? 700 : 400,
          textDecoration: editingObject.underline ? "underline" : "none",
          textAlign: editingObject.align,
          color: editingObject.textColor,
          opacity: editingObject.opacity,
        };
        return (
          <textarea
            className="text-edit-overlay"
            value={editingObject.text}
            style={style}
            aria-label="Edit text"
            autoFocus
            onChange={(event) => {
              const value = event.target.value;
              event.target.style.height = "auto";
              event.target.style.height = `${Math.max(
                editingObject.fontSize * view.scale * 1.6,
                event.target.scrollHeight,
              )}px`;
              updateObject(editingObject.id, {
                text: value,
                height: Math.max(
                  20,
                  event.target.scrollHeight / view.scale,
                ),
              });
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" || ((event.metaKey || event.ctrlKey) && event.key === "Enter")) {
                event.currentTarget.blur();
                setEditingId(null);
              }
            }}
          />
        );
      })()}
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={view.x}
        y={view.y}
        scaleX={view.scale}
        scaleY={view.scale}
        draggable={tool === "hand"}
        onWheel={handleWheel}
        onDragEnd={handleStageDragEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onTouchStart={handleMouseDown}
        onTouchMove={handleMouseMove}
        onTouchEnd={handleMouseUp}
        onContextMenu={(event) => event.evt.preventDefault()}
        className={tool === "hand" ? "canvas-stage canvas-stage--grabbing" : "canvas-stage"}
      >
        <Layer>
          {objects.map((object) => {
            if (object.type === "connector") {
              const points = getConnectorPoints(object);
              if (!points) return null;
              const isSelected = selectedIds.includes(object.id);
              return (
                <Line
                  key={object.id}
                  points={points}
                  stroke={isSelected ? "#5368cf" : object.stroke}
                  strokeWidth={object.strokeWidth}
                  opacity={object.opacity}
                  tension={object.route === "curved" ? 0.5 : 0}
                  bezier={object.route === "curved"}
                  lineCap="round"
                  lineJoin="round"
                  hitStrokeWidth={Math.max(18, object.strokeWidth + 12)}
                  pointerAtBeginning={object.arrowStyle === "both"}
                  pointerAtEnd={object.arrowStyle === "end" || object.arrowStyle === "both"}
                  pointerLength={12}
                  pointerWidth={10}
                  onClick={(event) => selectObject(event, object)}
                  onTap={(event) => selectObject(event, object)}
                />
              );
            }
            if (object.type === "text") {
              return (
                <Group
                  key={object.id}
                  ref={(node) => {
                    if (node) nodeRefs.current[object.id] = node;
                    else delete nodeRefs.current[object.id];
                  }}
                  x={object.x}
                  y={object.y}
                  width={object.width}
                  height={object.height}
                  rotation={object.rotation}
                  draggable={tool === "select" && !object.locked}
                  onClick={(event) => selectObject(event, object)}
                  onTap={(event) => selectObject(event, object)}
                  onDblClick={(event) => {
                    event.cancelBubble = true;
                    setEditingId(object.id);
                    setSelectedIds([object.id]);
                  }}
                  onDblTap={(event) => {
                    event.cancelBubble = true;
                    setEditingId(object.id);
                    setSelectedIds([object.id]);
                  }}
                  onDragEnd={(event) => {
                    updateObject(object.id, { x: event.target.x(), y: event.target.y() });
                  }}
                  onTransformEnd={(event) => {
                    const node = event.target;
                    const scaleX = node.scaleX();
                    const scaleY = node.scaleY();
                    node.scaleX(1);
                    node.scaleY(1);
                    updateObject(object.id, {
                      x: node.x(),
                      y: node.y(),
                      width: Math.max(40, object.width * scaleX),
                      height: Math.max(20, object.height * scaleY),
                      rotation: node.rotation(),
                    });
                  }}
                >
                  <Rect
                    width={object.width}
                    height={object.height}
                    fill={object.background}
                    opacity={object.opacity}
                    cornerRadius={8}
                    listening={false}
                  />
                  <Text
                    text={object.text || " "}
                    width={object.width}
                    height={object.height}
                    padding={8}
                    fontFamily={object.fontFamily}
                    fontSize={object.fontSize}
                    fontStyle={`${object.italic ? "italic " : ""}${object.bold ? "bold" : "normal"}`.trim()}
                    textDecoration={object.underline ? "underline" : ""}
                    align={object.align}
                    fill={object.textColor}
                    lineHeight={object.lineHeight}
                    opacity={editingId === object.id ? 0.15 : 1}
                    listening={false}
                  />
                </Group>
              );
            }
            if (object.type === "stroke" || object.type === "highlighter" || object.type === "arrow") {
              return (
                <Line
                  key={object.id}
                  points={object.points}
                  stroke={object.stroke}
                  strokeWidth={object.strokeWidth}
                  opacity={object.opacity}
                  tension={object.tension ?? 0}
                  lineCap="round"
                  lineJoin="round"
                  pointerAtEnd={object.type === "arrow"}
                  pointerLength={object.type === "arrow" ? 14 : 0}
                  pointerWidth={object.type === "arrow" ? 12 : 0}
                />
              );
            }
            return (
              <Group
                key={object.id}
                ref={(node) => {
                  if (node) nodeRefs.current[object.id] = node;
                  else delete nodeRefs.current[object.id];
                }}
                x={object.x}
                y={object.y}
                width={object.width}
                height={object.height}
                rotation={object.rotation}
                draggable={tool === "select" && !object.locked}
                onClick={(event) => selectObject(event, object)}
                onTap={(event) => selectObject(event, object)}
                onDragEnd={(event) => {
                  updateObject(object.id, { x: event.target.x(), y: event.target.y() });
                }}
                onTransformEnd={(event) => {
                  const node = event.target;
                  const scaleX = node.scaleX();
                  const scaleY = node.scaleY();
                  node.scaleX(1);
                  node.scaleY(1);
                  updateObject(object.id, {
                    x: node.x(),
                    y: node.y(),
                    width: Math.max(10, object.width * scaleX),
                    height: Math.max(10, object.height * scaleY),
                    rotation: node.rotation(),
                  });
                }}
              >
                {renderShape(object)}
              </Group>
            );
          })}
          {draftStroke && (
            <Line
              points={draftStroke.points}
              stroke={draftStroke.stroke}
              strokeWidth={draftStroke.strokeWidth}
              opacity={draftStroke.opacity}
              tension={draftStroke.tension}
              lineCap="round"
              lineJoin="round"
              listening={false}
            />
          )}
          {draftConnector && (
            <Line
              points={[
                draftConnector.sourceShapeId
                  ? attachmentPoint(
                      objects.find((object) => object.id === draftConnector.sourceShapeId),
                      draftConnector.sourceSide,
                    ).x
                  : draftConnector.start.x,
                draftConnector.sourceShapeId
                  ? attachmentPoint(
                      objects.find((object) => object.id === draftConnector.sourceShapeId),
                      draftConnector.sourceSide,
                    ).y
                  : draftConnector.start.y,
                draftConnector.end.x,
                draftConnector.end.y,
              ]}
              stroke="#5368cf"
              strokeWidth={2}
              opacity={0.75}
              dash={[8, 5]}
              lineCap="round"
              lineJoin="round"
              listening={false}
            />
          )}
          {draft && draft.width >= 0 && (
            <Group x={draft.x} y={draft.y} opacity={0.7}>
              {renderShape({
                type: draft.type,
                width: Math.max(draft.width, 1),
                height: Math.max(draft.height, 1),
                fill: "#eef1ff",
                stroke: "#5368cf",
                strokeWidth: 2,
                opacity: 0.8,
                dash: [8, 5],
                cornerRadius: 16,
              }, true)}
            </Group>
          )}
          {selectedIds.length > 0 && (
            <Transformer
              ref={transformerRef}
              rotateEnabled
              flipEnabled={false}
              borderStroke="#5368cf"
              borderStrokeWidth={1}
              anchorStroke="#5368cf"
              anchorFill="#ffffff"
              anchorSize={8}
              anchorCornerRadius={3}
              keepRatio={false}
              shouldOverdrawWholeArea
            />
          )}
        </Layer>
      </Stage>
    </div>
  );
}
