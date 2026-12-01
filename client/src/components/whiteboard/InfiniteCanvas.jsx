import { useEffect, useRef, useState } from "react";
import {
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  RegularPolygon,
  Stage,
  Text,
  Transformer,
} from "react-konva";
import {
  distance,
  pointToSegmentDistance,
  recognizeStroke,
} from "./shapeRecognition.js";
import { eraseStrokeAtPoint } from "./eraserGeometry.js";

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

function pointInPolygon(point, vertices) {
  let inside = false;
  for (let index = 0, previous = vertices.length - 1; index < vertices.length; previous = index, index += 1) {
    const currentPoint = vertices[index];
    const previousPoint = vertices[previous];
    const intersects =
      currentPoint.y > point.y !== previousPoint.y > point.y &&
      point.x <
        ((previousPoint.x - currentPoint.x) * (point.y - currentPoint.y)) /
          (previousPoint.y - currentPoint.y) +
          currentPoint.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

function objectContainsPoint(object, point) {
  if (
    !Number.isFinite(object.x) ||
    !Number.isFinite(object.y) ||
    !Number.isFinite(object.width) ||
    !Number.isFinite(object.height)
  ) return false;

  const padding = (object.strokeWidth ?? 0) / 2 + 2;
  if (object.type === "ellipse") {
    const radiusX = object.width / 2 + padding;
    const radiusY = object.height / 2 + padding;
    return (
      ((point.x - (object.x + object.width / 2)) / radiusX) ** 2 +
      ((point.y - (object.y + object.height / 2)) / radiusY) ** 2
    ) <= 1;
  }
  if (object.type === "triangle" || object.type === "diamond") {
    const sides = object.type === "triangle" ? 3 : 4;
    const radius = Math.max(Math.min(object.width, object.height) / 2, 1) + padding;
    const rotation = ((object.rotation ?? 0) + (object.type === "diamond" ? 45 : 0)) * Math.PI / 180;
    const vertices = Array.from({ length: sides }, (_, index) => {
      const angle = (index * Math.PI * 2) / sides - Math.PI / 2 + rotation;
      return {
        x: object.x + object.width / 2 + Math.cos(angle) * radius,
        y: object.y + object.height / 2 + Math.sin(angle) * radius,
      };
    });
    return pointInPolygon(point, vertices) || vertices.some((vertex, index) =>
      pointToSegmentDistance(point, vertex, vertices[(index + 1) % vertices.length]) <= padding,
    );
  }

  return (
    point.x >= object.x - padding &&
    point.x <= object.x + object.width + padding &&
    point.y >= object.y - padding &&
    point.y <= object.y + object.height + padding
  );
}

function CanvasImageObject({
  object,
  tool,
  nodeRefs,
  selectObject,
  updateObject,
  onImageError,
}) {
  const [image, setImage] = useState(null);

  useEffect(() => {
    const element = new window.Image();
    element.onload = () => setImage(element);
    element.onerror = () => onImageError("Could not display this image.");
    element.src = object.src;
    return () => {
      element.onload = null;
      element.onerror = null;
    };
  }, [object.src, onImageError]);

  return (
    <Group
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
      onDragEnd={(event) => updateObject(object.id, { x: event.target.x(), y: event.target.y() })}
      onTransformEnd={(event) => {
        const node = event.target;
        const scaleX = node.scaleX();
        const scaleY = node.scaleY();
        node.scaleX(1);
        node.scaleY(1);
        const aspectRatio = object.aspectRatio || object.width / object.height;
        const width = Math.abs(scaleX - 1) >= Math.abs(scaleY - 1)
          ? object.width * scaleX
          : object.height * scaleY * aspectRatio;
        updateObject(object.id, {
          x: node.x(),
          y: node.y(),
          width: Math.max(24, width),
          height: Math.max(24, width / aspectRatio),
          rotation: node.rotation(),
        });
      }}
    >
      {image && (
        <KonvaImage
          image={image}
          width={object.width}
          height={object.height}
          opacity={object.opacity}
        />
      )}
      {!image && (
        <Rect
          width={object.width}
          height={object.height}
          fill="#f1f4f8"
          stroke="#cbd3df"
          dash={[6, 4]}
        />
      )}
    </Group>
  );
}

export default function InfiniteCanvas({
  tool,
  onToolChange,
  shapeType,
  connectorRoute,
  connectorArrowStyle,
  eraserSize,
  laserDuration,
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
  remoteLaserStrokes = [],
  onLaserUpdate,
  onLaserEnd,
  onImageError,
  objectNodeRefs,
}) {
  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [draft, setDraft] = useState(null);
  const [draftStroke, setDraftStroke] = useState(null);
  const [draftConnector, setDraftConnector] = useState(null);
  const [laserStrokes, setLaserStrokes] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const transformerRef = useRef(null);
  const eraserActiveRef = useRef(false);
  const lastEraserPointRef = useRef(null);
  const lastLaserEmitAtRef = useRef(0);
  const laserTimeoutsRef = useRef(new Map());

  useEffect(() => () => {
    laserTimeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
    laserTimeoutsRef.current.clear();
  }, []);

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
      .map((id) => objectNodeRefs.current[id])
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
    if (event.target !== stageRef.current) return;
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

  const isShapeTool = tool === "shapes";

  const isConnectorTool = tool === "connector";

  const eraseObjectAtPoint = (current, point, radius, allowWholeObject = false) => {
    for (let index = current.length - 1; index >= 0; index -= 1) {
      const object = current[index];
      if (["stroke", "highlighter", "arrow"].includes(object.type)) {
        const fragments = eraseStrokeAtPoint(
          object,
          point,
          radius + (object.strokeWidth ?? 0) / 2,
        );
        if (fragments.length === 1 && fragments[0] === object) continue;
        return [
          ...current.slice(0, index),
          ...fragments,
          ...current.slice(index + 1),
        ];
      }

      if (!allowWholeObject) continue;

      if (object.type === "connector") {
        const points = getConnectorPoints(object, current);
        if (!points) continue;
        let hit = false;
        for (let pointIndex = 0; pointIndex < points.length - 2; pointIndex += 2) {
          if (pointToSegmentDistance(
            point,
            { x: points[pointIndex], y: points[pointIndex + 1] },
            { x: points[pointIndex + 2], y: points[pointIndex + 3] },
          ) <= (object.strokeWidth ?? 2) / 2 + 4) {
            hit = true;
            break;
          }
        }
        if (!hit) continue;
      } else if (!objectContainsPoint(object, point)) {
        continue;
      }

      return [...current.slice(0, index), ...current.slice(index + 1)];
    }
    return current;
  };

  const eraseAt = (point, allowWholeObject = true) => {
    setObjects((current) =>
      eraseObjectAtPoint(current, point, eraserSize / 2, allowWholeObject),
    );
  };

  const eraseAlongPath = (start, end) => {
    const spacing = Math.max(2, eraserSize / 4);
    const steps = Math.max(1, Math.ceil(distance(start, end) / spacing));
    setObjects((current) => {
      let next = current;
      for (let index = 1; index <= steps; index += 1) {
        const amount = index / steps;
        next = eraseObjectAtPoint(next, {
          x: start.x + (end.x - start.x) * amount,
          y: start.y + (end.y - start.y) * amount,
        }, eraserSize / 2, false);
      }
      return next;
    });
  };

  const handleMouseDown = (event) => {
    if (tool === "hand") return;
    const point = getWorldPoint(event);
    if (!point) return;
    if (isShapeTool) {
      if (event.target !== event.target.getStage()) return;
      setDraft({
        type: shapeType,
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
        route: connectorRoute,
        arrowStyle: connectorArrowStyle,
        start: point,
        end: point,
        sourceShapeId: sourceShape?.id,
        sourceSide: sourceShape ? nearestSide(sourceShape, point) : null,
      });
      setSelectedIds([]);
      return;
    }

    if (tool === "pen" || tool === "highlighter" || tool === "laser") {
      const isLaser = tool === "laser";
      lastLaserEmitAtRef.current = 0;
      setDraftStroke({
        id: crypto.randomUUID(),
        type: isLaser ? "laser" : tool === "highlighter" ? "highlighter" : "stroke",
        points: [point.x, point.y],
        stroke: isLaser ? "#22d3ee" : drawingColor,
        strokeWidth: isLaser
          ? Math.max(drawingSize, 3)
          : tool === "highlighter" ? Math.max(drawingSize, 16) : drawingSize,
        opacity: isLaser
          ? 1
          : tool === "highlighter" ? Math.min(drawingOpacity, 0.35) : drawingOpacity,
        tension: 0.45,
        lineCap: "round",
        lineJoin: "round",
      });
      setSelectedIds([]);
      return;
    }

    if (tool === "eraser") {
      eraserActiveRef.current = true;
      lastEraserPointRef.current = point;
      eraseAt(point);
      return;
    }

    if (event.target !== event.target.getStage()) return;

    if (tool === "text") {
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
    } else if (tool === "select") {
      setSelectedIds([]);
    }
  };

  const handleMouseMove = (event) => {
    if (draft || draftConnector) {
      const point = getWorldPoint(event);
      if (!point) return;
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
      return;
    }
    if (draftStroke) {
      const point = getWorldPoint(event);
      if (!point) return;
      const nextStroke = {
        ...draftStroke,
        points: [...draftStroke.points, point.x, point.y],
      };
      setDraftStroke(nextStroke);
      if (
        nextStroke.type === "laser" &&
        performance.now() - lastLaserEmitAtRef.current >= 50
      ) {
        lastLaserEmitAtRef.current = performance.now();
        onLaserUpdate?.(nextStroke);
      }
      return;
    }

    if (tool === "eraser") {
      if (!eraserActiveRef.current) return;
      const point = getWorldPoint(event);
      if (point) {
        const previousPoint = lastEraserPointRef.current;
        if (previousPoint) eraseAlongPath(previousPoint, point);
        lastEraserPointRef.current = point;
      }
      return;
    }

  };

  const handleMouseUp = () => {
    eraserActiveRef.current = false;
    lastEraserPointRef.current = null;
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
      onToolChange("select");
      return;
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
          route: draftConnector.route,
          arrowStyle: draftConnector.arrowStyle,
          stroke: "#5368cf",
          strokeWidth: 2,
          opacity: 1,
        };
        setObjects((current) => [...current, connector]);
        setSelectedIds([connector.id]);
      }
      setDraftConnector(null);
      onToolChange("select");
      return;
    }

    if (draftStroke) {
      if (draftStroke.type === "laser") {
        const laserStroke = { ...draftStroke };
        onLaserUpdate?.(laserStroke);
        onLaserEnd?.(laserStroke.id, laserDuration * 1000);
        setLaserStrokes((current) => [...current, laserStroke]);
        const timeout = window.setTimeout(() => {
          setLaserStrokes((current) =>
            current.filter((stroke) => stroke.id !== laserStroke.id),
          );
          laserTimeoutsRef.current.delete(laserStroke.id);
        }, laserDuration * 1000);
        laserTimeoutsRef.current.set(laserStroke.id, timeout);
        setDraftStroke(null);
        return;
      }

      const pairs = [];
      for (let index = 0; index < draftStroke.points.length; index += 2) {
        pairs.push({ x: draftStroke.points[index], y: draftStroke.points[index + 1] });
      }
      const stroke = {
        ...draftStroke,
        points: draftStroke.points.length === 2
          ? [...draftStroke.points, ...draftStroke.points]
          : draftStroke.points,
      };
      const recognized = smartDrawing && pairs.length >= 5
        ? recognizeStroke(pairs)
        : null;
      setObjects((current) => [...current, recognized ?? stroke]);
      if (recognized && ["rectangle", "ellipse", "triangle", "diamond"].includes(recognized.type)) {
        setSelectedIds([recognized.id]);
        onToolChange("select");
      }
      setDraftStroke(null);
    }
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

  const getConnectorPoints = (connector, currentObjects = objects) => {
    const source = currentObjects.find((object) => object.id === connector.sourceShapeId);
    const target = currentObjects.find((object) => object.id === connector.targetShapeId);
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

  const renderShape = (object, preview = false) => {
    const common = {
      fill: object.fill,
      stroke: object.stroke,
      strokeWidth: object.strokeWidth,
      opacity: object.opacity,
      dash: object.dash,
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

  const renderLaserStroke = (stroke, key) => (
    <Group key={key} listening={false}>
      <Line
        points={stroke.points}
        stroke="#22d3ee"
        strokeWidth={stroke.strokeWidth * 3}
        opacity={0.45}
        tension={stroke.tension}
        lineCap="round"
        lineJoin="round"
        shadowColor="#22d3ee"
        shadowBlur={18}
        shadowOpacity={0.9}
      />
      <Line
        points={stroke.points}
        stroke="#e0faff"
        strokeWidth={Math.max(2, stroke.strokeWidth * 0.7)}
        opacity={stroke.opacity}
        tension={stroke.tension}
        lineCap="round"
        lineJoin="round"
        shadowColor="#22d3ee"
        shadowBlur={8}
        shadowOpacity={1}
      />
    </Group>
  );

  return (
    <div
      ref={containerRef}
      className="infinite-canvas"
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
            if (object.type === "image") {
              return (
                <CanvasImageObject
                  key={object.id}
                  object={object}
                  tool={tool}
                  nodeRefs={objectNodeRefs}
                  selectObject={selectObject}
                  updateObject={updateObject}
                  onImageError={onImageError}
                />
              );
            }
            if (object.type === "connector") {
              const points = getConnectorPoints(object);
              if (!points) return null;
              const isSelected = selectedIds.includes(object.id);
              return (
                <Line
                  key={object.id}
                  ref={(node) => {
                    if (node) objectNodeRefs.current[object.id] = node;
                    else delete objectNodeRefs.current[object.id];
                  }}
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
                    if (node) objectNodeRefs.current[object.id] = node;
                    else delete objectNodeRefs.current[object.id];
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
                    opacity={object.opacity * (editingId === object.id ? 0.15 : 1)}
                    listening={false}
                  />
                </Group>
              );
            }
            if (object.type === "stroke" || object.type === "highlighter" || object.type === "arrow") {
              return (
                <Line
                  key={object.id}
                  ref={(node) => {
                    if (node) objectNodeRefs.current[object.id] = node;
                    else delete objectNodeRefs.current[object.id];
                  }}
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
                  if (node) objectNodeRefs.current[object.id] = node;
                  else delete objectNodeRefs.current[object.id];
                }}
                x={object.x}
                y={object.y}
                width={object.width}
                height={object.height}
                rotation={object.rotation}
                draggable={(tool === "select" || isShapeTool) && !object.locked}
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
          {remoteLaserStrokes.map((stroke) => renderLaserStroke(stroke, stroke.key))}
          {laserStrokes.map((stroke) => renderLaserStroke(stroke, stroke.id))}
          {draftStroke && (
            draftStroke.type === "laser"
              ? renderLaserStroke(draftStroke, "laser-draft")
              : (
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
              )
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
            />
          )}
        </Layer>
      </Stage>
    </div>
  );
}
