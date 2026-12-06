import { useRef } from 'react';
import { X } from 'lucide-react';
import type { ActionDefinition } from '../../engines/actions';
import type { CatenaStoreState } from '../../store/useCatenaStore';
import { useCatenaStore } from '../../store/useCatenaStore';
import { ACTION_REGISTRY, runWorkspaceAction as run } from '../workspace/workspaceActions';
import { useModalFocus } from './useModalFocus';

export function ShortcutModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const state = useCatenaStore();
  useModalFocus(dialog, close);
  const groups = new Map<string, ActionDefinition<CatenaStoreState>[]>();
  for (const action of ACTION_REGISTRY.list()) {
    if (!action.shortcut) continue;
    const group = groups.get(action.group);
    if (group) group.push(action);
    else groups.set(action.group, [action]);
  }
  return <dialog ref={dialog} className="catena-overlay catena-shortcut-modal" aria-labelledby="catena-shortcuts-title"
    onCancel={(event) => { event.preventDefault(); run('ui.closeOverlay'); }}>
    <div className="catena-overlay-header">
      <h2 id="catena-shortcuts-title">快捷键表</h2>
      <button ref={close} aria-label="关闭快捷键表" onClick={() => run('ui.closeOverlay')}><X size={18} /></button>
    </div>
    <div className="catena-shortcut-groups">
      {[...groups].map(([group, actions]) => <section key={group}>
        <h3>{group}</h3>
        <dl>{actions.map((action) => <div key={action.id} data-available={action.available(state)}>
          <dt>{action.label}</dt><dd><kbd>{action.shortcut}</kbd></dd>
        </div>)}</dl>
      </section>)}
    </div>
  </dialog>;
}
