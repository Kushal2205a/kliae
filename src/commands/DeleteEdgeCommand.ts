import type { Command, CommandContext, Edge, EdgeView } from "../types";

export class DeleteEdgeCommand implements Command {
  readonly type = "delete-edge";
  readonly label = "Delete Edge";

  private graphId: string;
  private edgeId: string;
  private storedEdge?: Edge;
  private storedView?: EdgeView;

  constructor(graphId: string, edgeId: string) {
    this.graphId = graphId;
    this.edgeId = edgeId;
  }

  async execute(ctx: CommandContext): Promise<void> {
    const edge = ctx.edgeService.getEdge(this.edgeId);
    const graph = ctx.graphService.getGraph(this.graphId);
    if (!edge || !graph?.edgeIds.includes(this.edgeId)) return;
    this.storedEdge = { ...edge, relationship: { ...edge.relationship } };
    this.storedView = graph.views.edgeViews[this.edgeId] ?? { edgeId: this.edgeId, graphId: this.graphId };

    ctx.graphService.removeEdgeId(this.graphId, this.edgeId);
    try {
      await ctx.edgeService.delete(this.edgeId);
      await ctx.graphService.save(graph);
    } catch (error) {
      ctx.graphService.addEdgeId(this.graphId, this.edgeId, this.storedView);
      if (!ctx.edgeService.getEdge(this.edgeId)) await ctx.edgeService.restore(this.storedEdge, this.storedView);
      throw error;
    }
  }

  async undo(ctx: CommandContext): Promise<void> {
    const graph = ctx.graphService.getGraph(this.graphId);
    if (!graph || !this.storedEdge || !this.storedView) return;
    await ctx.edgeService.restore(this.storedEdge, this.storedView);
    ctx.graphService.addEdgeId(this.graphId, this.edgeId, this.storedView);
    await ctx.graphService.save(graph);
  }
}
