import type { Command, CommandContext, Edge } from "../types";

type EdgeChanges = Partial<Pick<Edge, "relationship" | "description">>;

export class UpdateEdgeCommand implements Command {
  readonly type = "update-edge";
  readonly label = "Update Edge";

  private edgeId: string;
  private oldData: EdgeChanges = {};
  private newData: EdgeChanges;

  constructor(edgeId: string, newData: EdgeChanges) {
    this.edgeId = edgeId;
    this.newData = { ...newData };
  }

  async execute(ctx: CommandContext): Promise<void> {
    const edge = ctx.edgeService.getEdge(this.edgeId);
    if (!edge) throw new Error("Relationship no longer exists");
    this.oldData = {};
    if (this.newData.relationship) this.oldData.relationship = { ...edge.relationship };
    if ("description" in this.newData) this.oldData.description = edge.description;

    // Same persistence as CreateEdgeCommand: if this edit sets a custom
    // relationship label, save it to the project so it's reusable
    // elsewhere. Dedupes by label, so retyping an existing one is a no-op.
    const rel = this.newData.relationship;
    if (rel?.id === "custom" && rel.customLabel?.trim()) {
      await ctx.workspaceService.addCustomRelationship(rel.customLabel);
    }

    await ctx.edgeService.update(this.edgeId, this.newData);
  }

  async undo(ctx: CommandContext): Promise<void> {
    await ctx.edgeService.update(this.edgeId, this.oldData);
  }
}
