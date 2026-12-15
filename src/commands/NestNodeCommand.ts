import { ANCHOR_NODE_TYPE, type CanvasObject, type Command, type CommandContext, type EdgeView, type Graph, type NodeView } from "../types";
import { findNodePosition } from "../utils/nodePlacement";
import { CreateGraphCommand } from "./CreateGraphCommand";

interface Transfer {
  source: Graph;
  destination: Graph;
  sourceView: NodeView;
  destinationView: NodeView;
  edges: EdgeView[];
  groups: { object: CanvasObject; before: string[] }[];
  createdGraph?: CreateGraphCommand;
}

export class NestNodeCommand implements Command {
  readonly type = "nest-node";
  readonly label = "Move Node into Subgraph";
  private readonly graphId: string;
  private readonly nodeId: string;
  private readonly parentNodeId: string;
  private transfer?: Transfer;

  constructor(graphId: string, nodeId: string, parentNodeId: string) {
    this.graphId = graphId;
    this.nodeId = nodeId;
    this.parentNodeId = parentNodeId;
  }

  async execute(ctx: CommandContext): Promise<void> {
    this.transfer = undefined;
    const source = ctx.graphService.getGraph(this.graphId);
    const node = ctx.nodeService.getNode(this.nodeId);
    const parent = ctx.nodeService.getNode(this.parentNodeId);
    const sourceView = source?.views.nodeViews[this.nodeId];
    if (!source || !sourceView || !node || !parent ||
      this.nodeId === this.parentNodeId || !source.nodeIds.includes(this.nodeId) ||
      !source.nodeIds.includes(this.parentNodeId) ||
      node.type === ANCHOR_NODE_TYPE || parent.type === ANCHOR_NODE_TYPE) {
      throw new Error("Only two different concept nodes on the same canvas can be nested");
    }

    let destination = parent.childGraphId ? ctx.graphService.getGraph(parent.childGraphId) : undefined;
    if (destination && (destination.parentNodeId !== parent.id || destination.id === source.id ||
      destination.nodeIds.includes(node.id) || this.containsGraph(ctx, node.childGraphId, destination.id))) {
      throw new Error("That drop would create invalid or circular nesting");
    }

    let createdGraph: CreateGraphCommand | undefined;
    if (!destination) {
      createdGraph = new CreateGraphCommand(parent.label, parent.id);
      await createdGraph.execute(ctx);
      const childId = createdGraph.createdGraphId;
      destination = childId ? ctx.graphService.getGraph(childId) : undefined;
      if (!destination) {
        await createdGraph.undo(ctx);
        throw new Error("The destination subgraph could not be created");
      }
    }

    const occupied = Object.values(destination.views.nodeViews).map((view) => ({
      ...view.position,
      width: view.width ?? 160,
      height: view.height ?? 56,
    }));
    const anchorId = destination.nodeIds.find((id) => ctx.nodeService.getNode(id)?.type === ANCHOR_NODE_TYPE);
    const anchor = (anchorId ? destination.views.nodeViews[anchorId]?.position : undefined) ?? { x: 0, y: 0 };
    const position = findNodePosition(
      { x: anchor.x - 600, y: anchor.y - 450, width: 1200, height: 900 },
      occupied,
      { width: sourceView.width ?? 160, height: sourceView.height ?? 56 },
    );

    // These links can be drawn inside the child graph via the parent's anchor.
    // Links to other concepts keep their original endpoints and canvas.
    const edges = anchorId ? source.edgeIds.flatMap((edgeId) => {
      const edge = ctx.edgeService.getEdge(edgeId);
      if (!edge || !(
        (edge.sourceId === node.id && edge.targetId === parent.id) ||
        (edge.sourceId === parent.id && edge.targetId === node.id)
      )) return [];
      return [source.views.edgeViews[edgeId] ?? { edgeId, graphId: source.id }];
    }) : [];

    const groups = source.canvas.objects.flatMap((object) => {
      const ids = object.properties?.groupedNodeIds;
      return Array.isArray(ids) && ids.includes(node.id) ? [{ object, before: ids as string[] }] : [];
    });

    this.transfer = {
      source, destination, sourceView,
      destinationView: { ...sourceView, graphId: destination.id, position },
      edges, groups, createdGraph,
    };

    this.apply(ctx, this.transfer, true);
    try {
      await this.save(ctx, this.transfer);
    } catch (error) {
      this.apply(ctx, this.transfer, false);
      if (createdGraph) await createdGraph.undo(ctx);
      await this.save(ctx, this.transfer, !createdGraph);
      throw error;
    }
  }

  async undo(ctx: CommandContext): Promise<void> {
    const transfer = this.transfer;
    if (!transfer) return;
    this.apply(ctx, transfer, false);
    try {
      await this.save(ctx, transfer);
    } catch (error) {
      this.apply(ctx, transfer, true);
      await this.save(ctx, transfer);
      throw error;
    }
    await transfer.createdGraph?.undo(ctx);
  }

  private apply(ctx: CommandContext, transfer: Transfer, nesting: boolean): void {
    const { source, destination, sourceView, destinationView, edges, groups } = transfer;
    const from = nesting ? source : destination;
    const to = nesting ? destination : source;
    const view = nesting ? destinationView : sourceView;
    ctx.graphService.removeNodeId(from.id, this.nodeId);
    ctx.nodeService.removeView(from.id, this.nodeId);
    ctx.graphService.addNodeId(to.id, this.nodeId, view);
    ctx.nodeService.setView(to.id, view);

    for (const original of edges) {
      const edgeView = nesting ? { ...original, graphId: to.id } : original;
      ctx.graphService.removeEdgeId(from.id, original.edgeId);
      ctx.edgeService.removeView(from.id, original.edgeId);
      ctx.graphService.addEdgeId(to.id, original.edgeId, edgeView);
      ctx.edgeService.setView(to.id, edgeView);
    }

    for (const { object, before } of groups) {
      object.properties = {
        ...object.properties,
        groupedNodeIds: nesting ? before.filter((id) => id !== this.nodeId) : before,
      };
    }
  }

  private async save(ctx: CommandContext, { source, destination }: Transfer, includeDestination = true): Promise<void> {
    const graphs = includeDestination ? [source, destination] : [source];
    const writes = await Promise.allSettled(graphs.map((graph) => ctx.graphService.save(graph)));
    const failure = writes.find((write) => write.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
  }

  private containsGraph(ctx: CommandContext, start: string | undefined, target: string): boolean {
    const stack = start ? [start] : [];
    const visited = new Set<string>();
    while (stack.length) {
      const graphId = stack.pop()!;
      if (graphId === target) return true;
      if (visited.has(graphId)) continue;
      visited.add(graphId);
      for (const id of ctx.graphService.getGraph(graphId)?.nodeIds ?? []) {
        const child = ctx.nodeService.getNode(id)?.childGraphId;
        if (child) stack.push(child);
      }
    }
    return false;
  }
}
