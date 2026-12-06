const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const shapeTypeOf = (shape) => shape.boxShape ?? (shape.type === "text" ? "roundedRect" : shape.type);

function rotatePoint(point, center, degrees) {
  const radians = (degrees * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const x = point.x - center.x;
  const y = point.y - center.y;

  return {
    x: center.x + x * cosine - y * sine,
    y: center.y + x * sine + y * cosine,
  };
}

function legacyAnchor(side) {
  switch (side) {
    case "top": return { x: 0.5, y: 0 };
    case "right": return { x: 1, y: 0.5 };
    case "bottom": return { x: 0.5, y: 1 };
    case "left": return { x: 0, y: 0.5 };
    default: return { x: 0.5, y: 0.5 };
  }
}

function projectToSegment(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const amount = lengthSquared === 0
    ? 0
    : clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0, 1);
  const projected = { x: start.x + dx * amount, y: start.y + dy * amount };
  return {
    point: projected,
    distanceSquared: (point.x - projected.x) ** 2 + (point.y - projected.y) ** 2,
  };
}

function polygonVertices(shape) {
  const shapeType = shapeTypeOf(shape);
  const sides = shapeType === "triangle" ? 3 : 4;
  const radius = Math.max(Math.min(shape.width, shape.height) / 2, 1);
  const rotation = shapeType === "diamond" ? 45 : 0;
  return Array.from({ length: sides }, (_, index) => {
    const angle = (index * Math.PI * 2) / sides - Math.PI / 2 + (rotation * Math.PI) / 180;
    return {
      x: shape.x + shape.width / 2 + Math.cos(angle) * radius,
      y: shape.y + shape.height / 2 + Math.sin(angle) * radius,
    };
  });
}

function closestOnRoundedRectangle(shape, point) {
  const shapeType = shapeTypeOf(shape);
  const radius = shapeType === "roundedRect"
    ? clamp(shape.cornerRadius ?? 16, 0, Math.min(shape.width, shape.height) / 2)
    : 0;
  const left = shape.x;
  const right = shape.x + shape.width;
  const top = shape.y;
  const bottom = shape.y + shape.height;
  const candidates = [
    projectToSegment(point, { x: left + radius, y: top }, { x: right - radius, y: top }),
    projectToSegment(point, { x: right, y: top + radius }, { x: right, y: bottom - radius }),
    projectToSegment(point, { x: right - radius, y: bottom }, { x: left + radius, y: bottom }),
    projectToSegment(point, { x: left, y: bottom - radius }, { x: left, y: top + radius }),
  ];

  if (radius > 0) {
    const corners = [
      { center: { x: left + radius, y: top + radius }, start: Math.PI, end: Math.PI * 1.5 },
      { center: { x: right - radius, y: top + radius }, start: Math.PI * 1.5, end: Math.PI * 2 },
      { center: { x: right - radius, y: bottom - radius }, start: 0, end: Math.PI / 2 },
      { center: { x: left + radius, y: bottom - radius }, start: Math.PI / 2, end: Math.PI },
    ];
    for (const { center, start, end } of corners) {
      let angle = Math.atan2(point.y - center.y, point.x - center.x);
      if (angle < 0) angle += Math.PI * 2;
      angle = clamp(angle, start, end);
      const projected = {
        x: center.x + Math.cos(angle) * radius,
        y: center.y + Math.sin(angle) * radius,
      };
      candidates.push({
        point: projected,
        distanceSquared: (point.x - projected.x) ** 2 + (point.y - projected.y) ** 2,
      });
    }
  }

  return candidates.reduce((nearest, candidate) =>
    candidate.distanceSquared < nearest.distanceSquared ? candidate : nearest,
  ).point;
}

export function getShapeAnchorPoint(shape, anchor, side) {
  if (!shape) return null;
  const normalized = anchor ?? legacyAnchor(side);
  const localPoint = {
    x: shape.x + clamp(normalized.x, 0, 1) * shape.width,
    y: shape.y + clamp(normalized.y, 0, 1) * shape.height,
  };
  const center = { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
  return rotatePoint(localPoint, center, shape.rotation ?? 0);
}

export function projectPointToShapeEdge(shape, point) {
  if (!shape || shape.width <= 0 || shape.height <= 0) return null;
  const shapeType = shapeTypeOf(shape);
  const center = { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
  const localPoint = rotatePoint(point, center, -(shape.rotation ?? 0));
  let edgePoint;

  if (shapeType === "ellipse") {
    const radiusX = shape.width / 2;
    const radiusY = shape.height / 2;
    const angle = Math.atan2(
      (localPoint.y - center.y) * radiusX,
      (localPoint.x - center.x) * radiusY,
    );
    edgePoint = {
      x: center.x + radiusX * Math.cos(angle),
      y: center.y + radiusY * Math.sin(angle),
    };
  } else if (shapeType === "triangle" || shapeType === "diamond") {
    const vertices = polygonVertices(shape);
    edgePoint = vertices.reduce((nearest, start, index) => {
      const candidate = projectToSegment(localPoint, start, vertices[(index + 1) % vertices.length]);
      return candidate.distanceSquared < nearest.distanceSquared
        ? candidate
        : nearest;
    }, { point: vertices[0], distanceSquared: Infinity }).point;
  } else {
    edgePoint = closestOnRoundedRectangle(shape, localPoint);
  }

  return {
    x: clamp((edgePoint.x - shape.x) / shape.width, 0, 1),
    y: clamp((edgePoint.y - shape.y) / shape.height, 0, 1),
  };
}
