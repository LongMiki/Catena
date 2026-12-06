import { useState } from 'react';
import { BLOCK_LABELS, type BlockKind, type Project } from '../../types/schema';
import { LiveBlockPreview } from '../report/LiveBlockPreview';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';

export function ProjectionPanel({ project, cardIds, run }: { project: Project; cardIds: string[]; run: WorkspaceDispatch }) {
  const [kind, setKind] = useState<BlockKind>('reading');
  const [target, setTarget] = useState('');
  const sectionId = project.report.sections.some((item) => item.id === target) ? target : project.report.sections[0]?.id;
  const valid = Boolean(sectionId && cardIds.length && (kind !== 'compare' || cardIds.length === 2));
  return <>
    <h2>同源表达预览</h2>
    <label>表达类型<select aria-label="表达类型" data-testid="projection-kind" value={kind} onChange={(event) => setKind(event.target.value as BlockKind)}>
      {Object.entries(BLOCK_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label>目标章节<select aria-label="目标章节" data-testid="projection-section" value={sectionId ?? ''} onChange={(event) => setTarget(event.target.value)}>
      {project.report.sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
    </select></label>
    {kind === 'compare' && cardIds.length !== 2 ? <p>双方案比较需要恰好两张材料卡片。</p> :
      <LiveBlockPreview project={project} block={{ id: 'preview', kind, refs: cardIds, caption: '' }} />}
    {cardIds.some((id) => project.cards.find((card) => card.id === id)?.private) &&
      <p className="canvas-drift">包含私人卡片。发布前需移除这些引用。</p>}
    {!sectionId && <p>当前成果没有可加入的章节。</p>}
    <button data-testid="projection-add" disabled={!valid} onClick={() => run('projection.add', { cardIds, sectionId, kind })}>加入章节</button>
  </>;
}
