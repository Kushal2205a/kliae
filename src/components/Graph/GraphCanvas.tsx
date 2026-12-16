import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Connection,
  type Node as FlowNode,
  type OnNodeDrag,
  ReactFlowProvider,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import ConceptNode from "./ConceptNode";
import AnchorNode from "./AnchorNode";
import CustomEdge from "./CustomEdge";
import { getEffectiveBuiltinRelationships, getFilterKey, getRelationshipMarkerKey } from "../../constants/relationships";
import { getDefaultRelationshipColorOverrides } from "../../services/appSettings";
import { useUIStore } from "../../stores/useUIStore";
import { useFilterStore } from "../../stores/useFilterStore";
import { GraphCallbacksProvider } from "./GraphCallbacks";
import { CanvasRenderer } from "../Canvas/CanvasRenderer";
import { CanvasOverlay } from "../Canvas/CanvasOverlay";
import CanvasLabelEditor from "../Canvas/CanvasLabelEditor";
import { MoveNodeCommand } from "../../commands/MoveNodeCommand";
import { CreateCanvasObjectCommand, UpdateCanvasObjectCommand, DeleteCanvasObjectCommand } from "../../commands/CanvasCommands";
import { DeleteEdgeCommand } from "../../commands/DeleteEdgeCommand";
import { DeleteNodesCommand } from "../../commands/DeleteNodesCommand";
import { PasteWithEdgesCommand, type PasteEdgeInput } from "../../commands/PasteWithEdgesCommand";
import { PasteNodesCommand, type PasteNodeInput } from "../../commands/PasteNodesCommand";
import type { ConverterService } from "../../services/ConverterService";
import type { CommandHistoryService } from "../../services/CommandHistoryService";
import type { WorkspaceService } from "../../services/WorkspaceService";
import type { Graph, CanvasObject, DragOverride, NodeContentDocument } from "../../types";
import { DEFAULT_CANVAS_STYLE, ANCHOR_NODE_TYPE } from "../../types";
import { readClipboardImages } from "../../utils/clipboardImage";
import { findNodePosition, type NodeRect } from "../../utils/nodePlacement";

const nodeTypes = { concept: ConceptNode, anchor: AnchorNode };
const edgeTypes = { "custom-edge": CustomEdge };
const EDGE_MARKER_REF_X = 0.5;

function hitTestCanvasObject(pos: { x: number; y: number }, obj: CanvasObject): boolean {
  if (obj.type === "ellipse") {
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    const rx = Math.max(1, obj.width / 2);
    const ry = Math.max(1, obj.height / 2);
    return ((pos.x - cx) ** 2) / (rx ** 2) + ((pos.y - cy) ** 2) / (ry ** 2) <= 1;
  }
  return pos.x >= obj.x && pos.x <= obj.x + obj.width && pos.y >= obj.y && pos.y <= obj.y + obj.height;
}

/** Single source of truth for a flow node's rendered width/height. */
function getNodeDims(node: any): { width: number; height: number } {
  const width = node.measured?.width ?? node.width ?? (typeof node.data?.width === "number" ? node.data.width : 160);
  const height = node.measured?.height ?? node.height ?? (typeof node.data?.height === "number" ? node.data.height : 56);
  return { width, height };
}

// Default dims assumed for a brand-new node before it has rendered/measured
// itself. Matches BaseNode's fallback width/height.
const NEW_NODE_WIDTH = 160;
const NEW_NODE_HEIGHT = 56;

const NEW_IMAGE_NODE_WIDTH = 280;
const NEW_IMAGE_NODE_HEIGHT = 220;

function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(0, idx) : filename;
}

function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      result ? resolve(result) : reject(new Error("Failed to read file"));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}


/**
 * Structural fingerprint — catches node/edge additions, removals, label edits,
 * and relationship changes (including custom labels). Position-only changes
 * are NOT included because MoveNodeCommand mutates NodeView in-place, so the
 * graph already has correct positions when the useEffect fires.
 *
 * Content changes (Add Content, rich text edits, image add/remove) are caught
 * via each node's `updatedAt`, which NodeService.update() bumps on every
 * mutation. Without this, content edits persist to disk but the canvas never
 * rebuilds its flow nodes, so nothing shows up until the workspace reloads.
 *
 * Relationship COLORS are also part of the fingerprint: toReactFlow() bakes
 * them into edge strokes, label chips and marker fills, and a recolor (via
 * Project Settings or app-wide default overrides) changes neither the graph's
 * structure nor anything else tracked here. Without them the early-return
 * below would keep stale colors on screen until some structural edit happened.
 */
function computeGraphFingerprint(graph: Graph, converter: ConverterService): string {
  const nodeService = converter["nodeService"];
  const edgeService = converter["edgeService"];
  const workspaceService = converter["workspaceService"];
  const parts: string[] = [graph.id, String(graph.nodeIds.length), String(graph.edgeIds.length)];
  for (const nodeId of graph.nodeIds) {
    const node = nodeService.getNode(nodeId);
    parts.push(`${nodeId}:${node?.label ?? ""}:${node?.updatedAt ?? ""}`);
  }
  for (const edgeId of graph.edgeIds) {
    const edge = edgeService.getEdge(edgeId);
    // customLabel distinguishes two edges that both have relationship.id
    // === "custom" — it drives the resolved color, display label and marker.
    if (edge) {
      parts.push(
        `${edgeId}:${edge.sourceId}->${edge.targetId}:${edge.relationship.id}:${edge.relationship.customLabel ?? ""}`,
      );
    }
  }
  const overrides = getDefaultRelationshipColorOverrides();
  parts.push(Object.entries(overrides).map(([id, c]) => `${id}=${c}`).join(","));
  const customRels = workspaceService?.getCustomRelationships() ?? [];
  parts.push(customRels.map((r) => `${r.displayName}=${r.color ?? ""}`).join(","));
  return parts.join("|");
}

const defaultEdgeOptions = { type: "custom-edge", animated: false } as const;

function collectExistingRects(existingNodes: FlowNode[]): NodeRect[] {
  return existingNodes
    .map((node) => ({ ...node.position, ...getNodeDims(node) }));
}

function getFlowNodeCenter(node: any, positionOverride?: { x: number; y: number }): { x: number; y: number } | null {
  const position = positionOverride ?? node.positionAbsolute ?? node.position;
  if (!position) return null;

  const { width, height } = getNodeDims(node);
  return {
    x: position.x + width / 2,
    y: position.y + height / 2,
  };
}

function getCoveredNodeIds(obj: CanvasObject, flowNodes: any[]): string[] {
  return flowNodes
    .filter((node) => {
      const center = getFlowNodeCenter(node);
      return center ? hitTestCanvasObject(center, obj) : false;
    })
    .map((node) => node.id);
}

/** Returns IDs of other canvas objects whose centre falls inside `obj`. */
function getCoveredCanvasObjects(obj: CanvasObject, canvasObjects: CanvasObject[]): string[] {
  return canvasObjects
    .filter((other) => {
      if (other.id === obj.id) return false;
      const cx = other.x + other.width / 2;
      const cy = other.y + other.height / 2;
      return hitTestCanvasObject({ x: cx, y: cy }, obj);
    })
    .map((other) => other.id);
}

