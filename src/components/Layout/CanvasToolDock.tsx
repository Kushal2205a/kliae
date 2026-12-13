import { useState } from "react";
import { Check, ChevronDown, Circle, MousePointer2, Plus, Redo2, Square, Squircle, Undo2 } from "lucide-react";
import type { CanvasTool } from "../../stores/useUIStore";
import ToolbarPopover from "../UI/ToolbarPopover";

interface CanvasToolDockProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAddNode: () => void;
  currentTool?: CanvasTool;
  onToolChange?: (tool: CanvasTool) => void;
}

const shapeTools = [
  { id: "rectangle", icon: Square, label: "Rectangle" },
  { id: "rounded-rectangle", icon: Squircle, label: "Rounded rectangle" },
  { id: "ellipse", icon: Circle, label: "Ellipse" },
] as const;

export default function CanvasToolDock({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAddNode,
  currentTool,
  onToolChange,
}: CanvasToolDockProps) {
  const [lastShape, setLastShape] = useState<(typeof shapeTools)[number]>(shapeTools[0]);

  const selectedShape = shapeTools.find((tool) => currentTool === tool.id);
  const ShapeIcon = (selectedShape ?? lastShape).icon;

  return (
    <div className="canvas-toolbar canvas-tool-dock" role="group" aria-label="Canvas actions">
      {currentTool !== undefined && onToolChange && (
        <div className="canvas-toolbar-group" role="group" aria-label="Canvas tools">
          <button
            type="button"
            className="canvas-toolbar-button canvas-dock-select"
            aria-label="Select"
            aria-pressed={currentTool === "select"}
            title="Select"
            onClick={() => onToolChange("select")}
          >
            <MousePointer2 aria-hidden="true" />
            <span className="canvas-dock-label">Select</span>
          </button>
          <ToolbarPopover
            label={selectedShape ? `Shapes, ${selectedShape.label} selected` : "Shapes"}
            active={Boolean(selectedShape)}
            trigger={
              <>
                <ShapeIcon aria-hidden="true" />
                <span className="canvas-dock-label">Shapes</span>
                <ChevronDown className="canvas-toolbar-chevron" aria-hidden="true" />
              </>
            }
            panelClassName="w-48"
          >
            {(close) => shapeTools.map((tool) => {
              const { id, icon: Icon, label } = tool;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={currentTool === id}
                  className="canvas-toolbar-option"
                  onClick={() => {
                    setLastShape(tool);
                    onToolChange(id);
                    close();
                  }}
                >
                  <Icon aria-hidden="true" />
                  {label}
                  {currentTool === id && <Check className="ml-auto" aria-hidden="true" />}
                </button>
              );
            })}
          </ToolbarPopover>
        </div>
      )}

      <button
        type="button"
        className="canvas-toolbar-button canvas-toolbar-primary"
        title="Add Node (Ctrl+N)"
        onClick={onAddNode}
      >
        <Plus aria-hidden="true" />
        Add Node
      </button>

      <div className="canvas-toolbar-group" role="group" aria-label="History">
        <button
          type="button"
          className="canvas-toolbar-button canvas-toolbar-icon"
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          onClick={onUndo}
        >
          <Undo2 aria-hidden="true" />
        </button>
        <button
          type="button"
          className="canvas-toolbar-button canvas-toolbar-icon"
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
          onClick={onRedo}
        >
          <Redo2 aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
