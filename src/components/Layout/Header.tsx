import { useState } from "react";
import {
  Check, Command, Ellipsis, Eye, Filter, Keyboard, Moon, Pencil, Settings, Sun, X,
} from "lucide-react";
import Breadcrumbs from "../Navigation/Breadcrumbs";
import type { Breadcrumb, RelationshipDefinition } from "../../types";
import { useUIStore } from "../../stores/useUIStore";
import { useFilterStore } from "../../stores/useFilterStore";
import { getEffectiveBuiltinRelationships } from "../../constants/relationships";
import ShortcutsModal from "./ShortcutsModal";
import RelationshipColorDisc from "../UI/RelationshipColorDisc";
import ToolbarPopover from "../UI/ToolbarPopover";

interface HeaderProps {
  breadcrumbs: Breadcrumb[];
  onNavigateBreadcrumb: (index: number) => void;
  onOpenCommandPalette: () => void;
  onGoHome?: () => void;
  onOpenProjectSettings?: () => void;
  customRelationships?: RelationshipDefinition[];
}

export default function Header({
  breadcrumbs,
  onNavigateBreadcrumb,
  onOpenCommandPalette,
  onGoHome,
  onOpenProjectSettings,
  customRelationships = [],
}: HeaderProps) {
  const themeMode = useUIStore((s) => s.themeMode);
  const toggleThemeMode = useUIStore((s) => s.toggleThemeMode);
  const contentMode = useUIStore((s) => s.contentMode);
  const toggleContentMode = useUIStore((s) => s.toggleContentMode);
  const filterActive = useFilterStore((s) => s.active);
  const selectedFilterKeys = useFilterStore((s) => s.selectedKeys);
  const toggleActive = useFilterStore((s) => s.toggleActive);
  const toggleKey = useFilterStore((s) => s.toggleKey);
  const clearFilter = useFilterStore((s) => s.clear);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const editing = contentMode === "edit";
  const ModeIcon = editing ? Pencil : Eye;

  const filterOptions = [
    ...getEffectiveBuiltinRelationships()
      .filter((relationship) => relationship.id !== "custom")
      .map((relationship) => ({
        key: relationship.id,
        label: relationship.displayName,
        color: relationship.color,
      })),
    ...customRelationships.map((relationship) => ({
      key: `custom:${relationship.displayName}`,
      label: relationship.displayName,
      color: relationship.color ?? "#6b7280",
    })),
  ];
  const filterCount = filterActive ? selectedFilterKeys.size : 0;

  return (
    <>
      <header className="canvas-toolbar flex h-12 shrink-0 items-center gap-2 px-3 select-none relative z-10">
        {onGoHome && (
          <button
            type="button"
            className="canvas-toolbar-button canvas-toolbar-wordmark"
            aria-label="Kliae, back to workspaces"
            title="Back to workspaces"
            onClick={onGoHome}
          >
            <span aria-hidden="true"><span>Klia</span><strong>∈</strong></span>
          </button>
        )}

        <Breadcrumbs breadcrumbs={breadcrumbs} onNavigate={onNavigateBreadcrumb} />

        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Graph view">
          <button
            type="button"
            className="canvas-toolbar-button"
            aria-label={editing ? "Edit mode, switch to view mode" : "View mode, switch to edit mode"}
            data-active={editing || undefined}
            title={editing ? "Switch to view mode" : "Switch to edit mode"}
            onClick={toggleContentMode}
          >
            <ModeIcon aria-hidden="true" />
            {editing ? "Edit mode" : "View mode"}
          </button>

          <ToolbarPopover
            label={filterCount ? `Filters, ${filterCount} active` : "Filters"}
            active={filterActive}
            align="end"
            panelClassName="w-64"
            trigger={
              <>
                <Filter aria-hidden="true" />
                Filters
                {filterCount > 0 && <span className="canvas-toolbar-count">{filterCount}</span>}
              </>
            }
          >
            {(close) => (
              <>
                <div className="flex items-center justify-between gap-2 px-2 pb-1.5">
                  <span className="text-xs font-semibold">Filter by relationship</span>
                  {(filterActive || selectedFilterKeys.size > 0) && (
                    <button
                      type="button"
                      className="canvas-toolbar-button"
                      onClick={() => {
                        clearFilter();
                        close();
                      }}
                    >
                      <X aria-hidden="true" />
                      Clear
                    </button>
                  )}
                </div>
                <button type="button" className="canvas-toolbar-option" aria-pressed={filterActive} onClick={toggleActive}>
                  <Filter aria-hidden="true" />
                  Apply relationship filters
                  {filterActive && <Check className="ml-auto" aria-hidden="true" />}
                </button>
                <div className="mt-1 max-h-64 overflow-y-auto border-t pt-1 [border-color:var(--app-border)]">
                  {filterOptions.map(({ key, label, color }) => {
                    const checked = selectedFilterKeys.has(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={checked}
                        className="canvas-toolbar-option"
                        onClick={() => {
                          toggleKey(key);
                          if (!filterActive) toggleActive();
                        }}
                      >
                        <RelationshipColorDisc color={color} selected={checked} />
                        <span className="min-w-0 flex-1 break-words">{label}</span>
                        {checked && <Check aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </ToolbarPopover>

          <ToolbarPopover
            label="More actions"
            iconOnly
            align="end"
            panelClassName="w-64"
            trigger={<Ellipsis aria-hidden="true" />}
          >
            {(close) => (
              <>
                {onOpenProjectSettings && (
                  <button
                    type="button"
                    className="canvas-toolbar-option"
                    onClick={() => {
                      close();
                      onOpenProjectSettings();
                    }}
                  >
                    <Settings aria-hidden="true" />
                    Project settings
                  </button>
                )}
                <button type="button" className="canvas-toolbar-option" onClick={() => { close(); onOpenCommandPalette(); }}>
                  <Command aria-hidden="true" />
                  Command palette
                  <span className="ml-auto text-xs [color:var(--app-muted)]">Ctrl+Shift+P</span>
                </button>
                <button type="button" className="canvas-toolbar-option" onClick={() => { toggleThemeMode(); close(); }}>
                  {themeMode === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
                  {themeMode === "dark" ? "Switch to light theme" : "Switch to dark theme"}
                </button>
                <button type="button" className="canvas-toolbar-option" onClick={() => { close(); setShortcutsOpen(true); }}>
                  <Keyboard aria-hidden="true" />
                  Keyboard shortcuts
                </button>
              </>
            )}
          </ToolbarPopover>
        </div>
      </header>

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </>
  );
}
