import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, Check, ChevronDown, Ellipsis, Trash2, X } from "lucide-react";
import type { Edge, RelationshipTypeId } from "../../types";
import type { EdgeService } from "../../services/EdgeService";
import type { NodeService } from "../../services/NodeService";
import type { CommandHistoryService } from "../../services/CommandHistoryService";
import type { WorkspaceService } from "../../services/WorkspaceService";
import { UpdateEdgeCommand } from "../../commands/UpdateEdgeCommand";
import { DeleteEdgeCommand } from "../../commands/DeleteEdgeCommand";
import { getEffectiveBuiltinRelationships, getRelationshipColor, resolveRelationshipLabel } from "../../constants/relationships";
import RelationshipColorDisc from "../UI/RelationshipColorDisc";
import ToolbarPopover from "../UI/ToolbarPopover";
import { useEscapeKey } from "../../hooks/useEscapeKey";

interface RelationshipInspectorProps {
  edgeId: string;
  graphId: string;
  edgeService: EdgeService;
  nodeService: NodeService;
  commandHistoryService: CommandHistoryService;
  workspaceService: WorkspaceService;
  onClose: () => void;
  onGraphChanged?: () => void;
}

const fieldClass = "w-full rounded-[var(--radius-control)] border border-[var(--app-border)] bg-[var(--app-surface-2)] px-3 py-2 text-sm text-[var(--app-text)] placeholder:text-[var(--app-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--app-border-focus)]";

