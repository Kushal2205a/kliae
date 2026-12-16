import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

interface ShortcutItem {
  keys: string[];
  label: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "General",
    items: [
      { keys: ["Ctrl", "N"], label: "Add node" },
      { keys: ["Ctrl", "Shift", "P"], label: "Open command palette" },
      { keys: ["Ctrl", "Z"], label: "Undo" },
      { keys: ["Ctrl", "Shift", "Z"], label: "Redo" },
      { keys: ["Delete"], label: "Delete selection" },
      { keys: ["Escape"], label: "Close dialog / deselect" },
    ],
  },
  {
    title: "Editing",
    items: [
      { keys: ["E"], label: "Edit selected or hovered node content (also Ctrl+E)" },
      { keys: ["R"], label: "Rename selected or hovered node (also F2)" },
      { keys: ["Ctrl", "C"], label: "Copy" },
      { keys: ["Ctrl", "V"], label: "Paste" },
    ],
  },
  {
    title: "Canvas navigation",
    items: [
      { keys: ["↑ / ↓ / ← / →"], label: "Select the next node in that direction" },
      { keys: ["Enter"], label: "Open selected node’s subgraph" },
      { keys: ["Shift", "Enter"], label: "Return to parent graph" },
      { keys: ["+"], label: "Zoom in (also =)" },
      { keys: ["−"], label: "Zoom out" },
    ],
  },
];

function KeyCap({ children }: { children: string }) {
  return (
    <kbd
      className="px-1.5 py-0.5 rounded-md border text-[11px] font-mono leading-none"
      style={{ background: "var(--app-surface-2)", borderColor: "var(--app-border)", color: "var(--app-text)" }}
    >
      {children}
    </kbd>
  );
}

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export default function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="fixed inset-0 m-auto w-[420px] max-h-[80vh] overflow-y-auto border shadow-2xl backdrop:bg-black/60"
      style={{ background: "var(--app-surface)", borderColor: "var(--app-border)", borderRadius: "var(--radius-card)", color: "var(--app-text)" }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="flex items-center justify-between px-4 py-3 border-b sticky top-0"
        style={{ borderColor: "var(--app-border)", background: "var(--app-surface)" }}
      >
        <span id={titleId} className="text-sm font-semibold" style={{ color: "var(--app-text)" }}>
          Keyboard shortcuts
        </span>
        <button
          type="button"
          aria-label="Close keyboard shortcuts"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-[var(--app-hover)] transition-colors"
          style={{ color: "var(--app-muted)" }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 py-3 space-y-4">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.title}>
            <div className="text-xs font-semibold mb-2" style={{ color: "var(--app-muted)" }}>
              {group.title}
            </div>
            <div className="space-y-1.5">
              {group.items.map((item) => (
                <div key={item.label} className="flex items-center justify-between text-xs">
                  <span style={{ color: "var(--app-text)" }}>{item.label}</span>
                  <div className="flex items-center gap-1">
                    {item.keys.map((k, i) => (
                      <span key={i} className="flex items-center gap-1">
                        <KeyCap>{k}</KeyCap>
                        {i < item.keys.length - 1 && (
                          <span style={{ color: "var(--app-muted)" }}>+</span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </dialog>
  );
}
