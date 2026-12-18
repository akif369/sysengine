import { useRef, useState } from "react";
import { Camera, ImagePlus, X, ArrowRight } from "lucide-react";

const maxSide = 1800;
function encode(canvas: HTMLCanvasElement) {
  for (const quality of [0.92, 0.8, 0.65, 0.45]) {
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.startsWith("data:image/jpeg;base64,") && url.length < 1500000)
      return url;
  }
  throw Error("Image too large");
}

async function readFile(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error("Invalid file");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return encode(canvas);
  } finally {
    bitmap.close();
  }
}

async function capture() {
  const { default: render } = await import("html2canvas-pro");
  const workspace = document.querySelector<HTMLElement>(".shell > section");
  if (
    !workspace ||
    workspace.querySelector(
      ".approval,.staff-tools form,details[open] input[type=password]",
    )
  )
    throw Error("Protected form");
  const canvas = await render(workspace, {
    logging: false,
    backgroundColor: "#f6f7f9",
    scale: Math.min(
      2,
      maxSide / Math.max(workspace.offsetWidth, workspace.offsetHeight),
    ),
    ignoreElements: (el) =>
      el.matches(
        "aside,.approval,[data-human],input[type=password],#approval-phrase,.staff-fields,.agent-dock,.cleo-hand,.cleo-focus,.cleo-tip",
      ),
  });
  return encode(canvas);
}

export function useAttachment() {
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const version = useRef(0);
  function clear() {
    version.current++;
    setLoading(false);
    setImage("");
    setError("");
  }
  async function prepare(file?: File) {
    const key = ++version.current;
    setLoading(true);
    setError("");
    setImage("");
    try {
      const data = file ? await readFile(file) : await capture();
      if (key === version.current) setImage(data);
    } catch {
      if (key === version.current)
        setError(
          file
            ? "Choose a readable PNG, JPEG or WebP up to 10 MB."
            : "Couldn’t capture the workspace. Close protected forms or attach a screenshot.",
        );
    } finally {
      if (key === version.current) setLoading(false);
    }
  }
  return { image, error, loading, clear, prepare };
}

export function ImageTools({
  attachment,
  disabled,
}: {
  attachment: ReturnType<typeof useAttachment>;
  disabled: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLDialogElement>(null);
  const { image, loading, error, prepare, clear } = attachment;
  if (loading) return <small role="status">Preparing image…</small>;
  if (image)
    return (
      <div className="image-preview">
        <button
          type="button"
          aria-label="Preview image"
          onClick={() => preview.current.showModal()}
        >
          <img src={image} alt="Attachment preview" />
        </button>
        <small>Check the image before sending it to NVIDIA Super VL.</small>
        <button
          type="button"
          aria-label="Remove image"
          disabled={disabled}
          onClick={clear}
        >
          <X />
        </button>
        <dialog ref={preview} aria-label="Image preview">
          <button
            type="button"
            aria-label="Close preview"
            onClick={() => preview.current.close()}
          >
            <X />
          </button>
          <img src={image} alt="Full attachment" />
        </dialog>
      </div>
    );
  return (
    <>
      <div className="image-tools">
        <button
          type="button"
          title="Capture this workspace"
          disabled={disabled}
          onClick={() => prepare()}
        >
          <Camera />
          Screenshot
        </button>
        <button
          type="button"
          title="Attach an image or paste into chat"
          disabled={disabled}
          onClick={() => picker.current.click()}
        >
          <ImagePlus />
          Attach image
        </button>
        <input
          ref={picker}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void prepare(file);
            e.target.value = "";
          }}
        />
      </div>
      {error && <small role="alert">{error}</small>}
    </>
  );
}

export function ImageRequest({
  request,
  run,
}: {
  request: string;
  run: (message: string) => void;
}) {
  const [text, setText] = useState(request);
  return (
    <div className="choice-box image-request">
      <label>
        Review suggested action
        <textarea
          aria-label="Suggested action"
          maxLength={800}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button
        className="primary"
        disabled={!text.trim()}
        onClick={() => run(text.trim())}
      >
        Run in workspace <ArrowRight />
      </button>
    </div>
  );
}
