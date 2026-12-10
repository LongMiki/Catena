import { useState } from 'react';
import { getProjectableCardIds } from '../../engines/selection';
import { useCatenaStore } from '../../store/useCatenaStore';
import { CARD_KINDS, getAllBlocks, getCardDisplayTitle, getCurrentRevision, getLiveCard,
  RELATION_LABELS, type Card, type RelationType } from '../../types/schema';
import { DraftField as TextField } from '../report/DraftField';
import { ReportBlockFields, SectionTitleField } from '../report/ReportBlockFields';
import { CardImage } from '../workspace/cardMedia';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';
import { ProjectionPanel } from './ProjectionPanel';
import { TracePeekPanel } from './TracePeekPanel';
import { UsedPeekPanel } from './UsedPeekPanel';

export type InspectorPeek = { kind: 'trace' | 'used'; id: string } | { kind: 'projection' };

import {rules,resolveFormat} from '../../engines/content';
function CardFields({ card, run }: { card: Card; run: WorkspaceDispatch }) {
  const revision = getCurrentRevision(card);
  const [upload, setUpload] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const update = (change: { title?: string; body?: string; source?: string }) =>
    run('card.update', { cardId: card.id, ...change });
  return <>
    <p className="canvas-muted">{CARD_KINDS[card.kind].label} · {card.rev.length} 个修订</p>
    <TextField label="标题" testId="inspector-card-title" value={card.title} onCommit={(title) => update({ title })} />
    {card.kind !== 'heading' && <>
      <label>显示方式<select aria-label="显示方式" value={card.displayFormat??'auto'} onChange={e=>run('card.format',{cardId:card.id,value:e.target.value})}>
        <option value="auto">自动 · {rules[resolveFormat(revision?.body??'')].label}</option>
        {Object.entries(rules).map(([key,r])=><option key={key} value={key}>{r.label}</option>)}
      </select></label>
      <TextField label="正文" testId="inspector-card-body" value={revision?.body ?? ''} multiline onCommit={(body) => update({ body })} />
      <TextField label="来源定位" testId="inspector-card-source" value={revision?.source ?? ''} onCommit={(source) => update({ source })} />
      <CardImage asset={revision?.asset} />
      {revision?.asset && <p className="canvas-muted">{revision.asset.name} · {Math.ceil(revision.asset.size / 1024)} KB</p>}
      <label>上传图片或附件<input aria-label="上传图片或附件" data-testid="inspector-card-upload" type="file" disabled={upload.busy} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file) return;
        setUpload({ busy: true, error: null });
        run('asset.attach', { cardId: card.id, file, onUpload: (error) => setUpload({ busy: false, error }) });
      }} /></label>
      {upload.busy && <p role="status">正在保存附件…</p>}
      {upload.error && <p role="alert" className="catena-reference-missing">{upload.error}</p>}
    </>}
  </>;
}

/**
 * Multi-selection: show "multiple values" instead of silently pretending the
 * first card is representative, and apply a change to the whole selection.
 */
function MixedFields({ cards, run }: { cards: Card[]; run: WorkspaceDispatch }) {
  const widths = new Set(cards.map((card) => Math.round(card.w)));
  const formats = new Set(cards.map((card) => card.displayFormat ?? 'auto'));
  return <>
    <p className="canvas-muted">已选 {cards.length} 张卡片 · 修改会同时应用</p>
    <TextField label="卡宽（画布单位）" value={widths.size === 1 ? String([...widths][0]) : ''}
      placeholder="多个值" onCommit={(value) => {
        if (!value.trim()) return;
        run('card.width', { value });
      }} />
    <label>显示方式<select aria-label="显示方式" value={formats.size === 1 ? [...formats][0] : 'mixed'}
      onChange={(event) => {
        const value = event.target.value;
        if (value === 'mixed') return;
        run('card.format', { cardIds: cards.map((card) => card.id), value });
      }}>
      <option disabled value="mixed">多个值</option>
      <option value="auto">自动</option>
      {Object.entries(rules).map(([key, rule]) => <option key={key} value={key}>{rule.label}</option>)}
    </select></label>
  </>;
}

