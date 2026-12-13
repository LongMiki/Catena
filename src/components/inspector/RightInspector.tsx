import {evidenceReview} from '../../engines/research';
import {ResearchAssistant} from './ResearchAssistant';
import { useEffect, useState, type ReactNode } from 'react';
import { Archive, ArrowLeftRight, ArrowRightLeft, ArrowUpRight, CornerUpLeft, Lock, LockOpen, Trash2 } from 'lucide-react';
import { getProjectableCardIds } from '../../engines/selection';
import { useCatenaStore } from '../../store/useCatenaStore';
import { BLOCK_LABELS, CARD_KINDS, CANVAS_PRESETS, DEFAULT_CANVAS_SETTINGS, getAllBlocks, getCardDisplayTitle, getCurrentRevision, getLiveCard,
  RELATION_LABELS, type Card, type RelationType } from '../../types/schema';
import { DraftField as TextField } from '../report/DraftField';
import { ReportBlockFields, SectionTitleField } from '../report/ReportBlockFields';
import { CardImage } from '../workspace/cardMedia';
import { FileButton } from '../workspace/FileButton';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';
import { ProjectionPanel } from './ProjectionPanel';
import { TracePeekPanel } from './TracePeekPanel';
import { UsedPeekPanel } from './UsedPeekPanel';

export type InspectorPeek = { kind: 'trace' | 'used'; id: string } | { kind: 'projection' };

import {rules,resolveFormat} from '../../engines/content';

/** One labelled band of fields; keeps every inspector on the same rhythm. */
function Group({ label, children }: { label: string; children: ReactNode }) {
  return <section className="inspector-group">
    <h3>{label}</h3>
    <div className="inspector-fields">{children}</div>
  </section>;
}

