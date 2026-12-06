import { useRef } from 'react';
import { getEvidenceRelations } from '../../engines/relations';
import { getCard, getCardDisplayTitle, getLiveCard, BLOCK_LABELS } from '../../types/schema';
import { useCatenaStore } from '../../store/useCatenaStore';
import { useModalFocus } from '../overlays/useModalFocus';
import { runWorkspaceAction as run } from '../workspace/workspaceActions';

export function ArchiveCardsModal() {
  const { project, archiveRequest } = useCatenaStore();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useModalFocus(dialog, cancel);
  const ids = new Set(archiveRequest?.projectId === project.id
    ? archiveRequest.cardIds.filter((id) => getLiveCard(project, id))
    : []);
  const includesEdge = (edge: { from: string; to: string }) => ids.has(edge.from) || ids.has(edge.to);
  const blocks = project.report.sections.flatMap((section) => section.blocks.flatMap((block) => {
    const direct = block.refs.some((id) => ids.has(id));
    const evidence = block.kind === 'evidence' && getEvidenceRelations(project, block.refs).some(includesEdge);
    return direct || evidence ? [{ section, block, direct }] : [];
  }));
  const provenance = project.relations.filter((edge) => edge.type === 'derived_from' && includesEdge(edge));

  return <dialog ref={dialog} className="catena-project-dialog" aria-labelledby="catena-archive-title"
    data-testid="archive-confirmation" onCancel={(event) => { event.preventDefault(); run('card.archiveCancel'); }}>
    <div className="catena-dialog-header"><h2 id="catena-archive-title">归档 {ids.size} 张卡片</h2></div>
    <p>归档后的卡片可从图层的「查看归档」恢复。历史发布保持原样。</p>
    <ul aria-label="待归档卡片">
      {[...ids].map((id) => <li key={id}>{getCardDisplayTitle(getCard(project, id))}</li>)}
    </ul>
    <section aria-label="受影响的表达块">
      <h3>受影响的表达块</h3>
      {blocks.length ? <ul>{blocks.map(({ section, block, direct }) =>
        <li key={block.id}>{section.title} · {block.heading || BLOCK_LABELS[block.kind]} · {direct ? '正文引用' : '关联依据'}</li>
      )}</ul> : <p>没有受影响的表达块。</p>}
    </section>
    <section aria-label="受影响的来源关系">
      <h3>受影响的来源关系</h3>
      {provenance.length ? <ul>{provenance.map((edge) =>
        <li key={edge.id}>{getCardDisplayTitle(getCard(project, edge.from))} → 来源于 → {getCardDisplayTitle(getCard(project, edge.to))}</li>
      )}</ul> : <p>没有受影响的来源关系。</p>}
    </section>
    <div className="catena-file-actions">
      <button ref={cancel} onClick={() => run('card.archiveCancel')}>取消归档</button>
      <button disabled={!ids.size} className="catena-error-text" onClick={() => run('card.archiveConfirm')}>确认归档</button>
    </div>
  </dialog>;
}
