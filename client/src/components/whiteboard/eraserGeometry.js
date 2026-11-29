function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointAt(start, end, amount) {
  return {
    x: start.x + (end.x - start.x) * amount,
    y: start.y + (end.y - start.y) * amount,
  };
}

function segmentOutsideCircle(start, end, center, radius) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const a = dx * dx + dy * dy;
  if (a === 0) return distance(start, center) <= radius ? [] : [[0, 1]];

  const fx = start.x - center.x;
  const fy = start.y - center.y;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const closestAmount = Math.max(0, Math.min(1, -(fx * dx + fy * dy) / a));
  if (distance(pointAt(start, end, closestAmount), center) >= radius) {
    return [[0, 1]];
  }

  const discriminant = b * b - 4 * a * c;
  if (discriminant <= 0) return [];
  const root = Math.sqrt(discriminant);
  const firstIntersection = (-b - root) / (2 * a);
  const secondIntersection = (-b + root) / (2 * a);
  if (secondIntersection <= 0 || firstIntersection >= 1) return [[0, 1]];

  const insideStart = Math.max(0, firstIntersection);
  const insideEnd = Math.min(1, secondIntersection);
  if (insideStart >= insideEnd) return [[0, 1]];

  const outsideIntervals = [];
  if (insideStart > 0) outsideIntervals.push([0, insideStart]);
  if (insideEnd < 1) outsideIntervals.push([insideEnd, 1]);
  return outsideIntervals;
}

export function eraseStrokeAtPoint(stroke, center, radius) {
  if (!stroke.points || stroke.points.length < 4 || radius <= 0) return [stroke];

  const fragments = [];
  let current = [];
  let erased = false;
  const flush = () => {
    if (current.length >= 2) fragments.push(current);
    current = [];
  };
  const appendPoint = (point) => {
    if (current.length === 0 || distance(current[current.length - 1], point) > 0.001) {
      current.push(point);
    }
  };

  for (let index = 0; index < stroke.points.length - 2; index += 2) {
    const start = { x: stroke.points[index], y: stroke.points[index + 1] };
    const end = { x: stroke.points[index + 2], y: stroke.points[index + 3] };
    const outsideIntervals = segmentOutsideCircle(start, end, center, radius);
    if (
      outsideIntervals.length === 1 &&
      outsideIntervals[0][0] === 0 &&
      outsideIntervals[0][1] === 1
    ) {
      appendPoint(start);
      appendPoint(end);
      continue;
    }

    erased = true;
    if (outsideIntervals.length === 0) {
      flush();
      continue;
    }

    for (const [startAmount, endAmount] of outsideIntervals) {
      if (startAmount > 0) flush();
      appendPoint(pointAt(start, end, startAmount));
      appendPoint(pointAt(start, end, endAmount));
      if (endAmount < 1) flush();
    }
  }
  flush();

  if (!erased) return [stroke];
  const arrowTip = stroke.type === "arrow"
    ? {
        x: stroke.points[stroke.points.length - 2],
        y: stroke.points[stroke.points.length - 1],
      }
    : null;
  return fragments.map((fragment, index) => {
    const keepsArrowHead = arrowTip && distance(fragment[fragment.length - 1], arrowTip) < 0.001;
    return {
      ...stroke,
      id: index === 0 ? stroke.id : crypto.randomUUID(),
      type: stroke.type === "arrow" && !keepsArrowHead ? "stroke" : stroke.type,
      points: fragment.flatMap((point) => [point.x, point.y]),
    };
  });
}
