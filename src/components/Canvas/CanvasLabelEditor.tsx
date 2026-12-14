import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { X } from "lucide-react";
import { useStore } from "@xyflow/react";
import { useEscapeKey } from "../../hooks/useEscapeKey";

interface CanvasLabelEditorProps {
  canvasRef: RefObject<HTMLDivElement | null>;
  anchor: { x: number; y: number };
  initialText: string;
  onSave: (text: string) => Promise<void>;
  onClose: () => void;
}

const CANVAS_GUTTER = 8;
const LABEL_GAP = 8;

export default function CanvasLabelEditor({ canvasRef, anchor, initialText, onSave, onClose }: CanvasLabelEditorProps) {
  const editorRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [panX, panY, zoom] = useStore((state) => state.transform);
  const [dimensions, setDimensions] = useState<{ width: number; height: number; canvasWidth: number; canvasHeight: number }>();
  const titleId = useId();
  const hintId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  function cancel() {
    if (!saving) onClose();
  }

  useEscapeKey(cancel);

  useLayoutEffect(() => {
    const editor = editorRef.current;
    const canvas = canvasRef.current;
    if (!editor || !canvas) return;
    const measure = () => {
      setDimensions({
        width: editor.offsetWidth,
        height: editor.offsetHeight,
        canvasWidth: canvas.clientWidth,
        canvasHeight: canvas.clientHeight,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(editor);
    observer.observe(canvas);

    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
    return () => observer.disconnect();
  }, [canvasRef]);

  useEffect(() => {
    if (saving) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!editorRef.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [onClose, saving]);

  const anchorX = anchor.x * zoom + panX;
  const anchorY = anchor.y * zoom + panY;
  const { width = 0, height = 0, canvasWidth = 0, canvasHeight = 0 } = dimensions ?? {};
  const above = anchorY - LABEL_GAP - height;
  const top = Math.max(CANVAS_GUTTER, Math.min(
    above >= CANVAS_GUTTER ? above : anchorY + LABEL_GAP,
    canvasHeight - height - CANVAS_GUTTER,
  ));
  const left = Math.max(CANVAS_GUTTER, Math.min(anchorX - width / 2, canvasWidth - width - CANVAS_GUTTER));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = inputRef.current;
    if (saving || !input) return;
    setSaving(true);
    setError(false);
    try {
      await onSave(input.value);
      onClose();
    } catch (error) {
      console.error("Failed to save group text", error);
      setError(true);
      setSaving(false);
    }
  }

  return (
    <form
      ref={editorRef}
      role="dialog"
      aria-labelledby={titleId}
      className="absolute z-50 max-h-[calc(100%_-_1rem)] w-[min(20rem,calc(100%_-_1rem))] overflow-auto rounded-[var(--radius-card)] border border-[var(--app-border-strong)] bg-[var(--app-surface)] p-2.5 text-[var(--app-text)] shadow-[var(--shadow-2)]"
      style={{ left, top }}
      onSubmit={save}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 pl-1">
        <h2 id={titleId} className="text-xs font-semibold">Group label</h2>
        <button
          type="button"
          aria-label="Cancel editing group label"
          title="Cancel (Esc)"
          disabled={saving}
          onClick={cancel}
          className="grid size-6 place-items-center rounded-md text-[var(--app-muted)] hover:bg-[var(--app-hover)] hover:text-[var(--app-text)] disabled:opacity-50"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          type="text"
          aria-labelledby={titleId}
          aria-describedby={initialText ? hintId : undefined}
          defaultValue={initialText}
          placeholder="Enter a label"
          readOnly={saving}
          className="h-[2.125rem] min-w-0 flex-1 rounded-[var(--radius-control)] border border-[var(--app-border-strong)] bg-[var(--app-surface-2)] px-2.5 text-sm selection:bg-[var(--app-text)] selection:text-[var(--app-bg)] placeholder:text-[var(--app-muted)] focus:border-[var(--app-border-focus)] focus:outline-none"
        />
        <button type="submit" disabled={saving} title="Save (Enter)" className="inline-flex h-[2.125rem] shrink-0 items-center rounded-[var(--radius-control)] bg-[var(--app-text)] px-2.5 text-[0.8125rem] font-semibold text-[var(--app-bg)] hover:opacity-90 disabled:opacity-50">
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
      {initialText && <p id={hintId} className="mt-1.5 px-1 text-xs text-[var(--app-muted)]">Leave blank to remove the label.</p>}
      {error && <p role="alert" className="mt-1.5 px-1 text-xs text-[var(--app-danger-text)]">Couldn’t save the label. Try again.</p>}
    </form>
  );
}
