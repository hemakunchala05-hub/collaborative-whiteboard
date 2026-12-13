import { useEffect, useRef, useState } from "react";
import { Crown } from "lucide-react";
import {
  Circle,
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  RegularPolygon,
  Shape,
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
import {
  getShapeAnchorPoint,
  projectPointToShapeEdge,
} from "../../whiteboard/utils/connectorGeometry.js";
import { translateObjects } from "../../whiteboard/utils/objectMovement.js";

const MIN_SCALE = 0.1;
const MAX_SCALE = 4;
const GRID_SIZE = 24;
const CONNECTABLE_TYPES = ["rectangle", "roundedRect", "ellipse", "triangle", "diamond", "text", "sticky"];

function drawStickyNotePaper(context, shape) {
  const width = shape.width();
  const height = shape.height();

  context.beginPath();
  context.moveTo(7, 0);
  context.lineTo(width - 7, 0);
  context.quadraticCurveTo(width, 0, width, 7);
  context.lineTo(width, height - 7);
  context.quadraticCurveTo(width, height, width - 7, height);
  context.lineTo(48, height);
  context.quadraticCurveTo(22, height - 2, 13, height - 22);
  context.lineTo(0, height - 47);
  context.lineTo(0, 7);
  context.quadraticCurveTo(0, 0, 7, 0);
  context.closePath();
  context.fillStrokeShape(shape);
}

function colorWithOpacity(color, opacity) {
  const match = /^#([0-9a-f]{6})$/i.exec(color ?? "");
  if (!match) return color;
  const value = Number.parseInt(match[1], 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${Math.min(1, Math.max(0, opacity))})`;
}

function clampScale(scale) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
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
  const shapeType = object.boxShape ?? (object.type === "text" ? "roundedRect" : object.type);
  if (shapeType === "ellipse") {
    const radiusX = object.width / 2 + padding;
    const radiusY = object.height / 2 + padding;
    return (
      ((point.x - (object.x + object.width / 2)) / radiusX) ** 2 +
      ((point.y - (object.y + object.height / 2)) / radiusY) ** 2
    ) <= 1;
  }
  if (shapeType === "triangle" || shapeType === "diamond") {
    const sides = shapeType === "triangle" ? 3 : 4;
    const radius = Math.max(Math.min(object.width, object.height) / 2, 1) + padding;
    const rotation = ((object.rotation ?? 0) + (shapeType === "diamond" ? 45 : 0)) * Math.PI / 180;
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
  if (shapeType === "roundedRect") {
    const radius = Math.min(
      object.cornerRadius ?? (object.type === "text" ? 8 : 16),
      object.width / 2,
      object.height / 2,
    );
    const closestPoint = {
      x: Math.min(object.x + object.width - radius, Math.max(object.x + radius, point.x)),
      y: Math.min(object.y + object.height - radius, Math.max(object.y + radius, point.y)),
    };
    return distance(point, closestPoint) <= radius + padding;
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
  readOnly,
  nodeRefs,
  selectObject,
  updateObject,
  startObjectDrag,
  moveObjectDrag,
  finishObjectDrag,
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
      draggable={tool === "select" && !object.locked && !readOnly}
      onClick={(event) => selectObject(event, object)}
      onTap={(event) => selectObject(event, object)}
      onDragStart={(event) => startObjectDrag(object.id, event)}
      onDragMove={(event) => moveObjectDrag(object.id, event)}
      onDragEnd={(event) => finishObjectDrag(object.id, event)}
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
  readOnly = false,
  presenterCursor,
  onPresenterCursorUpdate,
  onPresenterCursorEnd,
}) {
  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const pinchGestureRef = useRef(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [draft, setDraft] = useState(null);
  const [draftStroke, setDraftStroke] = useState(null);
  const [draftConnector, setDraftConnector] = useState(null);
  const [connectorAnchorDraft, setConnectorAnchorDraft] = useState(null);
  const [objectDragPreview, setObjectDragPreview] = useState(null);
  const [laserStrokes, setLaserStrokes] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const transformerRef = useRef(null);
  const objectDragRef = useRef(null);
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
      .filter((id) => objects.find((object) => object.id === id)?.type !== "connector")
      .map((id) => objectNodeRefs.current[id])
      .filter(Boolean);
    transformer.nodes(nodes);
    transformer.getLayer()?.batchDraw();
  }, [selectedIds, objects]);

  useEffect(() => {
    if (readOnly) setEditingId(null);
  }, [readOnly]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (readOnly && event.key !== "Escape") return;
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
  }, [readOnly, selectedIds, deleteSelected, setSelectedIds]);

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
    if (readOnly) {
      if (event.target === event.target.getStage()) setSelectedIds([]);
      return;
    }
    if (["pen", "highlighter", "laser", "shapes", "connector", "text", "sticky"].includes(tool)) {
      onPresenterCursorUpdate?.(point);
    }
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
        CONNECTABLE_TYPES.includes(object.type) && objectContainsPoint(object, point),
      );
      setDraftConnector({
        route: connectorRoute,
        arrowStyle: connectorArrowStyle,
        start: point,
        end: point,
        sourceShapeId: sourceShape?.id,
        sourceAnchor: sourceShape ? projectPointToShapeEdge(sourceShape, point) : null,
        targetShapeId: null,
        targetAnchor: null,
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

    if (tool === "text" || tool === "sticky") {
      const isStickyNote = tool === "sticky";
      const object = {
        id: crypto.randomUUID(),
        type: isStickyNote ? "sticky" : "text",
        boxShape: isStickyNote ? "rectangle" : "roundedRect",
        x: point.x,
        y: point.y,
        width: isStickyNote ? 220 : 240,
        height: isStickyNote ? 180 : 48,
        text: "",
        fontFamily: "Inter",
        fontSize: isStickyNote ? 18 : 24,
        bold: false,
        italic: false,
        underline: false,
        align: "left",
        textColor: isStickyNote ? "#40351b" : "#17243b",
        background: isStickyNote ? "#fff2a8" : "#ffffff",
        ...(isStickyNote && { backgroundOpacity: 1 }),
        opacity: 1,
        lineHeight: isStickyNote ? 1.3 : 1.2,
        locked: false,
        rotation: 0,
      };
      setObjects((current) => [...current, object]);
      setSelectedIds([object.id]);
      setEditingId(object.id);
      onToolChange("select");
    } else if (tool === "select") {
      setSelectedIds([]);
    }
  };

  const getTouchGesture = (event) => {
    const touches = event.evt.touches;
    const container = containerRef.current;
    if (touches.length < 2 || !container) return null;

    const rect = container.getBoundingClientRect();
    const first = touches[0];
    const second = touches[1];
    return {
      center: {
        x: (first.clientX + second.clientX) / 2 - rect.left,
        y: (first.clientY + second.clientY) / 2 - rect.top,
      },
      distance: Math.max(
        1,
        Math.hypot(
          second.clientX - first.clientX,
          second.clientY - first.clientY,
        ),
      ),
    };
  };

  const handleTouchStart = (event) => {
    const gesture = getTouchGesture(event);
    if (!gesture) {
      if (!pinchGestureRef.current) handleMouseDown(event);
      return;
    }

    event.evt.preventDefault();
    if (pinchGestureRef.current) return;

    pinchGestureRef.current = { ...gesture, view };
    setDraft(null);
    setDraftStroke(null);
    setDraftConnector(null);
    setConnectorAnchorDraft(null);
    if (draftStroke?.type === "laser") {
      onLaserEnd?.(draftStroke.id, laserDuration * 1000);
    }
    eraserActiveRef.current = false;
    lastEraserPointRef.current = null;
    onPresenterCursorEnd?.();
  };

  const handleTouchMove = (event) => {
    const gesture = getTouchGesture(event);
    const initialGesture = pinchGestureRef.current;
    if (!gesture || !initialGesture) {
      if (event.evt.touches.length < 2) handleMouseMove(event);
      return;
    }

    event.evt.preventDefault();
    const nextScale = clampScale(
      initialGesture.view.scale * gesture.distance / initialGesture.distance,
    );
    const worldX = (
      initialGesture.center.x - initialGesture.view.x
    ) / initialGesture.view.scale;
    const worldY = (
      initialGesture.center.y - initialGesture.view.y
    ) / initialGesture.view.scale;
    onViewChange({
      scale: nextScale,
      x: gesture.center.x - worldX * nextScale,
      y: gesture.center.y - worldY * nextScale,
    });
  };

  const handleTouchEnd = (event) => {
    if (pinchGestureRef.current) {
      if (event.evt.touches.length < 2) pinchGestureRef.current = null;
      return;
    }
    handleMouseUp();
  };

  const handleMouseMove = (event) => {
    if (readOnly) return;
    if (draft || draftConnector) {
      const point = getWorldPoint(event);
      if (!point) return;
      onPresenterCursorUpdate?.(point);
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
        const targetShape = [...objects].reverse().find((object) =>
          CONNECTABLE_TYPES.includes(object.type) && objectContainsPoint(object, point),
        );
        setDraftConnector((current) => ({
          ...current,
          end: point,
          targetShapeId: targetShape?.id ?? null,
          targetAnchor: targetShape ? projectPointToShapeEdge(targetShape, point) : null,
        }));
      }
      return;
    }
    if (draftStroke) {
      const point = getWorldPoint(event);
      if (!point) return;
      onPresenterCursorUpdate?.(point);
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
    onPresenterCursorEnd?.();
    if (readOnly) return;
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
      const targetShape = objects.find((object) => object.id === draftConnector.targetShapeId) ??
        [...objects].reverse().find((object) =>
          CONNECTABLE_TYPES.includes(object.type) &&
          objectContainsPoint(object, draftConnector.end),
        );
      const sourceShape = objects.find((object) => object.id === draftConnector.sourceShapeId);
      if (sourceShape && targetShape && sourceShape.id !== targetShape.id) {
        const connector = {
          id: crypto.randomUUID(),
          type: "connector",
          sourceShapeId: sourceShape.id,
          targetShapeId: targetShape.id,
          sourceAnchor: draftConnector.sourceAnchor ??
            projectPointToShapeEdge(sourceShape, draftConnector.start),
          targetAnchor: draftConnector.targetAnchor ??
            projectPointToShapeEdge(targetShape, draftConnector.end),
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

  const startObjectDrag = (objectId) => {
    const draggingIds = selectedIds.includes(objectId) ? selectedIds : [objectId];
    const positions = new Map(
      objects
        .filter((object) =>
          draggingIds.includes(object.id) &&
          !object.locked &&
          Number.isFinite(object.x) &&
          Number.isFinite(object.y) &&
          objectNodeRefs.current[object.id],
        )
        .map((object) => [object.id, { x: object.x, y: object.y }]),
    );
    objectDragRef.current = positions.size > 1
      ? { objectId, positions }
      : null;
    setObjectDragPreview(null);
  };

  const moveObjectDrag = (objectId, event) => {
    const drag = objectDragRef.current;
    const start = drag?.positions.get(objectId);
    if (!drag || !start) return;

    const deltaX = event.target.x() - start.x;
    const deltaY = event.target.y() - start.y;
    setObjectDragPreview({ positions: drag.positions, x: deltaX, y: deltaY });
    for (const [selectedId, position] of drag.positions) {
      if (selectedId === objectId) continue;
      objectNodeRefs.current[selectedId]?.position({
        x: position.x + deltaX,
        y: position.y + deltaY,
      });
    }
  };

  const finishObjectDrag = (objectId, event) => {
    const drag = objectDragRef.current;
    objectDragRef.current = null;
    setObjectDragPreview(null);
    if (!drag) {
      updateObject(objectId, { x: event.target.x(), y: event.target.y() });
      return;
    }

    const start = drag.positions.get(objectId);
    if (!start) return;
    const deltaX = event.target.x() - start.x;
    const deltaY = event.target.y() - start.y;
    setObjects((current) => translateObjects(
      current,
      drag.positions,
      { x: deltaX, y: deltaY },
    ));
  };

  const getConnectorPoints = (connector, currentObjects = objects) => {
    const displayedObjects = objectDragPreview
      ? currentObjects.map((object) => {
          const position = objectDragPreview.positions.get(object.id);
          return position
            ? {
                ...object,
                x: position.x + objectDragPreview.x,
                y: position.y + objectDragPreview.y,
              }
            : object;
        })
      : currentObjects;
    const source = displayedObjects.find((object) => object.id === connector.sourceShapeId);
    const target = displayedObjects.find((object) => object.id === connector.targetShapeId);
    if (!source || !target) return null;

    const activeConnector = connectorAnchorDraft?.id === connector.id
      ? { ...connector, [connectorAnchorDraft.endpoint]: connectorAnchorDraft.anchor }
      : connector;
    const start = getShapeAnchorPoint(source, activeConnector.sourceAnchor, activeConnector.sourceSide);
    const end = getShapeAnchorPoint(target, activeConnector.targetAnchor, activeConnector.targetSide);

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

  const draftSourceShape = objects.find((object) => object.id === draftConnector?.sourceShapeId);
  const draftTargetShape = objects.find((object) => object.id === draftConnector?.targetShapeId);
  const draftSourcePoint = draftSourceShape
    ? getShapeAnchorPoint(draftSourceShape, draftConnector.sourceAnchor)
    : draftConnector?.start;
  const draftTargetPoint = draftTargetShape
    ? getShapeAnchorPoint(draftTargetShape, draftConnector.targetAnchor)
    : draftConnector?.end;
  const hasTransformableSelection = selectedIds.some((id) =>
    objects.find((object) => object.id === id)?.type !== "connector",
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
        const isStickyNote = editingObject.type === "sticky";
        const editorPadding = isStickyNote ? 22 * view.scale : 8;
        const style = {
          left: editingObject.x * view.scale + view.x,
          top: editingObject.y * view.scale + view.y,
          width: Math.max(
            (isStickyNote ? 140 : 40) * view.scale,
            editingObject.width * view.scale,
          ),
          minHeight: Math.max(
            (isStickyNote ? 160 : 20) * view.scale,
            editingObject.height * view.scale,
          ),
          boxSizing: "border-box",
          padding: editorPadding,
          border: isStickyNote ? "1px solid rgba(64, 53, 27, 0.18)" : undefined,
          borderRadius: isStickyNote ? 3 : undefined,
          backgroundColor: isStickyNote
            ? colorWithOpacity(
              editingObject.background,
              editingObject.backgroundOpacity ?? 1,
            )
            : undefined,
          boxShadow: isStickyNote ? "0 8px 18px rgba(32, 48, 78, 0.16)" : undefined,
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
            aria-label={isStickyNote ? "Edit sticky note" : "Edit text"}
            autoFocus
            onChange={(event) => {
              const value = event.target.value;
              onPresenterCursorUpdate?.({
                x: editingObject.x,
                y: editingObject.y,
              });
              event.target.style.height = "auto";
              event.target.style.height = `${Math.max(
                editingObject.fontSize * view.scale * 1.6,
                event.target.scrollHeight,
              )}px`;
              updateObject(editingObject.id, {
                text: value,
                height: Math.max(
                  isStickyNote ? 160 : 20,
                  event.target.scrollHeight / view.scale,
                ),
              });
            }}
            onBlur={() => {
              setEditingId(null);
              onPresenterCursorEnd?.();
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
        draggable={tool === "hand" && !readOnly}
        onWheel={handleWheel}
        onDragEnd={handleStageDragEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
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
                  readOnly={readOnly}
                  nodeRefs={objectNodeRefs}
                  selectObject={selectObject}
                  updateObject={updateObject}
                  startObjectDrag={startObjectDrag}
                  moveObjectDrag={moveObjectDrag}
                  finishObjectDrag={finishObjectDrag}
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
            if (object.type === "text" || object.type === "sticky") {
              const isStickyNote = object.type === "sticky";
              const boxType = isStickyNote ? "rectangle" : object.boxShape ?? "roundedRect";
              const centeredText = ["ellipse", "triangle", "diamond"].includes(boxType);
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
                  draggable={tool === "select" && !object.locked && !readOnly}
                  onClick={(event) => selectObject(event, object)}
                  onTap={(event) => selectObject(event, object)}
                  onDblClick={(event) => {
                    if (readOnly) return;
                    event.cancelBubble = true;
                    setEditingId(object.id);
                    setSelectedIds([object.id]);
                    onPresenterCursorUpdate?.({ x: object.x, y: object.y });
                  }}
                  onDblTap={(event) => {
                    if (readOnly) return;
                    event.cancelBubble = true;
                    setEditingId(object.id);
                    setSelectedIds([object.id]);
                    onPresenterCursorUpdate?.({ x: object.x, y: object.y });
                  }}
                  onDragStart={(event) => startObjectDrag(object.id, event)}
                  onDragMove={(event) => moveObjectDrag(object.id, event)}
                  onDragEnd={(event) => {
                    finishObjectDrag(object.id, event);
                  }}
                  onTransformEnd={(event) => {
                    const node = event.target;
                    const scaleX = node.scaleX();
                    const scaleY = node.scaleY();
                    const minimumWidth = isStickyNote ? 140 : 40;
                    const minimumHeight = isStickyNote ? 120 : 20;
                    node.scaleX(1);
                    node.scaleY(1);
                    updateObject(object.id, {
                      x: node.x(),
                      y: node.y(),
                      width: Math.max(minimumWidth, object.width * scaleX),
                      height: Math.max(minimumHeight, object.height * scaleY),
                      rotation: node.rotation(),
                    });
                  }}
                >
                  {isStickyNote ? (
                    <Shape
                      sceneFunc={drawStickyNotePaper}
                      width={object.width}
                      height={object.height}
                      fill={object.background}
                      stroke="rgba(64, 53, 27, 0.18)"
                      strokeWidth={1}
                      opacity={object.backgroundOpacity ?? 1}
                      shadowColor="#202f4d"
                      shadowBlur={12}
                      shadowOffsetY={5}
                      shadowOpacity={0.2}
                    />
                  ) : renderShape({
                    ...object,
                    type: boxType,
                    fill: object.background,
                    stroke: object.boxStroke ?? "#cbd3df",
                    strokeWidth: 1,
                    dash: [],
                    cornerRadius: boxType === "roundedRect" ? object.cornerRadius ?? 8 : 0,
                  })}
                  {isStickyNote && (
                    <>
                      <Line
                        points={[
                          0, object.height - 47,
                          13, object.height - 22,
                          48, object.height,
                        ]}
                        stroke="rgba(64, 53, 27, 0.18)"
                        strokeWidth={1}
                        opacity={object.backgroundOpacity ?? 1}
                        listening={false}
                      />
                      <Rect
                        x={object.width * 0.32}
                        y={-13}
                        width={object.width * 0.36}
                        height={28}
                        fill="#e8dcc2"
                        stroke="rgba(112, 96, 62, 0.12)"
                        strokeWidth={1}
                        opacity={0.82}
                        rotation={-2}
                        shadowColor="#202f4d"
                        shadowBlur={4}
                        shadowOffsetY={2}
                        shadowOpacity={0.12}
                        listening={false}
                      />
                    </>
                  )}
                  <Text
                    text={object.text || " "}
                    width={object.width}
                    height={object.height}
                    padding={isStickyNote ? 22 : 8}
                    fontFamily={object.fontFamily}
                    fontSize={object.fontSize}
                    fontStyle={`${object.italic ? "italic " : ""}${object.bold ? "bold" : "normal"}`.trim()}
                    textDecoration={object.underline ? "underline" : ""}
                    align={object.align}
                    verticalAlign={centeredText ? "middle" : "top"}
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
                draggable={(tool === "select" || isShapeTool) && !object.locked && !readOnly}
                onClick={(event) => selectObject(event, object)}
                onTap={(event) => selectObject(event, object)}
                onDragStart={(event) => startObjectDrag(object.id, event)}
                onDragMove={(event) => moveObjectDrag(object.id, event)}
                onDragEnd={(event) => {
                  finishObjectDrag(object.id, event);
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
          {objects
            .filter((object) => (
              !readOnly &&
              object.type === "connector" &&
              selectedIds.includes(object.id)
            ))
            .flatMap((connector) => {
              const source = objects.find((object) => object.id === connector.sourceShapeId);
              const target = objects.find((object) => object.id === connector.targetShapeId);
              const points = getConnectorPoints(connector);
              if (!source || !target || !points) return [];
              return [
                ["sourceAnchor", source, points[0], points[1]],
                ["targetAnchor", target, points[points.length - 2], points[points.length - 1]],
              ].map(([endpoint, shape, x, y]) => (
                <Circle
                  key={`${connector.id}-${endpoint}`}
                  x={x}
                  y={y}
                  radius={6}
                  fill="#ffffff"
                  stroke="#5368cf"
                  strokeWidth={2}
                  draggable
                  onMouseDown={(event) => {
                    event.cancelBubble = true;
                  }}
                  onTouchStart={(event) => {
                    event.cancelBubble = true;
                  }}
                  onDragMove={(event) => {
                    const anchor = projectPointToShapeEdge(shape, event.target.position());
                    setConnectorAnchorDraft({ id: connector.id, endpoint, anchor });
                  }}
                  onDragEnd={(event) => {
                    const anchor = projectPointToShapeEdge(shape, event.target.position());
                    updateObject(connector.id, { [endpoint]: anchor });
                    setConnectorAnchorDraft(null);
                  }}
                />
              ));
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
                draftSourcePoint.x,
                draftSourcePoint.y,
                draftTargetPoint.x,
                draftTargetPoint.y,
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
          {hasTransformableSelection && !readOnly && (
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
      {presenterCursor && (
        <div
          className="presenter-live-cursor"
          style={{
            left: presenterCursor.x * view.scale + view.x,
            top: presenterCursor.y * view.scale + view.y,
          }}
          aria-hidden="true"
        >
          <Crown size={13} />
          <span>Presenter</span>
        </div>
      )}
    </div>
  );
}
