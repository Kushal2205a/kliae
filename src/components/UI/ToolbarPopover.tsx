import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useEscapeKey } from "../../hooks/useEscapeKey";

interface ToolbarPopoverProps {
  label: string;
  trigger: ReactNode;
  active?: boolean;
  iconOnly?: boolean;
  align?: "start" | "end";
  triggerClassName?: string;
  panelClassName?: string;
  children: (close: () => void) => ReactNode;
}

export default function ToolbarPopover({
  label,
  trigger,
  active,
  iconOnly,
  align = "start",
  triggerClassName,
  panelClassName,
  children,
}: ToolbarPopoverProps) {
  const panelId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEscapeKey(close, open);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return (
    <div
      className="relative min-w-0 shrink-0"
      ref={containerRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        className={`canvas-toolbar-button ${iconOnly ? "canvas-toolbar-icon" : ""} ${triggerClassName ?? ""}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-active={active || undefined}
        title={label}
        onClick={(event) => {
          event.currentTarget.focus();
          setOpen(!open);
        }}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={panelId}
          className={`canvas-toolbar-popover ${align === "end" ? "right-0" : "left-0"} ${panelClassName ?? ""}`}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}
