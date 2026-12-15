import type { Command, CommandContext } from "../types";
import { DeleteNodesCommand } from "./DeleteNodesCommand";

export class DeleteNodeCommand implements Command {
  readonly type = "delete-node";
  readonly label = "Delete Node";
  readonly shortcut = "Delete";
  private readonly deletion: DeleteNodesCommand;

  constructor(graphId: string, nodeId: string) {
    this.deletion = new DeleteNodesCommand(graphId, [nodeId]);
  }

  execute(ctx: CommandContext): Promise<void> {
    return this.deletion.execute(ctx);
  }

  undo(ctx: CommandContext): Promise<void> {
    return this.deletion.undo(ctx);
  }
}
