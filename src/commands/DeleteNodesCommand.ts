import type { Command, CommandContext, Edge, EdgeView, Graph, Node, NodeView } from "../types";

interface DeletedEdge {
  edge: Edge;
  views: EdgeView[];
}

/** Removes nodes and their relationships, including links drawn in an ancestor canvas. */
export class DeleteNodesCommand implements Command {
  readonly type = "delete-nodes";
  readonly label = "Delete Nodes";
  readonly shortcut = "Delete";

  private graphId: string;
  private nodeIds: string[];
  private deletedNodes: { node: Node; view: NodeView }[] = [];
  private deletedEdges: DeletedEdge[] = [];

  constructor(graphId: string, nodeIds: string[]) {
    this.graphId = graphId;
    this.nodeIds = [...new Set(nodeIds)];
  }

  async execute(ctx: CommandContext): Promise<void> {
    this.deletedNodes = [];
    this.deletedEdges = [];
    const graph = ctx.graphService.getGraph(this.graphId);
    if (!graph) return;

    for (const nodeId of this.nodeIds) {
      const node = ctx.nodeService.getNode(nodeId);
      const view = graph.views.nodeViews[nodeId];
      if (node && view && graph.nodeIds.includes(nodeId)) this.deletedNodes.push({ node, view });
    }

    const deletedIds = new Set(this.deletedNodes.map(({ node }) => node.id));
    if (!deletedIds.size) return;

    const affected = new Set([graph]);
    const edges = new Map<string, DeletedEdge>();
    for (const owner of ctx.graphService.getAllGraphs()) {
      for (const edgeId of owner.edgeIds) {
        const edge = ctx.edgeService.getEdge(edgeId);
        if (!edge || (!deletedIds.has(edge.sourceId) && !deletedIds.has(edge.targetId))) continue;
        const record = edges.get(edgeId) ?? { edge, views: [] };
        record.views.push(owner.views.edgeViews[edgeId] ?? { edgeId, graphId: owner.id });
        edges.set(edgeId, record);
        affected.add(owner);
      }
    }

    for (const record of edges.values()) {
      this.deletedEdges.push(record);
      for (const view of record.views) ctx.graphService.removeEdgeId(view.graphId, record.edge.id);
      await ctx.edgeService.delete(record.edge.id);
    }

    for (const { node } of this.deletedNodes) {
      ctx.graphService.removeNodeId(graph.id, node.id);
      await ctx.nodeService.delete(node.id);
    }

    await Promise.all([...affected].map((owner) => ctx.graphService.save(owner)));
  }

  async undo(ctx: CommandContext): Promise<void> {
    const affected = new Set<Graph>();
    const graph = ctx.graphService.getGraph(this.graphId);
    if (graph) {
      for (const { node, view } of this.deletedNodes) {
        ctx.graphService.addNodeId(graph.id, node.id, view);
        await ctx.nodeService.restore(node, view);
      }
      affected.add(graph);
    }

    for (const { edge, views } of this.deletedEdges) {
      const existingViews = views.filter((view) => ctx.graphService.getGraph(view.graphId));
      const [first, ...others] = existingViews;
      if (!first) continue;
      for (const view of existingViews) {
        ctx.graphService.addEdgeId(view.graphId, edge.id, view);
        affected.add(ctx.graphService.getGraph(view.graphId)!);
      }
      await ctx.edgeService.restore(edge, first);
      for (const view of others) ctx.edgeService.setView(view.graphId, view);
    }

    await Promise.all([...affected].map((owner) => ctx.graphService.save(owner)));
  }
}