export function RightInspector({ run, peek }: { run: WorkspaceDispatch; peek?: InspectorPeek | null }) {
  const { project, selection, mode } = useCatenaStore();
  const edge = selection.kind === 'edge' ? project.relations.find((item) => item.id === selection.edgeId) : undefined;
  const block = selection.kind === 'block' ? getAllBlocks(project).find((item) => item.id === selection.blockId) : undefined;
  const cards = selection.kind === 'cards' ? selection.cardIds.map((id) => getLiveCard(project, id)).filter((card) => card !== null) : [];
  const card = cards.length === 1 ? cards[0] : undefined;
  const projectable = getProjectableCardIds(project, selection);
  const activePeek = peek && cards.length && (peek.kind === 'projection' || cards.some((item) => item.id === peek.id)) ? peek : null;
  const title = activePeek?.kind === 'trace' ? '出处回查' : activePeek?.kind === 'used' ? '引用去向'
    : activePeek?.kind === 'projection' ? '同源表达预览' : edge ? '关系属性' : cards.length ? '卡片属性'
      : block ? '表达块属性' : mode === 'report' ? 'Aurea 文档属性' : '画布总览';

  return <aside className="canvas-inspector catena-right-inspector" aria-label={title} data-testid="workspace-inspector"
    data-card-id={card?.id} data-edge-id={edge?.id} data-block-id={block?.id}>
    {(activePeek || edge) && <button className="canvas-close" aria-label="关闭属性栏" onClick={() => run('ui.escape')}>×</button>}
    {activePeek?.kind === 'trace' ? <TracePeekPanel project={project} cardId={activePeek.id} run={run} />
      : activePeek?.kind === 'used' ? <UsedPeekPanel project={project} cardId={activePeek.id} run={run} />
      : activePeek?.kind === 'projection' ? <ProjectionPanel project={project} cardIds={projectable} run={run} />
      : <>
        <h2>{title}</h2>
        {edge ? <>
          <p>{getCardDisplayTitle(getLiveCard(project, edge.from))} → {getCardDisplayTitle(getLiveCard(project, edge.to))}</p>
          <label>关系类型<select aria-label="关系类型" data-testid="inspector-edge-type" value={edge.type} onChange={(event) =>
            run('relation.type', { edgeId: edge.id, relationType: event.target.value as RelationType })}>
            {Object.entries(RELATION_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <TextField key={edge.id} label="备注" value={edge.note} multiline
            onCommit={(value) => run('relation.note', { edgeId: edge.id, value })} />
          <button onClick={() => run('relation.flip', { edgeId: edge.id })}>交换方向</button>
        </> : cards.length ? <>
          {card ? <CardFields key={card.id} card={card} run={run} /> : <MixedFields cards={cards} run={run} />}
          <details><summary>布局与分组</summary>
            {card && !card.locked && <TextField label="卡宽（画布单位）" value={String(card.w)} onCommit={value => run('card.width',{cardId:card.id,value})} />}
            <button onClick={() => run('card.lock')}>{cards.every(c=>c.locked) ? '解锁位置' : '锁定位置'}</button>
            <label title="也可按住 Alt 拖入画布分组">所属分组<select value={cards.every(c=>c.group===cards[0].group) ? cards[0].group ?? '' : 'mixed'} onChange={e=>run('group.assign',{groupId:e.target.value})}>
              <option disabled value="mixed">多个分组</option><option value="">未分组</option>{project.groups.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select></label>
            {card?.group && <TextField label="分组名称" value={project.groups.find(g=>g.id===card.group)?.title ?? ''} onCommit={value=>run('group.rename',{groupId:card.group!,value})}/>}
            <div className="catena-inspector-actions">{['置顶','置底','前移一层','后移一层'].map((label,i)=><button key={label} onClick={()=>run('layer.'+['front','back','up','down'][i])}>{label}</button>)}</div>
            {cards.length >= 2 && <div className="catena-inspector-actions">{['左对齐','右对齐','顶对齐','底对齐','水平居中','垂直居中','横向等距','纵向等距'].map((label,i)=><button key={label} disabled={cards.some(c=>c.locked) || (i>=6 && cards.length<3)} onClick={()=>run('arrange.'+['left','right','top','bottom','centerX','centerY','spaceX','spaceY'][i])}>{label}</button>)}</div>}
          </details>
          <div className="catena-inspector-actions">
            {card && card.kind !== 'heading' && <>
              <button onClick={() => run('card.trace', { cardId: card.id })}>出处回查</button>
              <button onClick={() => run('card.used', { cardId: card.id })}>引用去向</button>
            </>}
            {projectable.length > 0 && <button data-testid="projection-open" onClick={() => run('projection.open')}>转换表达</button>}
            <button data-testid="card-toggle-private" onClick={() => run('card.togglePrivate')}>{cards.every((item) => item.private) ? '取消私人' : '标为私人'}</button>
            <button onClick={() => run('card.archive')}>归档所选卡片</button>
          </div>
        </> : block ? <div key={block.id}>
          <ReportBlockFields block={block} project={project} run={run} />
        </div> : mode === 'report' ? <>
          <TextField label="文档标题" value={project.report.title} onCommit={(value) => run('report.field', { reportField: 'title', value })} />
          <TextField label="导语" value={project.report.intro} multiline onCommit={(value) => run('report.field', { reportField: 'intro', value })} />
          {project.report.sections.map((section) => <SectionTitleField key={section.id} section={section} run={run} />)}
        </> : <dl className="catena-overview">
          <dt>现用卡片</dt><dd>{project.cards.filter((item) => !item.archived).length}</dd>
          <dt>分组</dt><dd>{project.groups.length}</dd>
          <dt>语义关系</dt><dd>{project.relations.length}</dd>
          <dt>已归档</dt><dd>{project.cards.filter((item) => item.archived).length}</dd>
        </dl>}
      </>}
  </aside>;
}