function CardFields({ card, run }: { card: Card; run: WorkspaceDispatch }) {
  const revision = getCurrentRevision(card);
  const [upload, setUpload] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const update = (change: { title?: string; body?: string; source?: string }) =>
    run('card.update', { cardId: card.id, ...change });
  return <>
    <Group label="卡片">
      <TextField label="标题" testId="inspector-card-title" value={card.title} onCommit={(title) => update({ title })} />
    </Group>
    {card.kind !== 'heading' && <>
      <Group label="内容">
        <label>显示方式<select aria-label="显示方式" value={card.displayFormat ?? 'auto'} onChange={e => run('card.format', { cardId: card.id, value: e.target.value })}>
          <option value="auto">自动 · {rules[resolveFormat(revision?.body ?? '')].label}</option>
          {Object.entries(rules).map(([key, r]) => <option key={key} value={key}>{r.label}</option>)}
        </select></label>
        <TextField label="正文" testId="inspector-card-body" value={revision?.body ?? ''} multiline onCommit={(body) => update({ body })} />
        <TextField label="来源定位" testId="inspector-card-source" value={revision?.source ?? ''} onCommit={(source) => update({ source })} />
      </Group>
      <Group label="资源">
        <CardImage asset={revision?.asset} />
        {revision?.asset && <p className="canvas-muted">{revision.asset.name} · {Math.ceil(revision.asset.size / 1024)} KB</p>}
        <FileButton label="上传图片或附件" testId="inspector-card-upload" disabled={upload.busy}
          fileName={upload.busy ? '正在保存…' : undefined}
          onFile={(file) => {
            setUpload({ busy: true, error: null });
            run('asset.attach', { cardId: card.id, file, onUpload: (error) => setUpload({ busy: false, error }) });
          }} />
        {upload.error && <p role="alert" className="catena-reference-missing">{upload.error}</p>}
      </Group>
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
  return <Group label="多选">
    <p className="inspector-hint">已选 {cards.length} 张卡片 · 修改会同时应用</p>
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
  </Group>;
}

export function RightInspector({ run, peek }: { run: WorkspaceDispatch; peek?: InspectorPeek | null }) {
  const { project, selection, mode } = useCatenaStore();
  const settings = project.canvas ?? DEFAULT_CANVAS_SETTINGS;
  const edge = selection.kind === 'edge' ? project.relations.find((item) => item.id === selection.edgeId) : undefined;
  const block = selection.kind === 'block' ? getAllBlocks(project).find((item) => item.id === selection.blockId) : undefined;
  const [assistant,openAssistant]=useState(false);
  const cards = selection.kind === 'cards' ? selection.cardIds.map((id) => getLiveCard(project, id)).filter((card) => card !== null) : [];
  const card = cards.length === 1 ? cards[0] : undefined;
  const affected=card?project.report.sections.filter(section=>section.blocks.some(b=>b.refs.includes(card.id))):[];
  const evidence=card?evidenceReview(project,[card.id])[0]:undefined;
  const downstream=card?project.relations.filter(r=>r.type==='derived_from'&&r.to===card.id&&project.cards.some(c=>c.id===r.from&&!c.archived)): [];
  const uses=card?getAllBlocks(project).filter(b=>b.refs.includes(card.id)).length:0;
  const projectable = getProjectableCardIds(project, selection);
  const activePeek = peek && cards.length && (peek.kind === 'projection' || cards.some((item) => item.id === peek.id)) ? peek : null;
  const title = activePeek?.kind === 'trace' ? '出处回查' : activePeek?.kind === 'used' ? '引用去向'
    : activePeek?.kind === 'projection' ? '同源表达预览' : edge ? '关系属性' : cards.length ? '卡片属性'
      : block ? '表达块属性' : mode === 'report' ? 'Aurea 文档属性' : '画布总览';
  const meta = edge ? `${getCardDisplayTitle(getLiveCard(project, edge.from))} → ${getCardDisplayTitle(getLiveCard(project, edge.to))}`
    : cards.length ? (card ? `${CARD_KINDS[card.kind].label} · ${card.rev.length} 个修订` : `${cards.length} 张卡片`)
      : block ? `${BLOCK_LABELS[block.kind]} · ${block.refs.length} 个引用`
        : mode === 'report' ? `${project.report.sections.length} 个章节` : null;

  if (activePeek) {
    return <aside className="canvas-inspector catena-right-inspector inspector-shell is-peek" aria-label={title} data-testid="workspace-inspector">
      <button className="canvas-close" aria-label="关闭属性栏" onClick={() => run('ui.escape')}>×</button>
      <div className="inspector-body">
        {activePeek.kind === 'trace' ? <TracePeekPanel project={project} cardId={activePeek.id} run={run} />
          : activePeek.kind === 'used' ? <UsedPeekPanel project={project} cardId={activePeek.id} run={run} />
            : <ProjectionPanel project={project} cardIds={projectable} run={run} />}
      </div>
    </aside>;
  }

  return <aside className="canvas-inspector catena-right-inspector inspector-shell" aria-label={title} data-testid="workspace-inspector"
    data-card-id={card?.id} data-edge-id={edge?.id} data-block-id={block?.id}>
    <header className="inspector-head">
      <div>
        <h2>{title}</h2>
        {meta && <p className="inspector-meta">{meta}</p>}
        {card&&card.kind!=='heading'&&<button className="impact-link" onClick={()=>run('card.used',{cardId:card.id})}>
          {uses?'正文同步至 '+uses+' 个表达块':'尚未加入成果'} ↗
          {affected.length>0&&<small className="affected-chapters">涉及章节 · {affected.slice(0,2).map(s=>s.title).join('、')}{affected.length>2?' 等 '+affected.length+' 章':''}</small>}
        </button>}
      </div>
      {edge && <button className="canvas-close" aria-label="关闭属性栏" onClick={() => run('ui.escape')}>×</button>}
    </header>

    <div className="inspector-body">
      {edge ? <>
        <Group label="关系">
          <label>关系类型<select aria-label="关系类型" data-testid="inspector-edge-type" value={edge.type} onChange={(event) =>
            run('relation.type', { edgeId: edge.id, relationType: event.target.value as RelationType })}>
            {Object.entries(RELATION_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <TextField key={edge.id} label="备注" value={edge.note} multiline
            onCommit={(value) => run('relation.note', { edgeId: edge.id, value })} />
        </Group>
        <div className="inspector-actions">
          <button onClick={() => run('relation.flip', { edgeId: edge.id })}><ArrowLeftRight size={13} aria-hidden="true" />交换方向</button>
          <button className="is-danger" onClick={() => run('selection.delete')}><Trash2 size={13} aria-hidden="true" />移除关系</button>
        </div>
      </> : cards.length ? <>
        {card&&evidence&&evidence.rows.length>0&&<details key={'evidence'+card.id} className="evidence-check">
          <summary>依据核对 · {evidence.rows.length} 条{evidence.rows.some(row=>row.drift)?' · 有来源更新':''}{evidence.rows.some(row=>row.type==='challenges')?' · 有质疑':''}</summary>
          <p>{evidence.assessment}。仅列出可用的非私人材料。</p>
          {evidence.rows.map((row,i)=><button key={i} onClick={()=>run('card.reveal',{cardId:row.id})}>
            <b>{row.type==='derived_from'?'来源':row.type==='supports'?'支持':'质疑'}</b>{row.title} ↗
          </button>)}
          {evidence.rows.some(row=>row.drift)&&<button onClick={()=>run('card.trace',{cardId:card.id})}>核对当时修订</button>}
        </details>}
        {card&&downstream.length>0&&<details key={'derived'+card.id} className="evidence-check">
          <summary>此卡派生出 {downstream.length} 张卡片</summary>
          <p>修改原文会保留它们当时的引用。派生结论需手动复核。</p>
          {downstream.map(r=><button key={r.id} onClick={()=>run('card.reveal',{cardId:r.from})}>
            {r.based!==card.current?'待核对 · ':''}{project.cards.find(c=>c.id===r.from)?.title||'未命名卡片'} ↗
          </button>)}
        </details>}
        {card ? <CardFields key={card.id} card={card} run={run} /> : <MixedFields cards={cards} run={run} />}
        <details className="inspector-details">
          <summary>布局与分组</summary>
          <div className="inspector-fields">
            {card && !card.locked && <TextField label="卡宽（画布单位）" value={String(card.w)} onCommit={value => run('card.width', { cardId: card.id, value })} />}
            <button onClick={() => run('card.lock')}>{cards.every(c => c.locked) ? '解锁位置' : '锁定位置'}</button>
            <label title="也可按住 Alt 拖入画布分组">所属分组<select value={cards.every(c => c.group === cards[0].group) ? cards[0].group ?? '' : 'mixed'} onChange={e => run('group.assign', { groupId: e.target.value })}>
              <option disabled value="mixed">多个分组</option><option value="">未分组</option>{project.groups.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select></label>
            {card?.group && <TextField label="分组名称" value={project.groups.find(g => g.id === card.group)?.title ?? ''} onCommit={value => run('group.rename', { groupId: card.group!, value })} />}
          </div>
          <div className="inspector-actions">
            {['置顶', '置底', '前移一层', '后移一层'].map((label, i) => <button key={label} onClick={() => run('layer.' + ['front', 'back', 'up', 'down'][i])}>{label}</button>)}
          </div>
          {cards.length >= 2 && <div className="inspector-actions">
            {['左对齐', '右对齐', '顶对齐', '底对齐', '水平居中', '垂直居中', '横向等距', '纵向等距'].map((label, i) => <button key={label} disabled={cards.some(c => c.locked) || (i >= 6 && cards.length < 3)} onClick={() => run('arrange.' + ['left', 'right', 'top', 'bottom', 'centerX', 'centerY', 'spaceX', 'spaceY'][i])}>{label}</button>)}
          </div>}
        </details>
        <div className="inspector-actions">
          {card && card.kind !== 'heading' && <>
            <button onClick={() => run('card.trace', { cardId: card.id })}><CornerUpLeft size={13} aria-hidden="true" />出处回查</button>
            <button onClick={() => run('card.used', { cardId: card.id })}><ArrowUpRight size={13} aria-hidden="true" />引用去向</button>
          </>}
          {card?.aiDraft&&card.aiReviewedRevision!==card.current&&<button onClick={()=>run('ai.review',{cardId:card.id})}>已核对本次 AI 修订</button>}
          {cards.length>0&&<button disabled={cards.some(c=>c.private||c.archived||c.kind==='heading')} title="仅可选择非私人材料" onClick={()=>run('ai.open',{homeAction:()=>openAssistant(true)})}>研究助手</button>}
          {assistant&&<ResearchAssistant cards={cards} close={()=>openAssistant(false)}/>}
          {projectable.length > 0 && <button data-testid="projection-open" onClick={() => run('projection.open')}><ArrowRightLeft size={13} aria-hidden="true" />转换表达</button>}
          <button data-testid="card-toggle-private" onClick={() => run('card.togglePrivate')}>
            {cards.every((item) => item.private) ? <><LockOpen size={13} aria-hidden="true" />取消私人</> : <><Lock size={13} aria-hidden="true" />标为私人</>}
          </button>
          <button className="is-danger" onClick={() => run('card.archive')}><Archive size={13} aria-hidden="true" />归档所选卡片</button>
        </div>
      </> : block ? <div key={block.id} className="inspector-block">
        <ReportBlockFields block={block} project={project} run={run} />
      </div> : mode === 'report' ? <>
        <Group label="文档">
          <TextField label="文档标题" value={project.report.title} onCommit={(value) => run('report.field', { reportField: 'title', value })} />
          <TextField label="封面副标题" value={project.report.subtitle ?? ''} onCommit={(value) => run('report.field', { reportField: 'subtitle', value })} />
          <TextField label="作者署名" value={project.report.author ?? ''} onCommit={(value) => run('report.field', { reportField: 'author', value })} />
          <TextField label="导语" value={project.report.intro} multiline onCommit={(value) => run('report.field', { reportField: 'intro', value })} />
        </Group>
        <Group label="章节">
          {project.report.sections.map((section) => <SectionTitleField key={section.id} section={section} run={run} />)}
        </Group>
      </> : <>
        <Group label="统计">
          <dl className="catena-overview">
            <dt>现用卡片</dt><dd>{project.cards.filter((item) => !item.archived).length}</dd>
            <dt>分组</dt><dd>{project.groups.length}</dd>
            <dt>语义关系</dt><dd>{project.relations.length}</dd>
            <dt>已归档</dt><dd>{project.cards.filter((item) => item.archived).length}</dd>
          </dl>
        </Group>
        <Group label="画布外观">
          <button className="theme-toggle" onClick={()=>run('view.chrome')}>切换工作台明暗</button>
          <div className="canvas-bg-presets" role="group" aria-label="画布背景">
            {(Object.keys(CANVAS_PRESETS) as Array<keyof typeof CANVAS_PRESETS>).map((key) => (
              <button key={key} type="button" data-testid={`canvas-bg-${key}`}
                aria-label={`背景：${CANVAS_PRESETS[key].label}`} title={CANVAS_PRESETS[key].label}
                aria-pressed={settings.background === key} className="canvas-bg-swatch"
                style={{ background: CANVAS_PRESETS[key].color }}
                onClick={() => run('canvas.settings', { canvasSettings: { background: key } })} />
            ))}
            <label className="canvas-bg-custom" title="自定义背景">
              <input type="color" aria-label="自定义背景颜色" value={settings.custom}
                onChange={(event) => run('canvas.settings', { canvasSettings: { background: 'custom', custom: event.target.value } })} />
            </label>
            <HexColorField value={settings.custom}
              onCommit={(hex) => run('canvas.settings', { canvasSettings: { background: 'custom', custom: hex } })} />
          </div>
          <label>网格<select aria-label="网格样式" value={settings.grid}
            onChange={(event) => run('canvas.settings', { canvasSettings: { grid: event.target.value as 'dots' | 'grid' | 'none' } })}>
            <option value="dots">点阵</option><option value="grid">方格</option><option value="none">无</option>
          </select></label>
          <label>密度<select aria-label="网格密度" value={settings.density}
            onChange={(event) => run('canvas.settings', { canvasSettings: { density: Number(event.target.value) as 16 | 24 | 32 } })}>
            <option value={16}>16</option><option value={24}>24</option><option value={32}>32</option>
          </select></label>
        </Group>
        <p className="inspector-hint">选中卡片可编辑内容、出处与布局；选中连线可改关系。</p>
      </>}
    </div>
  </aside>;
}

function HexColorField({ value, onCommit }: { value: string; onCommit: (hex: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const hex = draft.trim().toUpperCase();
    if (/^#[0-9A-F]{6}$/.test(hex)) onCommit(hex);
    else setDraft(value);
  };
  return <input className="canvas-bg-hex" aria-label="自定义背景 HEX" spellCheck={false}
    value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit}
    onKeyDown={(event) => {
      if (event.key === 'Enter') event.currentTarget.blur();
      if (event.key === 'Escape') { setDraft(value); event.currentTarget.blur(); }
    }} />;
}
