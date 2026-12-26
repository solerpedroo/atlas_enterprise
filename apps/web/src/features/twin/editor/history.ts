export interface HistoryEntry<T> {
  label: string;
  state: T;
  coalesceKey?: string;
}

/**
 * Reversible Command Pattern history supporting >= 100 undo/redo levels (EDT-04),
 * drag-gesture coalescing, dirty tracking relative to last persisted index,
 * and atomic multi-entity transactions.
 */
export class CommandHistory<T> {
  private entries: HistoryEntry<T>[];
  private cursor: number;
  private savedCursor: number;

  constructor(
    initialState: T,
    private readonly maxCapacity = 120,
  ) {
    this.entries = [{ label: "Inicial", state: structuredClone(initialState) }];
    this.cursor = 0;
    this.savedCursor = 0;
  }

  public current(): T {
    return this.entries[this.cursor]!.state;
  }

  public canUndo(): boolean {
    return this.cursor > 0;
  }

  public canRedo(): boolean {
    return this.cursor < this.entries.length - 1;
  }

  public undoDepth(): number {
    return this.cursor;
  }

  public redoDepth(): number {
    return this.entries.length - 1 - this.cursor;
  }

  public isDirty(): boolean {
    return this.cursor !== this.savedCursor;
  }

  public push(label: string, nextState: T, coalesceKey?: string): T {
    const cloned = structuredClone(nextState);
    // Drop redo branch
    if (this.cursor < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.cursor + 1);
      if (this.savedCursor > this.cursor) {
        this.savedCursor = -1;
      }
    }
    const cur = this.entries[this.cursor]!;
    if (
      coalesceKey &&
      cur.coalesceKey === coalesceKey &&
      this.cursor > 0 &&
      this.cursor !== this.savedCursor
    ) {
      this.entries[this.cursor] = { label, state: cloned, coalesceKey };
      return cloned;
    }

    this.entries.push({ label, state: cloned, coalesceKey });
    this.cursor = this.entries.length - 1;

    if (this.entries.length > this.maxCapacity + 1) {
      const overflow = this.entries.length - (this.maxCapacity + 1);
      this.entries = this.entries.slice(overflow);
      this.cursor -= overflow;
      this.savedCursor =
        this.savedCursor >= overflow ? this.savedCursor - overflow : -1;
    }
    return cloned;
  }

  public undo(): T {
    if (!this.canUndo()) return this.current();
    this.cursor -= 1;
    return this.current();
  }

  public redo(): T {
    if (!this.canRedo()) return this.current();
    this.cursor += 1;
    return this.current();
  }

  public markSaved(): void {
    this.savedCursor = this.cursor;
  }

  public reset(state: T): void {
    this.entries = [{ label: "Carregado", state: structuredClone(state) }];
    this.cursor = 0;
    this.savedCursor = 0;
  }
}
