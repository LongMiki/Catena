export interface ActionContext {
  event?: KeyboardEvent;
  cardId?: string;
  edgeId?: string;
  pos?: { x: number; y: number };
}

export interface ActionDefinition<TState> {
  id: string;
  group: string;
  label: string;
  shortcut: string;
  palette: boolean;
  match?: (e: KeyboardEvent, state: TState) => boolean;
  available: (state: TState, ctx?: ActionContext) => boolean;
  run: (state: TState, ctx?: ActionContext) => void;
}

export const isModifier = (e: KeyboardEvent): boolean => e.metaKey || e.ctrlKey;
export const normKey = (e: KeyboardEvent): string => (e.key || '').toLowerCase();
export const isCompositionKey = (event: KeyboardEvent): boolean => event.isComposing || event.keyCode === 229;

export function isTextEditingElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if ((el as HTMLElement).isContentEditable || el.closest('[role="textbox"], dialog[open]')) return true;
  return false;
}

export class ActionRegistry<TState> {
  private readonly actions: ActionDefinition<TState>[];
  private readonly scopes = new Map<string, ActionDefinition<TState>[]>();
  private readonly inactive = new Map<string, ActionDefinition<TState>[]>();

  constructor(actions: ActionDefinition<TState>[]) {
    this.actions = actions;
  }

  list(): ActionDefinition<TState>[] {
    const all = new Map(this.actions.map((action) => [action.id, action]));
    for (const actions of this.inactive.values()) {
      for (const action of actions) if (!all.has(action.id)) all.set(action.id, action);
    }
    for (const actions of this.scopes.values()) {
      for (const action of actions) all.set(action.id, action);
    }
    return [...all.values()];
  }

  attachScope(id: string, actions: ActionDefinition<TState>[]): () => void {
    this.scopes.set(id, actions);
    return () => {
      if (this.scopes.get(id) !== actions) return;
      this.scopes.delete(id);
      this.inactive.set(id, actions.map((action) => ({
        id: action.id, label: action.label, group: action.group, shortcut: action.shortcut, palette: action.palette,
        available: () => false, run: () => {}
      })));
    };
  }

  get(id: string): ActionDefinition<TState> | undefined {
    return this.list().find((a) => a.id === id);
  }

  isAvailable(id: string, state: TState, ctx?: ActionContext): boolean {
    const a = this.get(id);
    return Boolean(a && a.available(state, ctx));
  }

  execute(id: string, state: TState, ctx: ActionContext = {}): boolean {
    const a = this.get(id);
    if (!a || !a.available(state, ctx)) return false;
    a.run(state, ctx);
    return true;
  }

  dispatchKeyDown(e: KeyboardEvent, state: TState): boolean {
    const target = e.target instanceof Element ? e.target : null;
    if (e.defaultPrevented || isCompositionKey(e) || isTextEditingElement(target) ||
      isTextEditingElement(document.activeElement) || document.querySelector('dialog[open]')) return false;
    if (!isModifier(e) && (e.key === 'Enter' || e.code === 'Space') && target?.closest('button, a[href], summary, [role="button"]')) return false;
    const action = this.list().find((a) => a.match?.(e, state) && a.available(state, { event: e }));
    if (!action) return false;
    e.preventDefault();
    action.run(state, { event: e });
    return true;
  }
}
