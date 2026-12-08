import { useState } from 'react';
import { BLOCK_LABELS, type BlockKind, type Project } from '../../types/schema';
import { LiveBlockPreview } from '../report/LiveBlockPreview';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';

export function ProjectionPanel({ project, cardIds, drawingIds, run }: { project: Project; cardIds: string[]; drawingIds?:string[]; run: WorkspaceDispatch }) {
  const [kind, setKind] = useState<BlockKind>(drawingIds?.length?'image':'reading');
  const refs=drawingIds?cardIds.filter(id=>project.cards.some(c=>c.id===id&&!c.private&&!c.archived&&c.kind!=='heading')):cardIds;
  const [target, setTarget] = useState('');
  const sectionId = project.report.sections.some((item) => item.id === target) ? target : project.report.sections[0]?.id;
  const valid = Boolean(sectionId && cardIds.length && (kind !== 'compare' || cardIds.length === 2));
  return <>
    <h2>同源表达预览</h2>
    <label>表达类型<select disabled={Boolean(drawingIds)} aria-label="表达类型" data-testid="projection-kind" value={kind} onChange={(event) => setKind(event.target.value as BlockKind)}>
      {Object.entries(BLOCK_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label>目标章节<select aria-label="目标章节" data-testid="projection-section" value={sectionId ?? ''} onChange={(event) => setTarget(event.target.value)}>
      {project.report.sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
    </select></label>
    {kind === 'compare' && cardIds.length !== 2 ? <p>双方案比较需要恰好两张材料卡片。</p> :
      <LiveBlockPreview project={project} block={{ id: 'preview', kind, refs, drawingRefs:drawingIds, caption: '' }} />}
    {cardIds.some((id) => project.cards.find((card) => card.id === id)?.private) &&
      <p className="canvas-drift">{drawingIds?'已排除私人材料及指向它们的箭头。':'包含私人卡片。发布前需移除这些引用。'}</p>}
    {!sectionId && <p>当前成果没有可加入的章节。</p>}
    <button data-testid="projection-add" disabled={!valid||!refs.length} onClick={() => run('projection.add', { cardIds:refs, sectionId, kind })}>加入章节</button>
  </>;
}