export interface GraphCanvasHandle {
  editNodeContent: () => void;
  renameNode: () => void;
  selectNodeInDirection: (x: number, y: number) => boolean;
  openSelectedNodeGraph: () => boolean;
  zoomCanvas: (direction: "in" | "out") => boolean;
  /** Finds a visible spawn point near the center of the current viewport. */
  getSpawnPosition: () => { x: number; y: number };
  /** Copies the currently-selected nodes into the in-memory clipboard. No-op if nothing is selected. */
  copySelectedNodes: () => void;
  /** Pastes the clipboard as new nodes near the last known cursor position. No-op if the clipboard is empty. */
  pasteClipboard: () => void;
  /** Deletes all currently-selected nodes (and their edges) as one undoable step. No-op if nothing is selected. */
  deleteSelectedNodes: () => void;
  /** Deletes all currently-selected edges as one undoable step. No-op if nothing is selected. */
  deleteSelectedEdges: () => void;
}

interface GraphCanvasInnerProps {
  graph: Graph;
  focusPosition?: { x: number; y: number };
  returnNodeId?: string;
  converterService: ConverterService;
  commandHistoryService: CommandHistoryService;
  workspaceService: WorkspaceService;
  onRenameNode: (nodeId: string, newLabel: string) => void;
  onUpdateNodeContent: (nodeId: string, content: NodeContentDocument) => void;
  onResizeNode: (nodeId: string, width: number, height: number) => void;
  onOpenNodeGraph: (nodeId: string) => void;
  onNestNode: (graphId: string, nodeId: string, parentNodeId: string) => Promise<void>;
  onDeleteNode: (nodeId: string) => void;
  onGraphChanged: () => void;
}

