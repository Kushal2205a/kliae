import { useEffect } from "react";

interface ShortcutMap {
  [key: string]: (event: KeyboardEvent) => void | boolean | Promise<void>;
}

function isEditingText(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function useKeyboardShortcuts(shortcuts: ShortcutMap): void {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Don't hijack native text editing (renaming a node, editing node
      // content, typing in a dialog field, etc.) — let Delete/Backspace and
      // Ctrl+C/Ctrl+V behave normally there.
      if (e.defaultPrevented || e.isComposing || isEditingText(e.target)) return;

      // Alt combinations belong to the OS/browser, not canvas shortcuts.
      if (e.altKey) return;

      const ctrl = e.ctrlKey || e.metaKey;
      const shift = e.shiftKey;
      const key = e.key.toLowerCase();

      let shortcutKey = "";
      if (ctrl && shift) shortcutKey = `ctrl+shift+${key}`;
      else if (ctrl) shortcutKey = `ctrl+${key}`;
      else shortcutKey = shift ? `shift+${key}` : key;

      // Also handle Delete/Backspace without modifiers
      if (!ctrl && !shift) {
        if (key === "delete" || key === "backspace") shortcutKey = "delete";
      }

      const shortcut = shortcuts[shortcutKey];
      if (shortcut && shortcut(e) !== false) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [shortcuts]);
}
