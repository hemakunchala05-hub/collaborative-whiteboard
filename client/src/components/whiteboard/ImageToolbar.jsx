import { useRef, useState } from "react";
import { ImagePlus, Link2 } from "lucide-react";

export default function ImageToolbar({ onUpload, onAddUrl, error, onClearError }) {
  const fileInputRef = useRef(null);
  const [url, setUrl] = useState("");

  const submitUrl = (event) => {
    event.preventDefault();
    onAddUrl(url);
    setUrl("");
  };

  return (
    <div className="image-toolbar" aria-label="Add image">
      <button
        className="image-action-button"
        type="button"
        onClick={() => fileInputRef.current?.click()}
      >
        <ImagePlus size={16} />
        Choose image
      </button>
      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        aria-label="Choose image file"
        onChange={(event) => {
          onUpload(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <form className="image-url-form" onSubmit={submitUrl}>
        <Link2 size={16} aria-hidden="true" />
        <input
          type="url"
          value={url}
          placeholder="Paste an HTTPS image URL"
          aria-label="Image URL"
          onChange={(event) => {
            setUrl(event.target.value);
            if (error) onClearError();
          }}
        />
        <button className="image-action-button" type="submit" disabled={!url.trim()}>
          Add URL
        </button>
      </form>
      <span className="image-toolbar-hint">
        PNG, JPEG, WebP or GIF · 10 MiB local limit · max 8,000 px / 40 MP. HTTPS URLs only; CORS may limit export.
      </span>
      {error && <span className="image-toolbar-error" role="alert">{error}</span>}
    </div>
  );
}
