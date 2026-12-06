import { useState } from 'react';
import { getCard, getCardDisplayTitle, getCurrentRevision, type Project, type ReportBlock } from '../../types/schema';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';

export function ReferencePicker({ project, block, run }: {
  project: Project;
  block: ReportBlock;
  run: WorkspaceDispatch;
}) {
  const [query, setQuery] = useState('');
  const [refs, setRefs] = useState(block.refs);
  const term = query.trim().toLocaleLowerCase();
  const existing = new Set(block.refs);
  const eligible = project.cards.filter((card) => !card.archived && card.kind !== 'heading');
  const canUse = new Set(eligible.map((card) => card.id));
  const candidates = [...new Set([...block.refs, ...refs, ...eligible.map((card) => card.id)])]
    .map((id) => ({ id, card: getCard(project, id) }))
    .filter(({ id, card }) => existing.has(id) || refs.includes(id) || !term ||
      [getCardDisplayTitle(card), getCurrentRevision(card)?.body].some((value) => value?.toLocaleLowerCase().includes(term)));
  const changed = refs.length !== block.refs.length || refs.some((id, index) => id !== block.refs[index]);
  const valid = refs.length > 0 && (block.kind !== 'compare' || refs.length === 2) &&
    refs.every((id) => canUse.has(id) || existing.has(id));
  return <details className="catena-reference-picker">
    <summary>调整引用对象</summary>
    <label>搜索可引用卡片<input placeholder="按标题或正文搜索" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    <div className="catena-reference-options">
      {candidates.map(({ id, card }) => <label key={id}>
        <input type="checkbox" checked={refs.includes(id)} onChange={(event) =>
          setRefs(event.target.checked ? [...refs, id] : refs.filter((ref) => ref !== id))} />
        <span>{card ? getCardDisplayTitle(card) : '缺失卡片'}{!canUse.has(id) ? ' · 引用已归档或缺失' : card?.private ? ' · 私人' : ''}</span>
      </label>)}
      {!candidates.length && <p>没有匹配的卡片。</p>}
    </div>
    {block.kind === 'compare' && <p className="canvas-muted">请选择恰好两张卡片，按所选顺序排列为 A 和 B。</p>}
    <button disabled={!changed || !valid}
      onClick={() => run('report.blockRefs', { blockId: block.id, cardIds: refs })}>应用引用</button>
  </details>;
}
