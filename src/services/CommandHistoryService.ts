import type { Command, CommandContext } from "../types";

const MAX_HISTORY = 100;

export class CommandHistoryService {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private ctx: CommandContext;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(ctx: CommandContext) {
    this.ctx = ctx;
  }

  execute(command: Command): Promise<void> {
    return this.enqueue(async () => {
      await command.execute(this.ctx);
      this.undoStack.push(command);
      if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
      this.redoStack = [];
    });
  }

  undo(): Promise<Command | undefined> {
    return this.enqueue(async () => {
      const command = this.undoStack.at(-1);
      if (!command) return undefined;
      await command.undo(this.ctx);
      this.undoStack.pop();
      this.redoStack.push(command);
      return command;
    });
  }

  redo(): Promise<Command | undefined> {
    return this.enqueue(async () => {
      const command = this.redoStack.at(-1);
      if (!command) return undefined;
      await command.execute(this.ctx);
      this.redoStack.pop();
      this.undoStack.push(command);
      return command;
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation, operation);
    // Swallow failures on the chain tail so a rejected command never poisons
    // the queue — callers still await `result` and see the real rejection.
    this.pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  getUndoStack(): Command[] {
    return [...this.undoStack];
  }

  getRedoStack(): Command[] {
    return [...this.redoStack];
  }
}
