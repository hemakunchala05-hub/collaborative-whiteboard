function equalObject(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function mergeBoardObjects(baseObjects, localObjects, remoteObjects) {
  const baseById = new Map(baseObjects.map((object) => [object.id, object]));
  const localById = new Map(localObjects.map((object) => [object.id, object]));
  const mergedById = new Map(remoteObjects.map((object) => [object.id, object]));

  for (const [id, baseObject] of baseById) {
    const localObject = localById.get(id);
    if (!localObject) {
      mergedById.delete(id);
    } else if (!equalObject(localObject, baseObject)) {
      mergedById.set(id, localObject);
    }
  }

  for (const [id, localObject] of localById) {
    if (!baseById.has(id)) mergedById.set(id, localObject);
  }

  return [...mergedById.values()];
}
