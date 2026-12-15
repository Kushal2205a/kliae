import type { Command, CommandContext } from "../types";
import { ANCHOR_NODE_TYPE } from "../types";

export class CreateGraphCommand implements Command {
  readonly type = "create-graph";
  readonly label = "Create Graph";

  private name: string;
  private parentNodeId?: string;
  private graphId?: string;
  private anchorNodeId?: string;
  private previousChildGraphId?: string;

  get createdGraphId(): string | undefined {
    return this.graphId;
  }

  constructor(name: string, parentNodeId?: string) {
    this.name = name;
    this.parentNodeId = parentNodeId;
  }

  async execute(ctx: CommandContext): Promise<void> {
    this.graphId = undefined;
    this.anchorNodeId = undefined;
    this.previousChildGraphId = this.parentNodeId
      ? ctx.nodeService.getNode(this.parentNodeId)?.childGraphId
      : undefined;
    const graph = await ctx.graphService.create(this.name, this.parentNodeId);
    this.graphId = graph.id;

    if (!this.parentNodeId) return;
    try {
      await ctx.nodeService.update(this.parentNodeId, { childGraphId: graph.id });

      // Seed the new graph with a read only anchor node representing the
      // parent, centered at {0, 0}, so the nested concepts have something
      // to visually and structurally connect back to.
      const parentNode = ctx.nodeService.getNode(this.parentNodeId);
      const { node: anchorNode, view: anchorView } = await ctx.nodeService.create(graph.id, {
        type: ANCHOR_NODE_TYPE,
        label: parentNode?.label ?? this.name,
        tags: [],
      });

      this.anchorNodeId = anchorNode.id;
      ctx.graphService.addNodeId(graph.id, anchorNode.id, anchorView);
      await ctx.graphService.save(graph);
    } catch (error) {
      await this.undo(ctx).catch((cleanupError: unknown) => {
        console.error("Could not clean up a failed subgraph creation", cleanupError);
      });
      throw error;
    }
  }

  async undo(ctx: CommandContext): Promise<void> {
    if (!this.graphId) return;

    const breadcrumb = ctx.navigationService.getBreadcrumbs().findIndex(({ graphId }) => graphId === this.graphId);
    if (breadcrumb > 0) ctx.navigationService.navigateToBreadcrumb(breadcrumb - 1);

    if (this.parentNodeId) {
      await ctx.nodeService.update(this.parentNodeId, { childGraphId: this.previousChildGraphId });
    }

    await ctx.graphService.delete(this.graphId);

    if (this.anchorNodeId) {
      await ctx.nodeService.delete(this.anchorNodeId);
    }
    this.graphId = undefined;
    this.anchorNodeId = undefined;
  }
}
