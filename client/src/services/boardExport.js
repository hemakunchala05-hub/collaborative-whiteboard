import Konva from "konva";

const EXPORT_PADDING = 32;
const MAX_EXPORT_SIDE = 16000;
const MAX_EXPORT_PIXELS = 40_000_000;

function getExportBounds(nodes) {
  const layer = nodes[0]?.getLayer();
  const bounds = nodes
    .filter((node) => node && node.getLayer() === layer)
    .map((node) => node.getClientRect({ relativeTo: layer }));

  if (bounds.length === 0) {
    return { x: 0, y: 0, width: 960, height: 540 };
  }

  const left = Math.min(...bounds.map(({ x }) => x));
  const top = Math.min(...bounds.map(({ y }) => y));
  const right = Math.max(...bounds.map(({ x, width }) => x + width));
  const bottom = Math.max(...bounds.map(({ y, height }) => y + height));
  return {
    x: left - EXPORT_PADDING,
    y: top - EXPORT_PADDING,
    width: Math.max(1, right - left) + EXPORT_PADDING * 2,
    height: Math.max(1, bottom - top) + EXPORT_PADDING * 2,
  };
}

function downloadDataUrl(dataUrl, filename) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
}

export async function exportBoard(objects, objectNodes, format) {
  const nodes = objects
    .map((object) => ({ object, node: objectNodes[object.id] }))
    .filter(({ node }) => node);
  const bounds = getExportBounds(nodes.map(({ node }) => node));
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-20000px";
  host.style.top = "0";
  document.body.append(host);

  let stage;
  try {
    stage = new Konva.Stage({
      container: host,
      width: Math.ceil(bounds.width),
      height: Math.ceil(bounds.height),
    });
    const layer = new Konva.Layer({ x: -bounds.x, y: -bounds.y });
    stage.add(layer);
    layer.add(new Konva.Rect({
      x: bounds.x,
      y: bounds.y,
      width: Math.ceil(bounds.width),
      height: Math.ceil(bounds.height),
      fill: "#ffffff",
      listening: false,
    }));

    nodes.forEach(({ object, node }) => {
      const clone = node.clone({ listening: false });
      if (object.type === "connector") clone.stroke(object.stroke);
      layer.add(clone);
    });
    layer.draw();

    const pixelRatio = Math.min(
      2,
      MAX_EXPORT_SIDE / bounds.width,
      MAX_EXPORT_SIDE / bounds.height,
      Math.sqrt(MAX_EXPORT_PIXELS / (bounds.width * bounds.height)),
    );
    const image = stage.toDataURL({ pixelRatio, mimeType: "image/png" });
    const filename = `whiteboard.${format}`;

    if (format === "png") {
      downloadDataUrl(image, filename);
      return;
    }

    if (format !== "pdf") throw new Error("Unsupported export format.");
    const { jsPDF } = await import("jspdf");
    const pdfScale = Math.min(1, 14400 / Math.max(bounds.width, bounds.height));
    const width = bounds.width * pdfScale;
    const height = bounds.height * pdfScale;
    const pdf = new jsPDF({
      orientation: width > height ? "landscape" : "portrait",
      unit: "pt",
      format: [width, height],
    });
    pdf.addImage(image, "PNG", 0, 0, width, height);
    pdf.save(filename);
  } finally {
    stage?.destroy();
    host.remove();
  }
}

export function createBoardThumbnail(objects, objectNodes) {
  const nodes = objects
    .map((object) => ({ object, node: objectNodes[object.id] }))
    .filter(({ object, node }) => (
      node && !(object.type === "image" && object.source === "url")
    ));
  const bounds = getExportBounds(nodes.map(({ node }) => node));
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-20000px";
  host.style.top = "0";
  document.body.append(host);

  let stage;
  try {
    const pixelRatio = Math.min(1, 320 / bounds.width, 180 / bounds.height);
    stage = new Konva.Stage({
      container: host,
      width: Math.max(1, Math.ceil(bounds.width * pixelRatio)),
      height: Math.max(1, Math.ceil(bounds.height * pixelRatio)),
    });
    const layer = new Konva.Layer({
      x: -bounds.x * pixelRatio,
      y: -bounds.y * pixelRatio,
      scaleX: pixelRatio,
      scaleY: pixelRatio,
    });
    stage.add(layer);
    layer.add(new Konva.Rect({
      x: bounds.x,
      y: bounds.y,
      width: Math.ceil(bounds.width),
      height: Math.ceil(bounds.height),
      fill: "#ffffff",
      listening: false,
    }));
    nodes.forEach(({ object, node }) => {
      const clone = node.clone({ listening: false });
      if (object.type === "connector") clone.stroke(object.stroke);
      layer.add(clone);
    });
    layer.draw();

    return stage.toDataURL({
      mimeType: "image/jpeg",
      quality: 0.72,
    });
  } finally {
    stage?.destroy();
    host.remove();
  }
}
