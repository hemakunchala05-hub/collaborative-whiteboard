export function translateObjects(objects, positions, delta) {
  return objects.map((object) => {
    const position = positions.get(object.id);
    return position
      ? { ...object, x: position.x + delta.x, y: position.y + delta.y }
      : object;
  });
}
