import { useState } from 'react';
import { AlignLeft, Columns2, GitBranch, Image as ImageIcon, type LucideIcon } from 'lucide-react';
import { BLOCK_LABELS, type BlockKind, type Project } from '../../types/schema';
import { LiveBlockPreview } from '../report/LiveBlockPreview';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';

const KIND_META: Record<BlockKind, { icon: LucideIcon; hint: string }> = {
  reading: { icon: AlignLeft, hint: '把卡片正文作为一段可读文字，不改写原文。' },
  image: { icon: ImageIcon, hint: '卡片配图或研究图，左侧图、右侧说明。' },
  evidence: { icon: GitBranch, hint: '研究判断居中，来源 / 支持 / 反驳分列展开。' },
  compare: { icon: Columns2, hint: '两张方案并排，共用评价准则与决定理由。' }
};

export function ProjectionPanel({ project, cardIds, drawingIds, run }: { project: Project; cardIds: string[]; drawingIds?:string[]; run: WorkspaceDispatch }) {
  const [kind, setKind] = useState<BlockKind>(drawingIds?.length?'image':'reading');
  const refs=drawingIds?cardIds.filter(id=>project.cards.some(c=>c.id===id&&!c.private&&!c.archived&&c.kind!=='heading')):cardIds;
  const [target, setTarget] = useState('');
  const sectionId = project.report.sections.some((item) => item.id === target) ? target : project.report.sections[0]?.id;
  const section = project.report.sections.find((item) => item.id === sectionId);
  const repeated=section?.blocks.filter(b=>b.refs.some(id=>refs.includes(id))).length??0;
  const valid = Boolean(sectionId && cardIds.length && (kind !== 'compare' || cardIds.length === 2));
  const meta = KIND_META[kind];
  const KindIcon = meta.icon;
  const privateCount = cardIds.filter((id) => project.cards.find((card) => card.id === id)?.private).length;
  return <>
    <h2>同源表达预览</h2>
    <p className="inspector-meta">
      {refs.length} 张卡片{drawingIds?.length ? ` · ${drawingIds.length} 个图形` : ''} → {section?.title ?? '没有可加入的章节'}
    </p>

    <section className="inspector-group">
      <h3>表达方式</h3>
      <div className="inspector-fields">
        <select disabled={Boolean(drawingIds)} aria-label="表达类型" data-testid="projection-kind" value={kind} onChange={(event) => setKind(event.target.value as BlockKind)}>
          {Object.entries(BLOCK_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <p className="projection-hint"><KindIcon size={13} aria-hidden="true" />{meta.hint}</p>
      </div>
    </section>

    <section className="inspector-group">
      <h3>目标章节</h3>
      <div className="inspector-fields">
        <select aria-label="目标章节" data-testid="projection-section" value={sectionId ?? ''} onChange={(event) => setTarget(event.target.value)}>
          {project.report.sections.map((item) => <option key={item.id} value={item.id}>{item.title || '未命名章节'}</option>)}
        </select>
      </div>
    </section>

    <section className="inspector-group">
      <h3>读者将看到</h3>
      <div className="projection-preview">
        {kind === 'compare' && cardIds.length !== 2
          ? <p className="projection-blocked">双方案比较需要恰好两张材料卡片。</p>
          : <LiveBlockPreview project={project} block={{ id: 'preview', kind, refs, drawingRefs:drawingIds, caption: '' }} />}
      </div>
      {privateCount > 0 && <p className="projection-warning" role="status">
        {drawingIds ? '已排除私人材料及指向它们的箭头。' : `包含 ${privateCount} 张私人卡片，发布前需移除这些引用。`}
      </p>}
      {!sectionId && <p className="projection-warning">当前成果没有可加入的章节。</p>}
    </section>

    {repeated>0&&<p className="reference-note" role="status">本章已有 {repeated} 个表达块引用所选材料。再次加入会新增表达块，原卡更新会同步到各处。</p>}
    <div className="projection-actions">
      <button className="projection-add" data-testid="projection-add" disabled={!valid || !refs.length}
        onClick={() => run('projection.add', { cardIds:refs, sectionId, kind })}>加入章节</button>
      <small>加入后仍可在右侧属性栏调整说明与引用。</small>
    </div>
  </>;
}
