import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import { isCompositionKey } from '../../engines/actions';
import { useCatenaStore } from '../../store/useCatenaStore';
import { ACTION_REGISTRY, runWorkspaceAction as run } from '../workspace/workspaceActions';
import { useModalFocus } from './useModalFocus';

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[.\s_\/-]+/g, '');
}

function matchScore(word: string, text: string) {
  if (text === word) return 0;
  if (text.startsWith(word)) return 1;
  if (text.includes(word)) return 2;
  let position = 0;
  for (const char of text) if (char === word[position]) position++;
  return position === word.length ? 3 : Infinity;
}

export function CommandPalette({ onFileResult }: { onFileResult: (message: string, error?: boolean) => void }) {
  const state = useCatenaStore();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  useModalFocus(dialog, input);
  const terms = query.trim().split(/\s+/).map(normalize).filter(Boolean);
  const results = ACTION_REGISTRY.list().filter((action) => action.palette).map((action) => ({
    action, enabled: action.available(state),
    score: terms.reduce((sum, term) => sum + Math.min(...[action.label, action.id, action.group]
      .map((field) => matchScore(term, normalize(field)))), 0)
  })).filter((result) => Number.isFinite(result.score)).sort((a, b) =>
    a.score - b.score || Number(b.enabled) - Number(a.enabled));
  const available = results.filter((item) => item.enabled);
  const searching = terms.length > 0;
  const groupRank = (group: string) => {
    const order = ['捕获与组织', '同源表达', '选择与编辑', '历史与视图', '帮助与系统', '工作区'];
    const index = order.indexOf(group);
    return index < 0 ? order.length : index;
  };
  // Browsing groups by category and hides commands that cannot run right now;
  // searching keeps pure relevance order and still shows disabled ones, greyed.
  const visible = searching ? results : results.filter((item) => item.enabled);
  const ordered = searching ? visible : [...visible].sort((a, b) =>
    groupRank(a.action.group) - groupRank(b.action.group));
  const groups = ordered.reduce<Array<{ label: string; items: typeof results }>>((acc, item) => {
    const label = item.action.group || '其他';
    const last = acc[acc.length - 1];
    if (last && last.label === label) last.items.push(item);
    else acc.push({ label, items: [item] });
    return acc;
  }, []);
  const active = available.find((item) => item.action.id === activeId) ?? available[0];
  const optionId = (id: string) => listId + '-' + id;
  const currentOptionId = active ? optionId(active.action.id) : undefined;

  useEffect(() => {
    if (!activeId) return;
    document.getElementById(optionId(activeId))?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function choose(id: string) {
    const result = results.find((item) => item.action.id === id);
    if (!result?.enabled) return;
    run('ui.closeOverlay');
    if (id !== 'ui.shortcuts') run('card.finishEdit');
    run(id, { onFileResult });
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (isCompositionKey(event.nativeEvent)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (active) choose(active.action.id);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && available.length) {
      event.preventDefault();
      const index = active ? available.indexOf(active) : 0;
      const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + available.length) % available.length;
      setActiveId(available[next].action.id);
    }
  }

  return <dialog ref={dialog} className="catena-overlay catena-command-palette" aria-labelledby="catena-commands-title"
    onCancel={(event) => { event.preventDefault(); run('ui.closeOverlay'); }}>
    <div className="catena-overlay-header">
      <h2 id="catena-commands-title">命令面板</h2>
      <button aria-label="关闭命令面板" onClick={() => run('ui.closeOverlay')}><X size={18} /></button>
    </div>
    <div className="catena-command-search">
      <Search size={18} aria-hidden="true" />
      <input ref={input} role="combobox" aria-label="搜索命令" aria-autocomplete="list" aria-expanded="true"
        aria-controls={listId} aria-activedescendant={currentOptionId} placeholder="搜索中文名称或命令 ID"
        value={query} onChange={(event) => { setActiveId(null); setQuery(event.target.value); }} onKeyDown={navigate} />
    </div>
    <div className="catena-command-results" role="listbox" id={listId} aria-label="命令结果">
      {!searching && groups.map((group) => <div key={group.label} className="catena-command-group" role="presentation">
        <div className="catena-command-group-label" role="presentation">{group.label}</div>
        {group.items.map(({ action, enabled }) => <div key={action.id} id={optionId(action.id)} role="option"
          aria-selected={active?.action.id === action.id} aria-disabled={!enabled}
          onPointerDown={(event) => event.preventDefault()} onPointerMove={() => { if (enabled) setActiveId(action.id); }}
          onClick={() => choose(action.id)}>
          <div><strong>{action.label}</strong><small>{action.id}</small></div>
          {action.shortcut && <kbd>{action.shortcut}</kbd>}
        </div>)}
      </div>)}
      {searching && visible.map(({ action, enabled }) => <div key={action.id} id={optionId(action.id)} role="option"
        aria-selected={active?.action.id === action.id} aria-disabled={!enabled}
        onPointerDown={(event) => event.preventDefault()} onPointerMove={() => { if (enabled) setActiveId(action.id); }}
        onClick={() => choose(action.id)}>
        <div><strong>{action.label}</strong><small>{action.id}</small></div>
        {action.shortcut && <kbd>{action.shortcut}</kbd>}
      </div>)}
    </div>
    {!results.length && <p className="catena-command-empty" role="status">没有匹配的命令。</p>}
    <footer><kbd>↑ ↓</kbd> 选择 <kbd>Enter</kbd> 执行 <kbd>Esc</kbd> 关闭</footer>
  </dialog>;
}
