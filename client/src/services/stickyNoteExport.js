export async function saveStickyNote(text) {
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new TypeError("Add text to the sticky note before saving it.");
  }

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    await navigator.share({
      title: "Whiteboard sticky note",
      text,
    });
    return "shared";
  }

  if (typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return "copied";
  }

  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "sticky-note.txt";
  document.body.append(link);
  try {
    link.click();
    return "downloaded";
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}
