import type { ReactNode } from "react";
import CanvasToolDock from "./CanvasToolDock";
import Header from "./Header";
import type { Breadcrumb, RelationshipDefinition } from "../../types";
import type { CanvasTool } from "../../stores/useUIStore";
import { useUIStore } from "../../stores/useUIStore";

interface AppShellProps {
  breadcrumbs: Breadcrumb[];
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onNavigateBreadcrumb: (index: number) => void;
  onOpenCommandPalette: () => void;
  onAddNode: () => void;
  onGoHome?: () => void;
  currentTool?: CanvasTool;
  onToolChange?: (tool: CanvasTool) => void;
  /** Opens the project-specific settings panel (e.g. custom relationship colors). */
  onOpenProjectSettings?: () => void;
  customRelationships?: RelationshipDefinition[];
  children: ReactNode;
  sidebar?: ReactNode;
}

export default function AppShell({
  breadcrumbs,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onNavigateBreadcrumb,
  onOpenCommandPalette,
  onAddNode,
  onGoHome,
  currentTool,
  onToolChange,
  onOpenProjectSettings,
  customRelationships,
  children,
  sidebar,
}: AppShellProps) {
  const themeMode = useUIStore((s) => s.themeMode);

  return (
    <div className="w-full h-full flex flex-col text-white" data-theme={themeMode} style={{ background: "var(--app-bg)", color: "var(--app-text)" }}>
      <Header
        breadcrumbs={breadcrumbs}
        onNavigateBreadcrumb={onNavigateBreadcrumb}
        onOpenCommandPalette={onOpenCommandPalette}
        onGoHome={onGoHome}
        onOpenProjectSettings={onOpenProjectSettings}
        customRelationships={customRelationships}
      />
      <main className="graph-workspace relative min-h-0 flex-1 overflow-hidden">
        {children}

        <CanvasToolDock
          canUndo={canUndo}
          canRedo={canRedo}
          currentTool={currentTool}
          onAddNode={onAddNode}
          onRedo={onRedo}
          onToolChange={onToolChange}
          onUndo={onUndo}
        />

        {sidebar && (
          <aside
            aria-label="Relationship inspector"
            className="absolute start-3 top-3 z-20 w-72 max-h-[calc(100%_-_1.5rem)] max-w-[calc(100%_-_1.5rem)] overflow-y-auto rounded-[var(--radius-card)] border border-[var(--app-border)] bg-[var(--app-surface)] shadow-[var(--shadow-2)]"
          >
            {sidebar}
          </aside>
        )}
      </main>
    </div>
  );
}
