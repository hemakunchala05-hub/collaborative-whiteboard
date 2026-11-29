import { BringToFront, Copy, SendToBack, Trash2 } from "lucide-react";

export default function ImagePropertiesToolbar({
  onDuplicate,
  onDelete,
  onBringForward,
  onSendBackward,
}) {
  return (
    <div className="image-properties-toolbar" role="toolbar" aria-label="Image properties">
      <span className="image-properties-label">Image</span>
      <span className="property-divider" />
      <button className="property-icon-button" type="button" title="Duplicate" aria-label="Duplicate" onClick={onDuplicate}>
        <Copy size={17} />
      </button>
      <button className="property-icon-button" type="button" title="Bring forward" aria-label="Bring forward" onClick={onBringForward}>
        <BringToFront size={17} />
      </button>
      <button className="property-icon-button" type="button" title="Send backward" aria-label="Send backward" onClick={onSendBackward}>
        <SendToBack size={17} />
      </button>
      <button className="property-icon-button property-icon-button--danger" type="button" title="Delete image" aria-label="Delete image" onClick={onDelete}>
        <Trash2 size={17} />
      </button>
    </div>
  );
}
