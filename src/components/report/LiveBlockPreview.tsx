import type { ReactNode } from 'react';
import {ResearchFigure} from './ResearchFigure';
import { getEvidenceRelations, isRevisionDrifted } from '../../engines/relations';
import { resolveCardReference } from '../../engines/references';
import { getCardDisplayTitle, getCurrentRevision, getLiveCard, RELATION_LABELS,
  type Card, type CardRevision, type Project, type ReportBlock } from '../../types/schema';
import { CardImage, SourceLocator } from '../workspace/cardMedia';
import { HoverPreview } from './HoverPreview';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';

type BlockProps = { project: Project; block: ReportBlock; run?: WorkspaceDispatch };

function SourceJump({ id, run }: { id: string; run?: WorkspaceDispatch }) {
  return run ? <button className="catena-original-card" onClick={event => {
    const blockId = event.currentTarget.closest('[data-block-id]')?.getAttribute('data-block-id');
    if (blockId) run('report.openBlock',{blockId});
    run('card.reveal', { cardId: id });
  }}>原卡</button> : null;
}

function CardText({ card, revision, run }: { card: Card; revision: CardRevision; run?: WorkspaceDispatch }) {
  return <div className="catena-reference-text">
    <div className="catena-reference-heading">
      <HoverPreview card={card} revision={revision}><strong>{getCardDisplayTitle(card)}</strong></HoverPreview>
      {card.private && <small className="catena-private-label">私人</small>}
      <SourceJump id={card.id} run={run} />
    </div>
    {revision.body && <p>{revision.body}</p>}
    <SourceLocator value={revision.source} />
  </div>;
}

function References({ project, block, render }: BlockProps & {
  render: (card: Card, revision: CardRevision, index: number) => ReactNode;
}) {
  return <div className="catena-live-references">
    {block.refs.map((id, index) => {
      const { card, revision } = resolveCardReference(project, id);
      return <div key={id} className="catena-live-reference">
        {card && revision ? render(card, revision, index) :
          <p className="catena-reference-missing">引用已归档或缺失</p>}
      </div>;
    })}
    {!block.refs.length && <p className="catena-reference-missing">尚无引用</p>}
  </div>;
}

export function ReadingBlock({ project, block, run }: BlockProps) {
  return <References project={project} block={block}
    render={(card, revision) => <CardText card={card} revision={revision} run={run} />} />;
}

export function ImageBlock({ project, block, run }: BlockProps) {
  return <>{block.drawingRefs?.length ? <><ResearchFigure project={project} block={block}/>{run && <button onClick={()=>run('figure.reveal',{blockId:block.id})}>定位研究图来源</button>}</>:null}<References project={project} block={block} render={(card, revision) =>
    <div className="catena-image-layout">
      <CardImage asset={revision.asset} fallback={block.drawingRefs?.length?null:<div className="catena-image-empty">暂无可预览图片</div>} />
      <CardText card={card} revision={revision} run={run} />
    </div>} /></>;
}

const branchTypes = ['derived_from', 'supports', 'challenges'] as const;

export function EvidenceBlock({ project, block, run }: BlockProps) {
  const relations = getEvidenceRelations(project, block.refs);
  return <div className="catena-evidence-map">
    <div className="catena-evidence-hub">
      <strong className="catena-map-label">研究判断</strong>
      <ReadingBlock project={project} block={block} run={run} />
    </div>
    <div className="catena-evidence-branches" aria-label="关联证据">
      {branchTypes.map((type) => {
        const branches = relations.filter((relation) => relation.type === type);
        if (!branches.length) return null;
        return <section key={type} className={`catena-evidence-branch branch-${type}`}>
          <h4>{RELATION_LABELS[type]}</h4>
          {branches.map((relation) => {
            const id = type === 'derived_from' ? relation.to : relation.from;
            const card = getLiveCard(project, id);
            const revision = type === 'derived_from'
              ? card?.rev.find((item) => item.id === relation.based)
              : getCurrentRevision(card);
            return <div className="catena-evidence-entry" key={relation.id}>
              <details>
                <summary>{card ? getCardDisplayTitle(card) : '依据已归档或缺失'}</summary>
                {card && revision ? <>
                  {type === 'derived_from' && <small className="canvas-muted">锚定修订</small>}
                  <CardImage asset={revision.asset} />
                  <p>{revision.body}</p>
                  <SourceLocator value={revision.source} />
                </> : <p className="catena-reference-missing">{card ? '原始修订缺失' : '引用已归档或缺失'}</p>}
                {relation.note && <p className="canvas-muted">{relation.note}</p>}
              </details>
              {isRevisionDrifted(project, relation) && <small className="canvas-drift">源卡已更新</small>}
              {card && <SourceJump id={id} run={run} />}
            </div>;
          })}
        </section>;
      })}
      {!relations.length && <p className="canvas-muted">暂无关联依据</p>}
    </div>
  </div>;
}

export function CompareBlock({ project, block, run }: BlockProps) {
  const choice = block.choice && block.refs.includes(block.choice) && getLiveCard(project, block.choice) ? block.choice : null;
  return <>
    <p className="catena-compare-criterion"><strong>共同评价准则</strong> · {block.criterion || '待填写'}</p>
    <References project={project} block={block} render={(card, revision, index) => {
      const selected = choice === card.id;
      const note = block.optionNotes && Object.hasOwn(block.optionNotes, card.id) ? block.optionNotes[card.id] : '';
      return <div className={`catena-option${selected ? ' is-chosen' : ''}`}>
        <div className="catena-option-status">方案 {index === 0 ? 'A' : 'B'} · {choice ? (selected ? '暂定选中' : '未选') : '待定'}</div>
        <CardImage asset={revision.asset} />
        <CardText card={card} revision={revision} run={run} />
        <p className="catena-option-note"><strong>方案评价</strong> · {note || '待填写'}</p>
      </div>;
    }} />
    <p className="catena-compare-reason"><strong>决定理由</strong> · {block.reason || '待填写'}</p>
  </>;
}

const renderers = { reading: ReadingBlock, image: ImageBlock, evidence: EvidenceBlock, compare: CompareBlock };

export function LiveBlockPreview({ project, block, run, captionEditor }: BlockProps & { captionEditor?: ReactNode }) {
  const RenderBlock = renderers[block.kind];
  return <div className={`catena-live-block block-${block.kind}`}>
    {block.heading && <h3>{block.heading}</h3>}
    <RenderBlock project={project} block={block} run={run} />
    {captionEditor ?? (block.caption && <p className="canvas-muted catena-caption">{block.caption}</p>)}
  </div>;
}
