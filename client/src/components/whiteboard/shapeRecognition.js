function createShape(type, bounds) {
  return {
    id: crypto.randomUUID(),
    type,
    x: bounds.minX,
    y: bounds.minY,
    width: bounds.width,
    height: bounds.height,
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

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pointToSegmentDistance(point, start, end) {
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

function simplifyPolyline(points, tolerance) {
  const simplifyRange = (startIndex, endIndex) => {
    let splitIndex = -1;
    let maxDistance = tolerance;
    for (let index = startIndex + 1; index < endIndex; index += 1) {
      const currentDistance = pointToSegmentDistance(
        points[index],
        points[startIndex],
        points[endIndex],
      );
      if (currentDistance > maxDistance) {
        maxDistance = currentDistance;
        splitIndex = index;
      }
    }
    if (splitIndex === -1) return [points[startIndex], points[endIndex]];
    const first = simplifyRange(startIndex, splitIndex);
    const second = simplifyRange(splitIndex, endIndex);
    return [...first.slice(0, -1), ...second];
  };

  return points.length > 2
    ? simplifyRange(0, points.length - 1)
    : points;
}

function simplifyClosedStroke(points, tolerance) {
  const closedPoints = [...points];
  if (distance(closedPoints[0], closedPoints.at(-1)) > 1) {
    closedPoints.push(closedPoints[0]);
  }
  if (closedPoints.length < 5) return [];

  let splitIndex = 1;
  for (let index = 2; index < closedPoints.length - 1; index += 1) {
    if (distance(closedPoints[index], closedPoints[0]) > distance(closedPoints[splitIndex], closedPoints[0])) {
      splitIndex = index;
    }
  }
  if (splitIndex >= closedPoints.length - 2) return [];

  const firstArc = simplifyPolyline(closedPoints.slice(0, splitIndex + 1), tolerance);
  const secondArc = simplifyPolyline(closedPoints.slice(splitIndex), tolerance);
  return [...firstArc.slice(0, -1), ...secondArc.slice(0, -1)];
}

function polygonArea(points) {
  let twiceArea = 0;
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length];
    twiceArea += point.x * next.y - next.x * point.y;
  });
  return Math.abs(twiceArea) / 2;
}

function classifyTriangle(points, bounds) {
  if (points.length !== 3 || polygonArea(points) / (bounds.width * bounds.height) < 0.14) {
    return null;
  }
  return "triangle";
}

function classifyQuadrilateral(points) {
  if (points.length !== 4) return null;
  const edges = points.map((point, index) => {
    const next = points[(index + 1) % points.length];
    return { x: next.x - point.x, y: next.y - point.y };
  });
  const lengths = edges.map((edge) => Math.hypot(edge.x, edge.y));
  if (lengths.some((length) => length < 1)) return null;

  const crosses = [
    Math.abs(edges[0].x * edges[2].y - edges[0].y * edges[2].x) /
      (lengths[0] * lengths[2]),
    Math.abs(edges[1].x * edges[3].y - edges[1].y * edges[3].x) /
      (lengths[1] * lengths[3]),
  ];
  if (crosses.some((cross) => cross > 0.4)) return null;

  const rightAngleErrors = edges.map((edge, index) =>
    Math.abs(
      (edge.x * edges[(index + 1) % 4].x + edge.y * edges[(index + 1) % 4].y) /
        (lengths[index] * lengths[(index + 1) % 4]),
    ),
  );
  const isRectangle = rightAngleErrors.every((error) => error < 0.4);
  const sideRatio = Math.max(...lengths) / Math.min(...lengths);
  const firstDiagonal = {
    x: points[2].x - points[0].x,
    y: points[2].y - points[0].y,
  };
  const secondDiagonal = {
    x: points[3].x - points[1].x,
    y: points[3].y - points[1].y,
  };
  const firstLength = Math.hypot(firstDiagonal.x, firstDiagonal.y);
  const secondLength = Math.hypot(secondDiagonal.x, secondDiagonal.y);
  const hasDiamondOrientation =
    (Math.abs(firstDiagonal.x) / firstLength < 0.3 &&
      Math.abs(secondDiagonal.y) / secondLength < 0.3) ||
    (Math.abs(firstDiagonal.y) / firstLength < 0.3 &&
      Math.abs(secondDiagonal.x) / secondLength < 0.3);

  if (sideRatio < 1.25 && (!isRectangle || hasDiamondOrientation)) {
    return "diamond";
  }
  return isRectangle ? "rectangle" : null;
}

function recognizeEllipse(points, bounds, perimeter) {
  const radiusX = bounds.width / 2;
  const radiusY = bounds.height / 2;
  const aspectRatio = bounds.width / bounds.height;
  if (aspectRatio < 0.2 || aspectRatio > 5) return null;

  const radii = points.map((point) =>
    Math.hypot(
      (point.x - bounds.centerX) / radiusX,
      (point.y - bounds.centerY) / radiusY,
    ),
  );
  const meanAbsoluteError =
    radii.reduce((sum, radius) => sum + Math.abs(radius - 1), 0) / radii.length;
  const rootMeanSquaredError = Math.sqrt(
    radii.reduce((sum, radius) => sum + (radius - 1) ** 2, 0) / radii.length,
  );
  const idealPerimeter = Math.PI * (
    3 * (bounds.width + bounds.height) -
    Math.sqrt(
      (3 * bounds.width + bounds.height) *
      (bounds.width + 3 * bounds.height),
    )
  ) / 2;
  const perimeterRatio = perimeter / idealPerimeter;

  return meanAbsoluteError < 0.16 &&
    rootMeanSquaredError < 0.2 &&
    perimeterRatio > 0.72 &&
    perimeterRatio < 1.35
    ? "ellipse"
    : null;
}

export function recognizeStroke(points) {
  if (points.length < 5) return null;

  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const bounds = {
    minX,
    minY,
    width: maxX - minX,
    height: maxY - minY,
  };
  if (bounds.width < 14 || bounds.height < 14) return null;

  bounds.centerX = (minX + maxX) / 2;
  bounds.centerY = (minY + maxY) / 2;
  const start = points[0];
  const end = points.at(-1);
  let perimeter = distance(start, end);
  for (let index = 1; index < points.length; index += 1) {
    perimeter += distance(points[index - 1], points[index]);
  }

  const diagonal = Math.hypot(bounds.width, bounds.height);
  const closed = distance(start, end) <= Math.max(14, diagonal * 0.18);
  if (closed && perimeter > 40) {
    for (const toleranceRatio of [0.025, 0.04, 0.06, 0.08]) {
      const polygon = simplifyClosedStroke(points, diagonal * toleranceRatio);
      const triangleType = classifyTriangle(polygon, bounds);
      if (triangleType) return createShape(triangleType, bounds);
      const quadrilateralType = classifyQuadrilateral(polygon);
      if (quadrilateralType) return createShape(quadrilateralType, bounds);
    }

    const ellipseType = recognizeEllipse(points, bounds, perimeter);
    if (ellipseType) return createShape(ellipseType, bounds);
    return null;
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
        pointToSegmentDistance(point, start, end) > endpointDistance * 0.08,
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
