import { Project, deepClone } from '../types/schema';

export interface HistoryEntry {
  snapshot: Omit<Project, 'releases'>;
  label: string;
}

/**
 * `releases` is deliberately excluded: undo/redo must never resurrect or drop a
 * frozen publication. The caller re-attaches the current release list.
 *
 * Coalescing note: every mutating action funnels through `commit()` in the store,
 * and continuous input (inline card editing, inspector fields) only commits on
 * blur while drags commit once on drag-stop — so one user gesture is already one
 * undo step. There is no per-keystroke history entry to merge.
 */
function captureWorkspace({ releases: _releases, ...workspace }: Project): HistoryEntry['snapshot'] {
  return deepClone(workspace);
}

export class HistoryStack {
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private readonly limit: number;

  constructor(limit = 50) {
    this.limit = limit;
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  push(snapshot: Project, label = ''): void {
    this.past.push({ snapshot: captureWorkspace(snapshot), label });
    if (this.past.length > this.limit) {
      this.past.shift();
    }
    this.future = [];
  }

  undo(currentProject: Project): { project: Project; label: string } | null {
    if (!this.past.length) return null;
    const entry = this.past.pop()!;
    this.future.push({ snapshot: captureWorkspace(currentProject), label: entry.label });
    return { project: { ...deepClone(entry.snapshot), releases: currentProject.releases }, label: entry.label };
  }

  redo(currentProject: Project): { project: Project; label: string } | null {
    if (!this.future.length) return null;
    const entry = this.future.pop()!;
    this.past.push({ snapshot: captureWorkspace(currentProject), label: entry.label });
    return { project: { ...deepClone(entry.snapshot), releases: currentProject.releases }, label: entry.label };
  }

  reset(): void {
    this.past = [];
    this.future = [];
  }
}