export default function RelationshipInspector({
  edgeId,
  graphId,
  edgeService,
  nodeService,
  commandHistoryService,
  workspaceService,
  onClose,
  onGraphChanged,
}: RelationshipInspectorProps) {
  const edge = edgeService.getEdge(edgeId);
  const source = edge && nodeService.getNode(edge.sourceId);
  const target = edge && nodeService.getNode(edge.targetId);
  const customRelationships = workspaceService.getCustomRelationships();
  const builtins = getEffectiveBuiltinRelationships().filter(({ id }) => id !== "custom");

  const descriptionId = useId();
  const customLabelId = useId();
  const [descriptionDraft, setDescriptionDraft] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState<string | null>(null);
  const [addingCustom, setAddingCustom] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const saveRevision = useRef(0);
  const customField = useRef<HTMLInputElement>(null);

  useEscapeKey(onClose);
  useEffect(() => {
    if (addingCustom) customField.current?.focus();
  }, [addingCustom]);
  useEffect(() => {
    if (saveStatus !== "saved") return;
    const timer = window.setTimeout(() => setSaveStatus("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [saveStatus]);

  if (!edge) return <p className="p-4 text-sm text-[var(--app-muted)]">Relationship not found</p>;

  const currentType = edge.relationship;
  const typeLabel = addingCustom ? "Custom…" : resolveRelationshipLabel(currentType);
  const typeColor = addingCustom ? undefined : getRelationshipColor(currentType, customRelationships);
  const description = descriptionDraft ?? edge.description ?? "";
  const customLabel = labelDraft ?? (addingCustom ? "" : currentType.customLabel ?? "");

  async function save(changes: Partial<Pick<Edge, "relationship" | "description">>): Promise<boolean> {
    const revision = ++saveRevision.current;
    setSaveStatus("saving");
    try {
      await commandHistoryService.execute(new UpdateEdgeCommand(edgeId, changes));
      onGraphChanged?.();
      if (revision === saveRevision.current) setSaveStatus("saved");
      return true;
    } catch (error) {
      console.error("Could not save relationship", error);
      if (revision === saveRevision.current) setSaveStatus("error");
      return false;
    }
  }

  async function chooseType(id: RelationshipTypeId, customLabel?: string) {
    const relationship = { id, customLabel };
    if (currentType.id !== id || currentType.customLabel !== customLabel) {
      if (!await save({ relationship })) return;
    }
    setAddingCustom(false);
    setLabelDraft(null);
  }

  function saveDescription(value: string) {
    if (value === (edgeService.getEdge(edgeId)?.description ?? "")) {
      setDescriptionDraft(null);
      return;
    }
    void save({ description: value || undefined }).then((saved) => {
      if (saved) setDescriptionDraft((draft) => draft === value ? null : draft);
    });
  }

  function saveCustomLabel(value: string) {
    const label = value.trim();
    if (label) void chooseType("custom", label);
    else if (!addingCustom) setLabelDraft(null);
  }

  async function deleteRelationship() {
    setDeleting(true);
    setDeleteError(false);
    try {
      await commandHistoryService.execute(new DeleteEdgeCommand(graphId, edgeId));
      onClose();
      onGraphChanged?.();
    } catch (error) {
      console.error("Could not delete relationship", error);
      setDeleteError(true);
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5 p-4 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[var(--app-border-focus)]">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--app-text)]">Relationship</h3>
        <div className="flex items-center gap-0.5">
          <ToolbarPopover
            label="Relationship actions"
            iconOnly
            align="end"
            triggerClassName="hover:bg-[var(--app-hover)]"
            panelClassName="w-48 border border-[var(--app-border)]"
            trigger={<Ellipsis aria-hidden="true" />}
          >
            {(close) => (
              <button
                type="button"
                className="canvas-toolbar-option hover:bg-[var(--app-danger-hover)] disabled:opacity-50"
                style={{ color: "var(--app-danger-text)" }}
                disabled={deleting}
                onClick={() => { close(); void deleteRelationship(); }}
              >
                <Trash2 aria-hidden="true" />
                Delete relationship
              </button>
            )}
          </ToolbarPopover>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close relationship inspector"
            title="Close relationship inspector"
            className="canvas-toolbar-button canvas-toolbar-icon hover:bg-[var(--app-hover)]"
          >
            <X aria-hidden="true" />
          </button>
        </div>
      </div>

      <section
        aria-label="Connection"
        className="relative grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-2.5 gap-y-2.5 rounded-[var(--radius-card)] border border-[var(--app-border)] bg-[var(--app-surface)] p-3"
      >
        {/* The rail spans the first two rows and ends at the center of the To marker. */}
        <span
          aria-hidden="true"
          className="pointer-events-none col-start-1 row-start-1 row-end-3 mt-[11px] -mb-[21px] w-px self-stretch justify-self-center bg-[var(--app-border-strong)]"
        />
        <span aria-hidden="true" className="relative col-start-1 row-start-1 mt-2 size-1.5 justify-self-center rounded-full bg-[var(--app-muted)]" />
        <div className="min-w-0">
          <p className="text-[11px] text-[var(--app-muted)]">From</p>
          <p className="mt-0.5 text-sm font-medium [overflow-wrap:anywhere]">{source?.label ?? "Unknown node"}</p>
        </div>

        <ArrowDown aria-hidden="true" className="relative col-start-1 row-start-2 size-4 self-center bg-[var(--app-surface)] text-[var(--app-muted)]" />
        <ToolbarPopover
          label={`Change relationship type, ${typeLabel}`}
          triggerClassName="w-full justify-start border border-[var(--app-border)] bg-[var(--app-surface-2)] hover:bg-[var(--app-hover)]"
          panelClassName="w-full max-h-60 overflow-y-auto border border-[var(--app-border)]"
          trigger={
            <>
              <RelationshipColorDisc color={typeColor} />
              <span className="min-w-0 flex-1 truncate text-left text-[var(--app-text)]">{typeLabel}</span>
              <ChevronDown aria-hidden="true" className="canvas-toolbar-chevron" />
            </>
          }
        >
          {(close) => (
            <>
              {builtins.map((rel) => (
                <button
                  key={rel.id}
                  type="button"
                  aria-pressed={!addingCustom && currentType.id === rel.id}
                  onClick={() => { close(); void chooseType(rel.id); }}
                  className="canvas-toolbar-option hover:bg-[var(--app-hover)] aria-pressed:bg-[var(--app-active)]"
                >
                  <RelationshipColorDisc color={rel.color} />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{rel.displayName}</span>
                </button>
              ))}
              {customRelationships.length > 0 && (
                <p className="mt-1 border-t border-[var(--app-border)] px-2 pt-2 text-[11px] text-[var(--app-muted)]">Custom</p>
              )}
              {customRelationships.map((rel) => (
                <button
                  key={rel.displayName}
                  type="button"
                  aria-pressed={!addingCustom && currentType.id === "custom" &&
                    currentType.customLabel?.toLowerCase() === rel.displayName.toLowerCase()}
                  onClick={() => { close(); void chooseType("custom", rel.displayName); }}
                  className="canvas-toolbar-option hover:bg-[var(--app-hover)] aria-pressed:bg-[var(--app-active)]"
                >
                  <RelationshipColorDisc color={rel.color} />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{rel.displayName}</span>
                </button>
              ))}
              <button
                type="button"
                className="canvas-toolbar-option hover:bg-[var(--app-hover)]"
                onClick={() => {
                  close();
                  setLabelDraft(null);
                  if (addingCustom) customField.current?.focus();
                  else setAddingCustom(true);
                }}
              >
                New custom type…
              </button>
            </>
          )}
        </ToolbarPopover>

        <span aria-hidden="true" className="relative col-start-1 row-start-3 mt-2 size-1.5 justify-self-center rounded-full bg-[var(--app-muted)]" />
        <div className="min-w-0">
          <p className="text-[11px] text-[var(--app-muted)]">To</p>
          <p className="mt-0.5 text-sm font-medium [overflow-wrap:anywhere]">{target?.label ?? "Unknown node"}</p>
        </div>
      </section>

      {(addingCustom || currentType.id === "custom") && (
        <div>
          <label htmlFor={customLabelId} className="mb-1.5 block text-xs font-medium">Custom label</label>
          <input
            id={customLabelId}
            ref={customField}
            value={customLabel}
            onChange={(event) => setLabelDraft(event.target.value)}
            onBlur={(event) => saveCustomLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            className={fieldClass}
            placeholder="e.g. trains"
          />
        </div>
      )}

      <div>
        <div className="mb-1.5 flex min-h-4 items-center justify-between gap-2">
          <label htmlFor={descriptionId} className="text-xs font-medium">Description</label>
          <span role="status" className="inline-flex items-center gap-1 text-[11px] text-[var(--app-muted)]">
            {saveStatus === "saving" && "Saving…"}
            {saveStatus === "saved" && <><Check size={12} aria-hidden="true" /> Saved</>}
          </span>
        </div>
        <textarea
          id={descriptionId}
          value={description}
          onChange={(event) => setDescriptionDraft(event.target.value)}
          onBlur={(event) => saveDescription(event.target.value)}
          className={`${fieldClass} block min-h-20 resize-y`}
          placeholder="Describe this relationship…"
          rows={3}
        />
        {(saveStatus === "error" || deleteError) && (
          <p role="alert" className="mt-2 text-xs text-[var(--app-danger-text)]">
            {deleteError ? "Couldn’t delete the relationship. Try again." : "Couldn’t save changes. Try again."}
          </p>
        )}
      </div>
    </div>
  );
}
