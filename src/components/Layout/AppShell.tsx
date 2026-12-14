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
      <div className="flex-1 flex overflow-hidden">
        {sidebar && (
          <aside className="w-72 border-r overflow-y-auto" style={{ background: "var(--app-surface)", borderColor: "var(--app-border)" }}>
            {sidebar}
          </aside>
        )}
        <main className="graph-workspace flex-1 min-w-0 relative overflow-hidden">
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

        </main>
      </div>
    </div>
  );
}