const GraphCanvasInner = forwardRef<GraphCanvasHandle, GraphCanvasInnerProps>(function GraphCanvasInner({
  graph,
  focusPosition,
  returnNodeId,
  converterService,
  commandHistoryService,
  workspaceService,
  onRenameNode,
  onUpdateNodeContent,
  onResizeNode,
  onOpenNodeGraph,
  onNestNode,
  onDeleteNode,
  onGraphChanged,
}, ref) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const openCreateEdgeDialog = useUIStore((s) => s.openCreateEdgeDialog);
  const openRelationshipInspector = useUIStore((s) => s.openRelationshipInspector);
  const currentTool = useUIStore((s) => s.currentTool);
  const isDark = useUIStore((s) => s.themeMode === "dark");
  const selectedCanvasObjectId = useUIStore((s) => s.selectedCanvasObjectId);
  const setSelectedCanvasObjectId = useUIStore((s) => s.setSelectedCanvasObjectId);
  const drawingState = useUIStore((s) => s.drawingState);
  const setCurrentTool = useUIStore((s) => s.setCurrentTool);
  const setDrawingState = useUIStore((s) => s.setDrawingState);
  const selectedNodeIds = useUIStore((s) => s.selectedNodeIds);
  const pendingEditNodeId = useUIStore((s) => s.pendingEditNodeId);
  const setSelectedNodeIds = useUIStore((s) => s.setSelectedNodeIds);
  const filterActive = useFilterStore((s) => s.active);
  const selectedFilterKeys = useFilterStore((s) => s.selectedKeys);
  const { screenToFlowPosition, flowToScreenPosition, getNodes, getZoom, setCenter, zoomIn, zoomOut } = useReactFlow();

  const { nodes: initialNodes, edges: initialEdges } = useMemo(
    () => converterService.toReactFlow(graph),
    [graph, converterService],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // --- Selection clipboard + last-known cursor position (flow coords) ---
  // Clipboard lives in a ref (not the UI store): it's write-heavy on every
  // Ctrl+C and doesn't need to drive any re-render on its own.
  const clipboardRef = useRef<{
    nodes: { data: Record<string, unknown>; position: { x: number; y: number }; width?: number; height?: number }[];
    edges: { sourceIndex: number; targetIndex: number; relationshipId: string; customLabel?: string; sourceHandle?: string; targetHandle?: string }[];
  }>({ nodes: [], edges: [] });
  const lastCursorFlowPosRef = useRef<{ x: number; y: number } | null>(null);
  const hoveredNodeIdRef = useRef<string | null>(null);
  const dropTargetRef = useRef<{ graphId: string; nodeId: string; parentNodeId: string } | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [nestingNode, setNestingNode] = useState(false);
  const nestingNodeRef = useRef(false);
  const [nestError, setNestError] = useState<string | null>(null);
  const [copyNotice, setCopyNotice] = useState<{ nodeCount: number; edgeCount: number } | null>(null);
  const copyNoticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onPaneMouseMove = useCallback(
    (event: React.MouseEvent) => {
      lastCursorFlowPosRef.current = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    },
    [screenToFlowPosition],
  );

  const getSpawnPosition = useCallback(() => {
    const bounds = wrapperRef.current?.querySelector(".react-flow")?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };

    const topLeft = screenToFlowPosition({ x: bounds.left, y: bounds.top });
    const bottomRight = screenToFlowPosition({ x: bounds.right, y: bounds.bottom });
    return findNodePosition(
      { ...topLeft, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y },
      collectExistingRects(getNodes()),
      { width: NEW_NODE_WIDTH, height: NEW_NODE_HEIGHT },
    );
  }, [getNodes, screenToFlowPosition]);

  const copySelectedNodes = useCallback(() => {
    const selected = getNodes().filter((n: any) => n.selected && n.type !== ANCHOR_NODE_TYPE);
    if (selected.length === 0) return;

    const indexById = new Map(selected.map((n: any, i: number) => [n.id, i]));

    const copiedEdges = (edges as any[])
      .filter((e) => indexById.has(e.source) && indexById.has(e.target) && e.data?.relationshipType && !e.data.projected)
      .map((e) => ({
        sourceIndex: indexById.get(e.source)!,
        targetIndex: indexById.get(e.target)!,
        relationshipId: e.data.relationshipType as string,
        customLabel: e.data.customLabel as string | undefined,
        sourceHandle: e.sourceHandle as string | undefined,
        targetHandle: e.targetHandle as string | undefined,
      }));

    clipboardRef.current = {
      nodes: selected.map((n: any) => {
        // Deliberately do NOT use getNodeDims()/`measured` here. `measured`
        // is whatever the node's box happens to be rendered at right now,
        // which can include transient, selection-only chrome (e.g. the
        // expand chevron shown on a selected node). Baking that into the
        // pasted node's forced width/height permanently inflates its box
        // even after the chrome is gone. Only carry over a size the user
        // actually set explicitly (persisted on data.width/height) — an
        // un-resized node should paste at its own natural auto-size, same
        // as a brand-new node would.
        const width = typeof n.data?.width === "number" ? n.data.width : undefined;
        const height = typeof n.data?.height === "number" ? n.data.height : undefined;
        return { data: { ...n.data }, position: { ...n.position }, width, height };
      }),
      edges: copiedEdges,
    };

    if (copyNoticeTimeoutRef.current) clearTimeout(copyNoticeTimeoutRef.current);
    setCopyNotice({ nodeCount: selected.length, edgeCount: copiedEdges.length });
    copyNoticeTimeoutRef.current = setTimeout(() => setCopyNotice(null), 1600);
  }, [getNodes, edges]);

  const pasteClipboard = useCallback(() => {
    const clipboard = clipboardRef.current;
    if (clipboard.nodes.length === 0) return;

    // Anchor the paste near the last known cursor position, falling back to
    // a free spot in the viewport if the cursor was never tracked yet.
    const anchor = lastCursorFlowPosRef.current ?? getSpawnPosition();

    // Preserve relative layout between copied nodes: shift everyone by the
    // same delta so the group's top-left corner lands at `anchor`.
    const minX = Math.min(...clipboard.nodes.map((c) => c.position.x));
    const minY = Math.min(...clipboard.nodes.map((c) => c.position.y));

    const nodeInputs: PasteNodeInput[] = clipboard.nodes.map((c) => ({
      type: (c.data.type as string) ?? "concept",
      label: (c.data.label as string) ?? "Copy",
      tags: Array.isArray(c.data.tags) ? [...(c.data.tags as string[])] : [],
      content: c.data.content as any,
      position: { x: anchor.x + (c.position.x - minX), y: anchor.y + (c.position.y - minY) },
      width: c.width,
      height: c.height,
      color: c.data.color as string | undefined,
    }));

    const edgeInputs: PasteEdgeInput[] = clipboard.edges.map((e) => ({
      sourceIndex: e.sourceIndex,
      targetIndex: e.targetIndex,
      relationshipId: e.relationshipId as any,
      customLabel: e.customLabel,
      sourceHandle: e.sourceHandle,
      targetHandle: e.targetHandle,
    }));

    void (async () => {
      await commandHistoryService.execute(new PasteWithEdgesCommand(graph.id, nodeInputs, edgeInputs));
      onGraphChanged();
    })();
  }, [commandHistoryService, graph.id, getSpawnPosition, onGraphChanged]);

  const deleteSelectedNodes = useCallback(() => {
    const ids = getNodes()
      .filter((n: any) => n.selected && n.type !== ANCHOR_NODE_TYPE)
      .map((n: any) => (n.data?.nodeId as string | undefined) ?? n.id);
    if (ids.length === 0) return;
    void (async () => {
      await commandHistoryService.execute(new DeleteNodesCommand(graph.id, ids));
      onGraphChanged();
    })();
  }, [commandHistoryService, graph.id, getNodes, onGraphChanged]);

  const deleteSelectedEdges = useCallback(() => {
    const edgeIds = edges
      .filter((e: any) => e.selected && e.data?.edgeId)
      .map((e: any) => e.data.edgeId as string);
    if (edgeIds.length === 0) return;
    void (async () => {
      for (const edgeId of edgeIds) {
        await commandHistoryService.execute(new DeleteEdgeCommand(graph.id, edgeId));
      }
      onGraphChanged();
    })();
  }, [commandHistoryService, graph.id, edges, onGraphChanged]);

  const createImageNodeFromFile = useCallback(
    async (file: File, position: { x: number; y: number }) => {
      if (!file.type.startsWith("image/")) return;

      const src = await readFileAsDataURL(file);
      const label = stripExtension(file.name) || "Image";

      const nodeInput: PasteNodeInput = {
        type: "concept",
        label,
        tags: [],
        content: {
          schemaVersion: 1,
          blocks: [{ id: crypto.randomUUID(), type: "image", src, alt: file.name }],
        },
        position: {
          x: position.x - NEW_IMAGE_NODE_WIDTH / 2,
          y: position.y - NEW_IMAGE_NODE_HEIGHT / 2,
        },
        width: NEW_IMAGE_NODE_WIDTH,
        height: NEW_IMAGE_NODE_HEIGHT,
      };

      await commandHistoryService.execute(new PasteNodesCommand(graph.id, [nodeInput]));
      onGraphChanged();
    },
    [commandHistoryService, graph.id, onGraphChanged],
  );

  // Dropping image files from the OS directly onto the canvas
  const onDragOver = useCallback((event: React.DragEvent) => {
    if (event.dataTransfer.types.includes("Files")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      const files = Array.from(event.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
      if (files.length === 0) return;
      event.preventDefault();

      const dropPosition = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      files.forEach((file, i) => {
        void createImageNodeFromFile(file, { x: dropPosition.x + i * 24, y: dropPosition.y + i * 24 });
      });
    },
    [screenToFlowPosition, createImageNodeFromFile],
  );

  // Pasting an image from the clipboard (e.g. a copied screenshot) onto the canvas
  useEffect(() => {
    const handlePaste = async (event: ClipboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      // Don't hijack paste while typing in a text field or the rich text editor
      if (active?.isContentEditable || active?.tagName === "INPUT" || active?.tagName === "TEXTAREA") {
        return;
      }

      const items = Array.from(event.clipboardData?.items ?? []);
      let imageFiles = items
        .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
        .map((item) => item.getAsFile())
        .filter((f): f is File => f !== null);

      if (imageFiles.length === 0) {
        event.preventDefault();
        imageFiles = await readClipboardImages();
        if (imageFiles.length === 0) {
          // No image on the OS clipboard (e.g. the user copied our own nodes
          // with Ctrl+C), so fall back to the canvas's internal node clipboard.
          pasteClipboard();
          return;
        }
      }
      event.preventDefault();

      const anchor = lastCursorFlowPosRef.current ?? { x: 0, y: 0 };
      imageFiles.forEach((file, i) => {
        void createImageNodeFromFile(file, { x: anchor.x + i * 24, y: anchor.y + i * 24 });
      });
    };

    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [createImageNodeFromFile, pasteClipboard]);

  useEffect(() => {
    return () => {
      if (copyNoticeTimeoutRef.current) clearTimeout(copyNoticeTimeoutRef.current);
    };
  }, []);

  const getShortcutNode = useCallback(() => {
    const concepts = getNodes().filter((node) => node.type !== ANCHOR_NODE_TYPE);
    const selected = concepts.filter((node) => node.selected);
    return selected.length === 1
      ? selected[0]
      : concepts.find((node) => node.id === hoveredNodeIdRef.current);
  }, [getNodes]);

  const selectNodeInDirection = useCallback((directionX: number, directionY: number): boolean => {
    if (currentTool !== "select") return false;
    const bounds = wrapperRef.current?.getBoundingClientRect();
    if (!bounds) return false;

    const concepts = getNodes().filter((node) =>
      node.type !== ANCHOR_NODE_TYPE && node.style?.pointerEvents !== "none",
    );
    const selected = concepts.find((node) => node.selected);
    const viewportCenter = screenToFlowPosition({
      x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2,
    });
    const origin = (selected && getFlowNodeCenter(selected)) || viewportCenter;

    let best: { id: string; center: { x: number; y: number }; score: number } | undefined;
    for (const node of concepts) {
      if (node.id === selected?.id) continue;
      const center = getFlowNodeCenter(node);
      if (!center) continue;
      const dx = center.x - origin.x;
      const dy = center.y - origin.y;
      const forward = dx * directionX + dy * directionY;
      if (selected && forward <= 0) continue;

      // Penalize sideways distance so the selection follows the requested direction.
      const squaredDistance = dx * dx + dy * dy;
      const score = selected ? squaredDistance / forward : squaredDistance;
      if (!best || score < best.score) best = { id: node.id, center, score };
    }
    if (!best) return concepts.length > 0;

    const { id, center } = best;
    setNodes((current) => current.map((node) =>
      !!node.selected === (node.id === id) ? node : { ...node, selected: node.id === id },
    ));
    setEdges((current) => current.map((edge) => edge.selected ? { ...edge, selected: false } : edge));
    const ui = useUIStore.getState();
    ui.setSelectedCanvasObjectId(null);
    if (ui.relationshipInspectorOpen) ui.closeRelationshipInspector();

    const screen = flowToScreenPosition(center);
    const margin = 32;
    if (screen.x < bounds.left + margin || screen.x > bounds.right - margin ||
      screen.y < bounds.top + margin || screen.y > bounds.bottom - margin) {
      void setCenter(center.x, center.y, { zoom: getZoom(), duration: 140 });
    }
    return true;
  }, [currentTool, getNodes, screenToFlowPosition, setNodes, setEdges, flowToScreenPosition, setCenter, getZoom]);

  const openSelectedNodeGraph = useCallback(() => {
    if (currentTool !== "select") return false;
    const selected = getNodes().filter((node) =>
      node.selected && node.type !== ANCHOR_NODE_TYPE && node.style?.pointerEvents !== "none",
    );
    if (selected.length !== 1) return false;
    onOpenNodeGraph(selected[0].id);
    return true;
  }, [currentTool, getNodes, onOpenNodeGraph]);

  useImperativeHandle(ref, () => ({
    editNodeContent: () => {
      const node = getShortcutNode();
      if (node) useUIStore.getState().editNodeContent(node.id);
    },
    renameNode: () => {
      const node = getShortcutNode();
      if (node) useUIStore.getState().setPendingEditNodeId(node.id);
    },
    selectNodeInDirection,
    openSelectedNodeGraph,
    zoomCanvas: (direction) => {
      void (direction === "in" ? zoomIn() : zoomOut());
      return true;
    },
    getSpawnPosition,
    copySelectedNodes,
    pasteClipboard,
    deleteSelectedNodes,
    deleteSelectedEdges,
  }), [getShortcutNode, selectNodeInDirection, openSelectedNodeGraph, zoomIn, zoomOut, getSpawnPosition, copySelectedNodes, pasteClipboard, deleteSelectedNodes, deleteSelectedEdges]);


  // --- Zip state: stores each bundle's current zip-point ratio (0–1) ---
  // Keyed by `${sourceNodeId}:${relationshipType}`.
  // Defaults to FORK_RATIO (0.30) when absent.
  const [zipTMap, setZipTMap] = useState<Map<string, number>>(new Map());

  // Stable callback passed into every bundle-leader edge so CustomEdge can
  // update the zip position without knowing about GraphCanvas internals.
  const onZipDrag = useCallback((bundleKey: string, newZipT: number) => {
    setZipTMap((prev) => {
      const next = new Map(prev);
      next.set(bundleKey, newZipT);
      return next;
    });
  }, []);

  // Structural fingerprint — skips the expensive toReactFlow() conversion
  // when only positions changed (e.g. node drag). Positions are already
  // correct in React Flow's internal state via onNodesChange.
  const fingerprintRef = useRef<string>("");
  const renderedGraphIdRef = useRef(graph.id);
  useEffect(() => {
    const fp = computeGraphFingerprint(graph, converterService);
    if (fp === fingerprintRef.current) return;
    fingerprintRef.current = fp;
    const { nodes: newNodes, edges: newEdges } = converterService.toReactFlow(graph);
    const sameGraph = renderedGraphIdRef.current === graph.id;
    renderedGraphIdRef.current = graph.id;
    if (!sameGraph) {
      hoveredNodeIdRef.current = null;
      dropTargetRef.current = null;
      setDropTargetId(null);
      setNestError(null);
      const ui = useUIStore.getState();
      if (ui.contentEditNodeIds !== null) ui.setContentMode("view");
      ui.setSelectedCanvasObjectId(null);
      if (ui.relationshipInspectorOpen) ui.closeRelationshipInspector();
    }
    setNodes((previous) => {
      if (!sameGraph) {
        return returnNodeId
          ? newNodes.map((node) => node.id === returnNodeId ? { ...node, selected: true } : node)
          : newNodes;
      }
      const selectedIds = new Set(previous.filter((node) => node.selected).map((node) => node.id));
      return newNodes.map((node) => selectedIds.has(node.id) ? { ...node, selected: true } : node);
    });
    setEdges(newEdges);
  }, [graph, converterService, setNodes, setEdges, returnNodeId]);

  // A node that just got created (and is about to auto-enter rename mode)
  // never went through React Flow's own click-to-select path, so it lacks
  // the `selected` flag that normally comes bundled with clicking a node.
  // Mirror that here: select it, and deselect anything else, exactly like
  // a manual click would.
  useEffect(() => {
    if (!pendingEditNodeId) return;
    setNodes((nds) =>
      nds.map((n) =>
        n.id === pendingEditNodeId
          ? (n.selected ? n : { ...n, selected: true })
          : (n.selected ? { ...n, selected: false } : n),
      ),
    );
  }, [pendingEditNodeId, setNodes]);

  // Track the latest focusPosition without making the recenter effect
  // below depend on it directly. If it depended on focusPosition directly,
  // dragging a node around while already inside this graph would keep
  // yanking the camera back to it; instead we only want to look at it once,
  // at the moment navigation happens.
  const focusPositionRef = useRef(focusPosition);
  focusPositionRef.current = focusPosition;

  // The canvas is reused across graph navigation rather than remounted, so
  // `fitView` (which only runs on initial mount) never fires again once you
  // navigate to a different graph. Without this, whatever pan and zoom you
  // had in the previous graph carries straight over, and the node that
  // contextually matters here (either this graph's anchor when drilling
  // down, or the real node you just came from when breadcrumbing back up)
  // can land far outside the visible viewport. Recenter every time the
  // active graph changes, but only on actual navigation (graph.id), not on
  // every in place edit of the current graph.
  useEffect(() => {
    const pos = focusPositionRef.current;
    if (pos) {
      setCenter(pos.x, pos.y, { zoom: 1, duration: 250 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph.id, setCenter]);

  // Keep the UI store's selectedNodeIds in sync with React Flow's own
  // per-node `selected` flag, so other components (e.g. the selection
  // toolbar) can react to selection without reaching into ReactFlow state.
  // Uses a ref to avoid re-running on every nodes position update (drag).
  const prevSelectedIdsRef = useRef<string[]>([]);
  useEffect(() => {
    const ids = nodes.filter((n: any) => n.selected).map((n: any) => n.id);
    const prev = prevSelectedIdsRef.current;
    if (ids.length === prev.length && ids.every((id, i) => id === prev[i])) return;
    prevSelectedIdsRef.current = ids;
    setSelectedNodeIds(ids);
  }, [nodes, setSelectedNodeIds]);



  // Edges surviving the active relationship filter. Must run BEFORE the
  // bundle-geometry pass below (finding 5 in the handoff): bundling off
  // raw `edges` would compute zip-points using edges that are about to be
  // hidden, producing wrong geometry for whatever actually remains.
  const filteredEdges = useMemo(() => {
    if (!filterActive || selectedFilterKeys.size === 0) return edges;
    return (edges as any[]).filter((edge) =>
      selectedFilterKeys.has(
        getFilterKey({ id: edge.data?.relationshipType, customLabel: edge.data?.customLabel }),
      ),
    );



  }, [edges, filterActive, selectedFilterKeys]);

  // When a filter is active, dim nodes that have no surviving edges so the
  // graph stays spatially readable. We don't remove them (that disrupts drag
  // state and position tracking) — we fade them instead. Nodes that are the
  // source OR target of at least one surviving edge stay full-opacity.
  const displayNodes = useMemo(() => {
    const highlighted = dropTargetId
      ? nodes.map((node) => node.id === dropTargetId ? { ...node, className: "kliae-node-drop-target" } : node)
      : nodes;
    if (!filterActive || selectedFilterKeys.size === 0) return highlighted;

    const connectedNodeIds = new Set<string>();
    for (const edge of filteredEdges as any[]) {
      connectedNodeIds.add(edge.source);
      connectedNodeIds.add(edge.target);
    }

    return highlighted.map((node) =>
      connectedNodeIds.has(node.id)
        ? node
        : {
          ...node,
          style: { ...node.style, opacity: 0.2, pointerEvents: "none" },
        },
    );
  }, [nodes, dropTargetId, filteredEdges, filterActive, selectedFilterKeys]);


  //
  // Two-pass design:
  //   Pass 1 — iterate leader edges, compute the zip point (position + geometry)
  //            for each bundle and store in bundleDataMap.
  //   Pass 2 — each edge with a bundle ID gets the zip data so CustomEdge can
  //            render the trunk-then-diverge path and handle label dragging.
  const edgesWithOrigins = useMemo(() => {
    const FORK_RATIO = 0.30;
    const MIN_FORWARD_PX = 28;

    type BundleData = {
      zipX: number; zipY: number;
      bundleDx: number; bundleDy: number;
      bundleHx: number; bundleHy: number;
      bundleAxisLength: number;
    };
    const bundleDataMap = new Map<string, BundleData>();

    // Pre-build node lookup map — O(1) instead of O(n) .find() per edge
    const nodeMap = new Map<string, any>();
    for (const n of nodes as any[]) nodeMap.set(n.id, n);

    // --- Pass 1: build bundle geometry for every leader edge ---
    for (const edge of filteredEdges as any[]) {
      const bundleKey = edge.data?.bundleId;
      if (!bundleKey || !edge.data.isBundleLeader || !edge.data.bundleTargetIds?.length) continue;

      const sourceNode = nodeMap.get(edge.source);
      if (!sourceNode) continue;

      const { width: sw, height: sh } = getNodeDims(sourceNode);
      const sx = sourceNode.position.x + sw / 2;
      const sy = sourceNode.position.y + sh / 2;

      let dx = 0, dy = 0, count = 0;
      const targetCenters: { x: number; y: number }[] = [];

      for (const targetId of edge.data.bundleTargetIds) {
        const tn = nodeMap.get(targetId);
        if (!tn) continue;
        const { width: tw, height: th } = getNodeDims(tn);
        const tx = tn.position.x + tw / 2;
        const ty = tn.position.y + th / 2;
        targetCenters.push({ x: tx, y: ty });
        dx += tx - sx;
        dy += ty - sy;
        count++;
      }

      if (count === 0) continue;

      const dirLen = Math.sqrt(dx * dx + dy * dy);
      if (dirLen > 0) { dx /= dirLen; dy /= dirLen; }

      // Compute perpendicular extents for vertical centering
      let minPerp = Infinity, maxPerp = -Infinity;
      if (dirLen > 0) {
        for (const { x: tx, y: ty } of targetCenters) {
          const perp = -(tx - sx) * dy + (ty - sy) * dx;
          if (perp < minPerp) minPerp = perp;
          if (perp > maxPerp) maxPerp = perp;
        }
      }

      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const borderDist = Math.min(
        absX > 0.001 ? (sw / 2) / absX : Infinity,
        absY > 0.001 ? (sh / 2) / absY : Infinity,
      );

      const hx = sx + dx * (isFinite(borderDist) ? borderDist : 0);
      const hy = sy + dy * (isFinite(borderDist) ? borderDist : 0);

      // Average target centroid
      const avgTx = targetCenters.reduce((s, c) => s + c.x, 0) / count;
      const avgTy = targetCenters.reduce((s, c) => s + c.y, 0) / count;

      // Along-axis distance from source border to average target centroid.
      // This is the denominator for the zipT ratio and the drag projection.
      const borderToAvgAlongAxis = (avgTx - hx) * dx + (avgTy - hy) * dy;

      // Resolve the current zip ratio for this bundle.
      // Users can drag the label to change it; FORK_RATIO is the default.
      const zipT = zipTMap.get(bundleKey) ?? FORK_RATIO;
      const forwardDist = Math.max(borderToAvgAlongAxis * zipT, MIN_FORWARD_PX);

      const perpMid = isFinite(minPerp) ? (minPerp + maxPerp) / 2 : 0;

      bundleDataMap.set(bundleKey, {
        zipX: hx + dx * forwardDist + (-dy) * perpMid,
        zipY: hy + dy * forwardDist + (dx) * perpMid,
        bundleDx: dx,
        bundleDy: dy,
        bundleHx: hx,
        bundleHy: hy,
        // Guard against degenerate (zero-length) bundles.
        bundleAxisLength: Math.max(borderToAvgAlongAxis, 1),
      });
    }



    // --- Pass 2: annotate every surviving edge that belongs to a bundle ---
    return (filteredEdges as any[]).map((edge: any) => {
      const bundleKey = edge.data?.bundleId;
      if (!bundleKey) return edge;
      const bundleData = bundleDataMap.get(bundleKey);

      // Singleton edges (no bundle) are returned unchanged — no behaviour diff.
      if (!bundleData) return edge;

      return {
        ...edge,
        data: {
          ...edge.data,
          // Keep bundleOriginX/Y for backward compat with any other consumers.
          bundleOriginX: bundleData.zipX,
          bundleOriginY: bundleData.zipY,
          // Zip-specific fields consumed by CustomEdge.
          zipX: bundleData.zipX,
          zipY: bundleData.zipY,
          bundleDx: bundleData.bundleDx,
          bundleDy: bundleData.bundleDy,
          bundleHx: bundleData.bundleHx,
          bundleHy: bundleData.bundleHy,
          bundleAxisLength: bundleData.bundleAxisLength,
          bundleKey,
          isInBundle: true,
          onZipDrag,
        },
      };
    });
  }, [nodes, filteredEdges, zipTMap, onZipDrag]);

  // --- Canvas drag overrides for real-time rendering ---
  const dragOverridesRef = useRef<Map<string, DragOverride>>(new Map());
  const groupedDragStartRef = useRef<{
    objectId: string;
    nodePositions: Map<string, { x: number; y: number }>;
    objectPositions: Map<string, { x: number; y: number }>;
  } | null>(null);
  const [tick, setTick] = useState(0);
  const forceRender = useCallback(() => setTick((t) => t + 1), []);

  // --- Canvas object selection via ReactFlow onPointerDown ---
  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (currentTool !== "select") return;
      const target = event.target as HTMLElement;
      // React Flow portals edge labels outside the edge's SVG group.
      if (target.closest(".react-flow__node, .react-flow__edge, .relationship-edge-label")) {
        setSelectedCanvasObjectId(null);
        return;
      }

      // React Flow prevents the browser's normal focus transfer while
      // starting a pane drag. Explicitly leave the editor so the next paste
      // is interpreted as a canvas paste rather than an in-node paste.
      const active = document.activeElement as HTMLElement | null;
      if (active?.isContentEditable) active.blur();

      const pos = screenToFlowPosition({ x: event.clientX, y: event.clientY });

      for (let i = graph.canvas.objects.length - 1; i >= 0; i--) {
        const obj = graph.canvas.objects[i];
        if (hitTestCanvasObject(pos, obj)) {
          setSelectedCanvasObjectId(obj.id);
          event.preventDefault();
          return;
        }
      }

      setSelectedCanvasObjectId(null);
    },
    [currentTool, graph.canvas.objects, screenToFlowPosition, setSelectedCanvasObjectId],
  );

  // --- Node drag handling ---
  // Throttle position updates during drag: React Flow moves nodes via CSS
  // transforms internally, so we don't need to update our state on every
  // frame. Throttling reduces edgesWithOrigins recalculation from ~60fps
  // to ~30fps, cutting the main CPU bottleneck during drag.
  const pendingPosChangesRef = useRef<any[]>([]);
  const dragRafRef = useRef(0);

  const clearDropTarget = useCallback(() => {
    dropTargetRef.current = null;
    setDropTargetId(null);
  }, []);

  const onNodeDrag: OnNodeDrag = useCallback((_event, dragged, draggedNodes) => {
    if (currentTool !== "select" || draggedNodes.length !== 1 ||
      dragged.type === ANCHOR_NODE_TYPE || nestingNodeRef.current) {
      clearDropTarget();
      return;
    }
    const center = getFlowNodeCenter(dragged);
    const target = center && getNodes().find((candidate) => {
      if (candidate.id === dragged.id || candidate.type === ANCHOR_NODE_TYPE ||
        candidate.style?.pointerEvents === "none") return false;
      const { x, y } = candidate.position;
      const { width, height } = getNodeDims(candidate);
      return center.x >= x && center.x <= x + width && center.y >= y && center.y <= y + height;
    });
    dropTargetRef.current = target ? { graphId: graph.id, nodeId: dragged.id, parentNodeId: target.id } : null;
    setDropTargetId(target?.id ?? null);
  }, [clearDropTarget, currentTool, getNodes, graph.id]);

  const onNodesChangeWrapper = useCallback(
    (changes: any) => {
      const finalPositions = changes.filter((change: any) => change.type === "position" && change.dragging === false);
      const drop = dropTargetRef.current;
      const nest = !nestingNodeRef.current && drop?.graphId === graph.id &&
        finalPositions.length === 1 && finalPositions[0].id === drop.nodeId ? drop : null;
      if (nest) {
        const previousPosition = graph.views.nodeViews[nest.nodeId]?.position;
        nestingNodeRef.current = true;
        setNestingNode(true);
        setNestError(null);
        clearDropTarget();
        void onNestNode(nest.graphId, nest.nodeId, nest.parentNodeId)
          .catch((error: unknown) => {
            console.error("Could not move node into subgraph", error);
            if (renderedGraphIdRef.current !== nest.graphId) return;
            if (previousPosition) {
              setNodes((current) => current.map((node) => node.id === nest.nodeId
                ? { ...node, position: previousPosition, dragging: false }
                : node));
            }
            setNestError("Couldn’t move this node into the subgraph.");
          })
          .finally(() => {
            nestingNodeRef.current = false;
            setNestingNode(false);
          });
      }

      for (const change of changes) {
        if (change.type === "position" && change.dragging === false && change.id !== nest?.nodeId) {
          const node = nodes.find((n: any) => n.id === change.id);
          if (!node || !change.position) continue;
          void (async () => {
            const nId = node.data?.nodeId as string | undefined;
            if (nId) {
              const previousPosition = graph.views.nodeViews[nId]?.position ?? node.position;
              await commandHistoryService.execute(
                new MoveNodeCommand(graph.id, nId, previousPosition, change.position),
              );
            }

            const movedCenter = getFlowNodeCenter(node, change.position);
            if (!movedCenter) return;

            for (const obj of graph.canvas.objects) {
              const groupedIds = (obj.properties?.groupedNodeIds as string[] | undefined) ?? [];
              if (!groupedIds.includes(change.id) || hitTestCanvasObject(movedCenter, obj)) continue;

              await commandHistoryService.execute(
                new UpdateCanvasObjectCommand(graph.id, obj.id, {
                  properties: {
                    ...obj.properties,
                    groupedNodeIds: groupedIds.filter((id) => id !== change.id),
                  },
                }),
              );
            }
          })();
        }
      }

      // Split into position vs non-position changes.
      // Non-position changes (selection, remove, dimensions) apply immediately.
      const posChanges: any[] = [];
      const otherChanges: any[] = [];
      for (const c of changes) {
        (c.type === "position" ? posChanges : otherChanges).push(c);
      }
      if (otherChanges.length > 0) onNodesChange(otherChanges);

      if (posChanges.length > 0) {
        // During active drag, throttle position state updates via rAF.
        // React Flow applies CSS transforms instantly — the visual drag is
        // smooth regardless. We just delay the state sync to ~30fps so the
        // expensive downstream memos (edge bundling, displayNodes) run less
        // often. On drag-end (dragging===false) we always apply immediately.
        const isDragUpdate = posChanges.some((c: any) => c.dragging === true);
        if (isDragUpdate) {
          pendingPosChangesRef.current = posChanges;
          if (!dragRafRef.current) {
            dragRafRef.current = requestAnimationFrame(() => {
              onNodesChange(pendingPosChangesRef.current);
              dragRafRef.current = 0;
            });
          }
        } else {
          // Drag ended or non-drag position change: apply immediately
          if (dragRafRef.current) {
            cancelAnimationFrame(dragRafRef.current);
            dragRafRef.current = 0;
          }
          onNodesChange(posChanges);
        }
      }
    },
    [graph, nodes, commandHistoryService, onNodesChange, onNestNode, clearDropTarget, setNodes],
  );

  // Cleanup throttled rAF on unmount
  useEffect(() => {
    return () => {
      if (dragRafRef.current) cancelAnimationFrame(dragRafRef.current);
    };
  }, []);

  // --- Edge handling ---
  const onEdgesChangeWrapper = useCallback(
    (changes: any) => {
      for (const change of changes) {
        if (change.type === "remove") {
          const edge = edges.find((e: any) => e.id === change.id);
          if (edge?.data?.edgeId) {
            commandHistoryService.execute(new DeleteEdgeCommand(graph.id, (edge.data as any).edgeId));
          }
        }
      }
      onEdgesChange(changes);
    },
    [graph.id, edges, commandHistoryService, onEdgesChange],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      openCreateEdgeDialog(connection.source, connection.target, connection.sourceHandle, connection.targetHandle);
    },
    [openCreateEdgeDialog],
  );

  const onNodeDoubleClick = useCallback(
    (_event: any, node: any) => {
      if (node.type === ANCHOR_NODE_TYPE) return;
      const data = node.data as any;
      if (data.nodeId) {
        onOpenNodeGraph(data.nodeId);
      }
    },
    [onOpenNodeGraph],
  );

  const onEdgeClick = useCallback(
    (_event: any, edge: any) => {
      if (edge.data?.edgeId) {
        setSelectedCanvasObjectId(null);
        openRelationshipInspector(edge.data.edgeId);
      }
    },
    [openRelationshipInspector, setSelectedCanvasObjectId],
  );

  // --- Canvas command helpers ---
  const executeCmd = useCallback(
    async (cmd: any) => {
      await commandHistoryService.execute(cmd);
    },
    [commandHistoryService],
  );

  const handleCreateObject = useCallback(
    (x: number, y: number, w: number, h: number) => {
      const id = crypto.randomUUID();
      const type = currentTool === "ellipse" ? "ellipse" : currentTool === "rounded-rectangle" ? "rounded-rectangle" : "rectangle";
      const obj: CanvasObject = {
        id,
        type,
        x,
        y,
        width: w,
        height: h,
        zIndex: graph.canvas.objects.length,
        style: { ...DEFAULT_CANVAS_STYLE, borderRadius: type === "rounded-rectangle" ? 8 : 0 },
      };
      executeCmd(new CreateCanvasObjectCommand(graph.id, obj));
    },
    [graph.id, graph.canvas.objects.length, currentTool, executeCmd],
  );

  const handleCommitMove = useCallback(
    async (id: string, x: number, y: number) => {
      const shape = graph.canvas.objects.find((o) => o.id === id);
      const oldX = shape?.x ?? 0;
      const oldY = shape?.y ?? 0;
      const groupedIds = shape?.properties?.groupedNodeIds as string[] | undefined;
      const groupedObjectIds = shape?.properties?.groupedObjectIds as string[] | undefined;
      const dragStart = groupedDragStartRef.current?.objectId === id ? groupedDragStartRef.current : null;

      await executeCmd(new UpdateCanvasObjectCommand(graph.id, id, { x, y }));
      const dx = x - oldX;
      const dy = y - oldY;
      if (dx === 0 && dy === 0) {
        groupedDragStartRef.current = null;
        return;
      }

      // Move direct child nodes
      if (groupedIds && groupedIds.length > 0) {
        const finalPositions = new Map<string, { x: number; y: number }>();
        for (const nodeId of groupedIds) {
          const node = nodes.find((n) => n.id === nodeId);
          const oldPos = dragStart?.nodePositions.get(nodeId) ?? (node ? { x: node.position.x - dx, y: node.position.y - dy } : null);
          if (!oldPos) continue;
          const newPos = { x: oldPos.x + dx, y: oldPos.y + dy };
          finalPositions.set(nodeId, newPos);
          await commandHistoryService.execute(new MoveNodeCommand(graph.id, nodeId, oldPos, newPos));
        }
        setNodes((nds) =>
          nds.map((node) => {
            const position = finalPositions.get(node.id);
            return position ? { ...node, position } : node;
          }),
        );
      }

      // Move inner canvas groups — clear their preview overrides first, then persist
      if (groupedObjectIds && groupedObjectIds.length > 0) {
        for (const objId of groupedObjectIds) {
          const innerObj = graph.canvas.objects.find((o) => o.id === objId);
          if (!innerObj) continue;
          dragOverridesRef.current.delete(objId);
          await executeCmd(new UpdateCanvasObjectCommand(graph.id, objId, {
            x: innerObj.x + dx,
            y: innerObj.y + dy,
          }));
        }
      }

      groupedDragStartRef.current = null;
    },
    [graph, executeCmd, commandHistoryService, setNodes, nodes, dragOverridesRef],
  );

  const handlePreviewMove = useCallback(
    (id: string, x: number, y: number) => {
      const shape = graph.canvas.objects.find((o) => o.id === id);
      const groupedIds = shape?.properties?.groupedNodeIds as string[] | undefined;
      const groupedObjectIds = shape?.properties?.groupedObjectIds as string[] | undefined;
      if (!shape) return;
      if ((!groupedIds || groupedIds.length === 0) && (!groupedObjectIds || groupedObjectIds.length === 0)) return;

      const dx = x - shape.x;
      const dy = y - shape.y;

      if (groupedDragStartRef.current?.objectId !== id) {
        groupedDragStartRef.current = {
          objectId: id,
          nodePositions: new Map(
            nodes
              .filter((node) => groupedIds?.includes(node.id))
              .map((node) => [node.id, { x: node.position.x, y: node.position.y }]),
          ),
          objectPositions: new Map(
            (groupedObjectIds ?? []).flatMap((objId) => {
              const inner = graph.canvas.objects.find((o) => o.id === objId);
              return inner ? [[objId, { x: inner.x, y: inner.y }] as [string, { x: number; y: number }]] : [];
            }),
          ),
        };
      }

      const { nodePositions, objectPositions } = groupedDragStartRef.current;

      // Preview-move direct child nodes
      setNodes((nds) =>
        nds.map((node) => {
          const start = nodePositions.get(node.id);
          return start ? { ...node, position: { x: start.x + dx, y: start.y + dy } } : node;
        }),
      );

      // Preview-move inner canvas groups (updates CanvasRenderer via dragOverridesRef)
      for (const [objId, startPos] of objectPositions) {
        dragOverridesRef.current.set(objId, { x: startPos.x + dx, y: startPos.y + dy });
      }
    },
    [graph.canvas.objects, nodes, setNodes, dragOverridesRef],
  );

  const handleCommitResize = useCallback(
    async (id: string, x: number, y: number, w: number, h: number) => {
      const obj = graph.canvas.objects.find((o) => o.id === id);
      const groupedIds = (obj?.properties?.groupedNodeIds as string[] | undefined) ?? [];
      const groupedObjectIds = (obj?.properties?.groupedObjectIds as string[] | undefined) ?? [];
      const changes: Record<string, unknown> = { x, y, width: w, height: h };

      if (obj && (groupedIds.length > 0 || groupedObjectIds.length > 0)) {
        const resizedObj: CanvasObject = { ...obj, x, y, width: w, height: h };
        changes.properties = {
          ...obj.properties,
          groupedNodeIds: getCoveredNodeIds(resizedObj, getNodes()),
          groupedObjectIds: getCoveredCanvasObjects(resizedObj, graph.canvas.objects),
        };
      }

      await executeCmd(new UpdateCanvasObjectCommand(graph.id, id, changes));
    },
    [graph.id, graph.canvas.objects, executeCmd, getNodes],
  );

  const handleDeleteObject = useCallback(
    async (id: string) => {
      setSelectedCanvasObjectId(null);
      await executeCmd(new DeleteCanvasObjectCommand(graph.id, id));
    },
    [graph.id, executeCmd, setSelectedCanvasObjectId],
  );

  const [editingText, setEditingText] = useState<{ graphId: string; objectId: string } | null>(null);
  const objectToEdit = editingText?.graphId === graph.id
    ? graph.canvas.objects.find((object) => object.id === editingText.objectId)
    : undefined;

  const handleGroupNodes = useCallback(
    async (objectId: string) => {
      const obj = graph.canvas.objects.find((o) => o.id === objectId);
      if (!obj) return;

      const existing = (obj.properties?.groupedNodeIds as string[] | undefined) ?? [];
      const allNodes = getNodes();
      const nodeIdsToGroup = getCoveredNodeIds(obj, allNodes);
      const objectIdsToGroup = getCoveredCanvasObjects(obj, graph.canvas.objects);

      if (existing.length > 0) {
        await executeCmd(new UpdateCanvasObjectCommand(graph.id, objectId, {
          properties: { ...obj.properties, groupedNodeIds: [], groupedObjectIds: [] },
        }));
      } else if (nodeIdsToGroup.length > 0 || objectIdsToGroup.length > 0) {
        await executeCmd(new UpdateCanvasObjectCommand(graph.id, objectId, {
          properties: { ...obj.properties, groupedNodeIds: nodeIdsToGroup, groupedObjectIds: objectIdsToGroup },
        }));
      }
    },
    [graph.id, graph.canvas.objects, executeCmd, getNodes],
  );

  const customRelationships = workspaceService.getCustomRelationships();
  // Marker identity must include COLORS as well as display names —
  // recoloring a relationship in Project Settings changes neither the graph
  // structure nor any name, so without colors in this key the arrowhead
  // fills would stay stale even after the edges themselves re-render.
  const markerColorsKey = [
    ...getEffectiveBuiltinRelationships().map((r) => `${r.id}=${r.color}`),
    ...customRelationships.map((r) => `custom:${r.displayName}=${r.color ?? ""}`),
  ].join("|");

  const edgeMarkers = useMemo(() => {
    const builtins = getEffectiveBuiltinRelationships();
    return (
      <svg aria-hidden="true" style={{ position: "absolute", width: 0, height: 0, pointerEvents: "none" }}>
        <defs>
          {builtins.map((rel) => (
            <marker
              key={rel.id}
              id={`edge-arrow-${rel.id}`}
              viewBox="-10 -10 20 20"
              refX={EDGE_MARKER_REF_X}
              refY="0"
              markerWidth="10"
              markerHeight="10"
              markerUnits="strokeWidth"
              orient="auto"
            >
              <polyline
                points="-5,-4 0,0 -5,4 -5,-4"
                fill={rel.color}
                stroke={rel.color}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </marker>
          ))}
          {customRelationships.map((rel) => (
            <marker
              key={getRelationshipMarkerKey({ id: "custom", customLabel: rel.displayName })}
              id={`edge-arrow-${getRelationshipMarkerKey({ id: "custom", customLabel: rel.displayName })}`}
              viewBox="-10 -10 20 20"
              refX={EDGE_MARKER_REF_X}
              refY="0"
              markerWidth="10"
              markerHeight="10"
              markerUnits="strokeWidth"
              orient="auto"
            >
              <polyline
                points="-5,-4 0,0 -5,4 -5,-4"
                fill={rel.color}
                stroke={rel.color}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </marker>
          ))}
        </defs>
      </svg>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- customRelationships is covered via markerColorsKey
  }, [markerColorsKey]);

  const hasNodes = graph.nodeIds.length > 0;
  const hasEdges = graph.edgeIds.length > 0;
  const hasCanvasObjects = graph.canvas.objects.length > 0;
  const isEmpty = !hasNodes && !hasEdges && !hasCanvasObjects;

  return (
    <div
      ref={wrapperRef}
      className="w-full h-full relative"
      style={{ background: "var(--app-bg)" }}
      onMouseMove={onPaneMouseMove}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {edgeMarkers}
      <CanvasRenderer
        objects={graph.canvas.objects}
        selectedId={selectedCanvasObjectId}
        editingLabelId={objectToEdit?.id}
        dragOverridesRef={dragOverridesRef}
        tick={tick}
      />
      {isEmpty && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none">
          <div
            className="backdrop-blur-sm rounded-xl border px-8 py-6 text-center"
            style={{ background: "var(--app-panel)", borderColor: "var(--app-border)", boxShadow: "var(--shadow-2)" }}
          >
            <div className="text-4xl mb-3" style={{ color: "var(--app-muted)", opacity: 0.45 }}>⬡</div>
            <h3 className="font-medium text-sm mb-1" style={{ color: "var(--app-text-secondary)" }}>This graph is empty</h3>
            <p className="text-xs" style={{ color: "var(--app-muted)" }}>
              Press <kbd className="px-1.5 py-0.5 rounded text-[11px] font-mono" style={{ background: "var(--app-active)", color: "var(--app-text-secondary)" }}>Ctrl+N</kbd> or click{" "}
              <span style={{ color: "var(--app-text-secondary)" }}>+ Add Node</span> to get started
            </p>
          </div>
        </div>
      )}
      <GraphCallbacksProvider value={{ onRenameNode, onUpdateNodeContent, onResizeNode, onDeleteNode }}>
        <ReactFlow
          nodes={displayNodes}
          edges={edgesWithOrigins}
          onNodesChange={onNodesChangeWrapper}
          onEdgesChange={onEdgesChangeWrapper}
          onConnect={onConnect}
          onNodeDoubleClick={onNodeDoubleClick}
          onNodeDragStart={() => { clearDropTarget(); setNestError(null); }}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={clearDropTarget}
          nodesDraggable={!nestingNode}
          onNodeMouseEnter={(_event, node) => { hoveredNodeIdRef.current = node.id; }}
          onNodeMouseLeave={(_event, node) => {
            if (hoveredNodeIdRef.current === node.id) hoveredNodeIdRef.current = null;
          }}
          onEdgeClick={onEdgeClick}
          deleteKeyCode={null}
          onPointerDown={onPointerDown}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          minZoom={0.1}
          maxZoom={4}
          multiSelectionKeyCode={["Shift", "Meta", "Control"]}
          nodesFocusable={false}
          selectionKeyCode="Shift"
          selectionOnDrag={currentTool === "select"}
          panOnDrag={true}
          defaultEdgeOptions={defaultEdgeOptions}
        >
          <Background color="var(--app-grid)" gap={isDark ? 20 : 18} size={isDark ? 1 : 1.4} />
          <Controls />
          <MiniMap
            pannable
            zoomable
            style={{ backgroundColor: "var(--app-surface)" }}
            nodeColor="var(--app-accent)"
            maskColor="rgba(0,0,0,0.35)"
            nodeStrokeWidth={0}
          />
        </ReactFlow>
      </GraphCallbacksProvider>
      <CanvasOverlay
        objects={graph.canvas.objects}
        selectedId={selectedCanvasObjectId}
        currentTool={currentTool}
        drawingState={drawingState}
        dragOverridesRef={dragOverridesRef}
        onTick={forceRender}
        onSelectObject={setSelectedCanvasObjectId}
        onDrawingStateChange={setDrawingState}
        onToolChange={setCurrentTool}
        onCreateObject={handleCreateObject}
        onPreviewMove={handlePreviewMove}
        onCommitMove={handleCommitMove}
        onCommitResize={handleCommitResize}
        onDeleteObject={handleDeleteObject}
        onEditText={(objectId) => setEditingText({ graphId: graph.id, objectId })}
        onGroupNodes={handleGroupNodes}
      />
      {objectToEdit && (
        <CanvasLabelEditor
          key={objectToEdit.id}
          canvasRef={wrapperRef}
          anchor={{ x: objectToEdit.x + objectToEdit.width / 2, y: objectToEdit.y }}
          initialText={objectToEdit.text ?? ""}
          onClose={() => setEditingText(null)}
          onSave={(text) => executeCmd(new UpdateCanvasObjectCommand(graph.id, objectToEdit.id, { text }))}
        />
      )}
      {nestError && (
        <div
          role="alert"
          className="pointer-events-none absolute left-1/2 top-16 z-50 -translate-x-1/2 rounded-lg border px-3 py-1.5 text-xs shadow-2xl"
          style={{ background: "var(--app-surface)", borderColor: "var(--app-border)", color: "var(--app-danger-text)" }}
        >
          {nestError}
        </div>
      )}
      {copyNotice !== null && (
        <div
          className="absolute left-1/2 top-16 z-50 -translate-x-1/2 rounded-lg border px-3 py-1.5 text-xs font-medium shadow-2xl backdrop-blur"
          style={{ background: "var(--app-panel)", borderColor: "var(--app-border)", color: "var(--app-text)" }}
        >
          Copied {copyNotice.nodeCount} {copyNotice.nodeCount === 1 ? "node" : "nodes"}
          {copyNotice.edgeCount > 0
            ? ` + ${copyNotice.edgeCount} ${copyNotice.edgeCount === 1 ? "edge" : "edges"}`
            : ""}
        </div>
      )}
      {selectedNodeIds.length > 2 && (
        <div
          className="absolute left-1/2 top-3 z-40 -translate-x-1/2 flex items-center gap-1 rounded-xl border px-2 py-1.5 shadow-2xl backdrop-blur"
          style={{ background: "var(--app-panel)", borderColor: "var(--app-border)" }}
        >
          <span className="px-2 text-xs font-medium" style={{ color: "var(--app-muted)" }}>
            {selectedNodeIds.length} selected
          </span>
          <div className="w-px h-5" style={{ background: "var(--app-border)" }} />
          <button
            type="button"
            onClick={copySelectedNodes}
            className="px-2.5 py-1 rounded-lg text-xs font-medium hover:bg-white/10 transition-colors"
            style={{ color: "var(--app-text)" }}
            title="Copy (Ctrl+C)"
          >
            Copy
          </button>
          <button
            type="button"
            onClick={deleteSelectedNodes}
            className="px-2.5 py-1 rounded-lg text-xs font-medium hover:bg-red-500/20 transition-colors"
            style={{ color: "#f87171" }}
            title="Delete (Del)"
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
});

const GraphCanvas = forwardRef<GraphCanvasHandle, GraphCanvasInnerProps>(function GraphCanvas(props, ref) {
  return (
    <ReactFlowProvider>
      <GraphCanvasInner {...props} ref={ref} />
    </ReactFlowProvider>
  );
});

export default GraphCanvas;
