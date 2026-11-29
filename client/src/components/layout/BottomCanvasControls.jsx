import {
  Grid3X3,
  Minus,
  Plus,
  Scan,
  Target,
} from "lucide-react";

export default function BottomCanvasControls({
  scale,
  gridVisible,
  onGridVisibleChange,
  onZoomIn,
  onZoomOut,
  onFit,
  onCenter,
}) {
  return (
    <div className="bottom-controls" aria-label="Canvas navigation">
      <button
        className={`bottom-control-button ${gridVisible ? "bottom-control-button--active" : ""}`}
        type="button"
        title="Toggle grid"
        aria-label="Toggle grid"
        aria-pressed={gridVisible}
        onClick={() => onGridVisibleChange(!gridVisible)}
      >
        <Grid3X3 size={17} />
      </button>
      <span className="bottom-controls__divider" aria-hidden="true" />
      <button className="bottom-control-button" type="button" title="Center canvas" aria-label="Center canvas" onClick={onCenter}>
        <Target size={17} />
      </button>
      <button className="bottom-control-button" type="button" title="Fit to screen" aria-label="Fit to screen" onClick={onFit}>
        <Scan size={17} />
      </button>
      <span className="bottom-controls__divider" aria-hidden="true" />
      <button className="bottom-control-button" type="button" title="Zoom out" aria-label="Zoom out" onClick={onZoomOut}>
        <Minus size={17} />
      </button>
      <output className="zoom-output" aria-live="polite">{Math.round(scale * 100)}%</output>
      <button className="bottom-control-button" type="button" title="Zoom in" aria-label="Zoom in" onClick={onZoomIn}>
        <Plus size={17} />
      </button>
    </div>
  );
}
