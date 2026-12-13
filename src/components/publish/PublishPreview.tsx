import { useEffect, useMemo, useRef, useState } from 'react';
import { renderPublicationPreview } from '../../engines/compiler';
import { resolvePublicationImages } from '../../engines/publicationAssets';
import { canPublishCard, getPublicationScope } from '../../engines/references';
import { diffPublication, diffTotal } from '../../engines/review';
import { useCatenaStore } from '../../store/useCatenaStore';
import { getCard, getCardDisplayTitle, getCurrentRevision, getLiveCard, BLOCK_LABELS, RELATION_LABELS,
  type CardRevision } from '../../types/schema';
import { SourceLocator } from '../workspace/cardMedia';
import { EmptyState } from '../workspace/EmptyState';
import { runWorkspaceAction as run } from '../workspace/workspaceActions';

function RevisionDisclosure({ revision }: { revision: CardRevision | undefined }) {
  if (!revision) return null;
  return <details className="catena-approval-details">
    <summary>核对正文、来源与资源</summary>
    <p>{revision.body}</p>
    <SourceLocator value={revision.source} />
    {revision.asset && <p>资源 · {revision.asset.name}（仅支持的图片会内嵌）</p>}
  </details>;
}

export function PublishPreview() {
  const { project, approvedIds, approvedHistoryEdgeIds, publishing, publicationError } = useCatenaStore();
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const approval = useMemo(() => ({
    approvedIds: new Set(approvedIds), approvedHistoryEdgeIds: new Set(approvedHistoryEdgeIds)
  }), [approvedIds, approvedHistoryEdgeIds]);
  const { candidates, allowed, historical } = useMemo(() =>
    getPublicationScope(project, approval.approvedIds, approval.approvedHistoryEdgeIds), [project, approval]);
  const [imageResult, setImageResult] = useState<{
    project: typeof project; approval: typeof approval; map?: Record<string, string>; error?: string;
  } | null>(null);
  const imageCache = useRef(new Map<string, string>());
  const prepared = imageResult?.project === project && imageResult.approval === approval ? imageResult : null;
  const [prepAttempt, setPrepAttempt] = useState(0);
  const [prepCancelled, setPrepCancelled] = useState(false);
  const cancelledRef = useRef(false);
  const prepStart = useRef(Date.now());
  const [, setPrepTick] = useState(0);
  useEffect(() => {
    cancelledRef.current = false;
    setPrepCancelled(false);
    prepStart.current = Date.now();
  }, [project, approval]);
  useEffect(() => {
    if (prepared || imageResult?.error || prepCancelled) return;
    const timer = window.setInterval(() => setPrepTick((tick) => tick + 1), 1000);
    return () => window.clearInterval(timer);
  }, [prepared, imageResult, prepCancelled]);
  const prepSeconds = Math.max(1, Math.round((Date.now() - prepStart.current) / 1000));
  useEffect(() => {
    let active = true;
    void resolvePublicationImages(project, approval.approvedIds, approval.approvedHistoryEdgeIds, imageCache.current).then((map) => {
      if (active && !cancelledRef.current) setImageResult({ project, approval, map });
    }).catch((error: unknown) => {
      if (active) setImageResult({ project, approval, error: error instanceof Error ? error.message : '图片无法读取' });
    });
    return () => { active = false; };
  }, [project, approval, prepAttempt]);
  const srcDoc = useMemo(() => renderPublicationPreview(project, { ...approval, resolvedImageMap: prepared?.map }),
    [project, approval, prepared]);
  const [onlyPending,filterPending]=useState(false);
  const remaining=candidates.direct.filter(id=>!allowed.has(id));
  const pending = candidates.direct.some((id) => !allowed.has(id));
  const directApproved = candidates.direct.filter((id) => allowed.has(id)).length;
  const sourcesApproved = candidates.sources.filter((id) => allowed.has(id)).length;
  const last = project.releases.reduce<typeof project.releases[number] | null>((latest, item) =>
    !latest || latest.version < item.version ? item : latest, null);
  const setNotice = (text: string, error?: boolean) => setMessage({ text, error });
  const diff = last ? diffPublication(project, last) : null;
  const diffCount = diff ? diffTotal(diff) : 0;

  function cardApproval(id: string, required: boolean) {
    const card = getCard(project, id);
    const eligibility = canPublishCard(project, id);
    const reason = !card ? '引用缺失' : card.archived ? '已归档' : card.aiDraft&&card.current!==card.aiReviewedRevision?'AI 洞察待核对':card.private ? '私人卡片' :
      !eligibility ? '无法发布此引用' : null;
    return <div className="catena-approval-row" key={id}>
      <label>
        <input type="checkbox" data-testid={`publish-approve-${id}`} aria-label={`批准 ${card ? getCardDisplayTitle(card) : '缺失卡片'}`}
          checked={allowed.has(id)} disabled={publishing || !eligibility}
          onChange={() => run('publish.approve', { cardId: id })} />
        <span>{card ? getCardDisplayTitle(card) : '缺失卡片'}</span>
        {reason && <small className={required ? 'catena-error-text' : 'canvas-muted'}>{reason}{required ? ' · 阻断发布' : ' · 不公开'}</small>}
      </label>
      {required && project.report.sections.flatMap(section => section.blocks.filter(block=>block.refs.includes(id)).map(block=><div key={block.id}>
        <small>{section.title} · {block.heading || BLOCK_LABELS[block.kind]}</small>{reason && <button onClick={()=>run('report.openBlock',{blockId:block.id})}>修复此处引用</button>}
      </div>))}
      {card?.aiDraft&&!eligibility&&<button onClick={()=>run('card.reveal',{cardId:id})}>回画布核对洞察</button>}
      {eligibility && <RevisionDisclosure revision={getCurrentRevision(card)} />}
    </div>;
  }

  return <main className="catena-publish" aria-label="发布审批" tabIndex={-1} data-workspace-focus>
    <section className="catena-publish-card">
      <div className="release-kicker">Aurea　/　准备 V{(last?.version??0)+1}</div>
      <h1 tabIndex={-1}>预览与发布</h1>
      <p>逐项核对公开内容。文档标题、导语、章节标题和读者说明会随成果公开。</p>
      <div className="catena-publish-summary" data-testid="publish-summary">
        <span><strong>{directApproved}</strong> / {candidates.direct.length} 段必选正文</span>
        <span>{sourcesApproved} / {candidates.sources.length} 条可选依据</span>
        <span className={candidates.blockers.length ? 'is-blocked' : ''}>
          {candidates.blockers.length ? `${candidates.blockers.length} 个阻断项` : '无阻断项'}
        </span>
        {!prepared && !imageResult?.error && !prepCancelled && <span className="catena-prep-status">
          正在准备图片… {prepSeconds}s
          <button type="button" onClick={() => { cancelledRef.current = true; setPrepCancelled(true); }}>取消</button>
        </span>}
        {prepCancelled && <span className="catena-prep-status">
          图片准备已取消
          <button type="button" onClick={() => {
            cancelledRef.current = false;
            setPrepCancelled(false);
            prepStart.current = Date.now();
            setPrepAttempt((attempt) => attempt + 1);
          }}>重试</button>
        </span>}
      </div>
      {candidates.blockers.length > 0 && <p className="catena-publish-alert" role="status">请在草稿中移除或修复被阻断的正文引用。</p>}
      {candidates.direct.length>0&&<div className="approval-progress">
        <progress value={directApproved} max={candidates.direct.length} aria-label="必选正文审批进度"/>
        <span aria-live="polite">{remaining.length?'还需核对 '+remaining.length+' 项正文':'正文已全部批准'}</span>
        <button aria-pressed={onlyPending} onClick={()=>run('publish.filter',{homeAction:()=>filterPending(!onlyPending)})}>{onlyPending?'显示全部正文':'只看待审批'}</button>
        <button onClick={()=>run('publish.jump',{homeAction:()=>document.getElementById('reader-proof')?.focus()})}>查看读者预览 ↓</button>
      </div>}
      <div className="catena-approval-grid">
        <fieldset><legend>必选正文<span className="catena-approval-count">{directApproved}/{candidates.direct.length}</span></legend>
          <p className="catena-fieldset-hint">读者会看到这些卡片的正文与来源；标题和说明由你在 Aurea 里写。</p>
          {(onlyPending?remaining:candidates.direct).map((id) => cardApproval(id, true))}
          {onlyPending&&!remaining.length&&<p>没有待审批正文。可显示全部以更改授权。</p>}
          {!candidates.direct.length && <EmptyState compact testId="empty-publish" title="还没有可发布的正文"
            actions={<button onClick={() => run('mode.report')}>去 Aurea 加入材料</button>}>
            发布只包含 Aurea 章节里引用到的卡片；先在草稿里建一节。
          </EmptyState>}
        </fieldset>
        <fieldset><legend>可选依据<span className="catena-approval-count">{sourcesApproved}/{candidates.sources.length}</span></legend>
          <p className="catena-fieldset-hint">依据默认不公开；勾选后读者才能展开原文与来源。</p>
          {candidates.sources.map((id) => cardApproval(id, false))}
          {!candidates.sources.length && <p>暂无额外依据。</p>}
        </fieldset>
      </div>
      {project.report.sections.flatMap(s=>s.blocks.filter(b=>b.drawingRefs?.length).map(b=><fieldset key={b.id}><legend>{s.title} · 研究图公开范围</legend>
        {b.drawingRefs!.map(id=>{const d=project.drawings?.find(item=>item.id===id);return <label key={id}><input type="checkbox" disabled={!d||publishing} checked={approvedIds.includes('drawing:'+id)} onChange={()=>run('publish.approve',{cardId:'drawing:'+id})}/>{d?.name??'来源图形已移除'} {d?.kind==='text'&&d.text}</label>;})}
      </fieldset>))}
      {candidates.drifted.length > 0 && <fieldset><legend>历史修订单独授权</legend>
        {candidates.drifted.map((edge) => {
          const source = getLiveCard(project, edge.to);
          const revision = source?.rev.find((item) => item.id === edge.based);
          const eligible = Boolean(!source?.aiDraft && revision && allowed.has(edge.to) && allowed.has(edge.from));
          const title = source ? getCardDisplayTitle(source) : '缺失来源';
          return <div key={edge.id} className="catena-approval-row">
            <label><input type="checkbox" data-testid={`publish-history-${edge.id}`} aria-label={`批准旧修订 ${title}`} disabled={publishing || !eligible}
              checked={historical.has(edge.id)} onChange={() => run('publish.approveHistory', { edgeId: edge.id })} />
              <span>{title} · 锚定修订</span>
              <small className="canvas-drift">{source?.aiDraft?'仅可发布已核对的当前 AI 修订':eligible ? '源卡已更新' : '需先批准关系两端的有效卡片'}</small>
            </label>
            {eligible && <RevisionDisclosure revision={revision} />}
          </div>;
        })}
      </fieldset>}
      {candidates.evidence.length > 0 && <details className="catena-approved-relations">
        <summary>已纳入的证据关系</summary>
        {candidates.evidence.filter((edge) => allowed.has(edge.from) && allowed.has(edge.to) &&
          (edge.type !== 'derived_from' || (edge.based && getLiveCard(project, edge.to)?.current === edge.based) || historical.has(edge.id)))
          .map((edge) => <p key={edge.id}>{getCardDisplayTitle(getLiveCard(project, edge.from))} · {RELATION_LABELS[edge.type]} · {getCardDisplayTitle(getLiveCard(project, edge.to))}</p>)}
      </details>}
      {pending && <p className="canvas-muted">请批准全部必选正文后冻结发布。</p>}
      {last && diff && <details><summary>与 V{last.version} 对照 · 公开范围变化 {diffCount} 项</summary>
        {diffCount ? <ul>
          {diff.cardsAdded.map((title) => <li key={'add-' + title}>新增公开 · {title}</li>)}
          {diff.cardsRevised.map((title) => <li key={'rev-' + title}>材料已修订 · {title}</li>)}
          {diff.cardsRemoved.map((title) => <li key={'drop-' + title}>不再公开 · {title}</li>)}
          {diff.fieldsChanged.map((change, index) => <li key={'field-' + index}>{change.where} · {change.field}</li>)}
        </ul> : <p>两次的公开材料及当前修订一致。</p>}
        <button data-testid="publish-open-review" onClick={() => run('review.open')}>打开完整复核</button>
      </details>}
      {prepared?.error && <p className="catena-error-text" role="alert">{prepared.error}</p>}
      {publicationError && <p className="catena-error-text" role="alert">{publicationError}</p>}
      <div className="catena-file-actions">
        <button className="catena-primary-button" data-testid="publish-freeze" disabled={publishing || !prepared?.map || pending || !candidates.direct.length}
          onClick={() => { setMessage(null); run('publish.freeze'); }}>{publishing ? '正在冻结…' : '确认并冻结发布'}</button>
        {publishing && <button data-testid="publish-cancel" onClick={() => run('publish.cancelFreeze')}>取消冻结</button>}
        <button onClick={() => run('mode.report')}>返回 Aurea 草稿</button>
      </div>
      {last && <section className="catena-published-result" data-testid="publish-latest" aria-label="最近一次冻结发布">
        <strong>已冻结 V{last.version}</strong>
        <button data-testid="publish-download-html" onClick={() => run('files.release', { releaseId: last.id, format: 'html', onFileResult: setNotice })}>下载 HTML</button>
        <button data-testid="publish-download-json" onClick={() => run('files.release', { releaseId: last.id, format: 'json', onFileResult: setNotice })}>下载精选 JSON</button>
        <button data-testid="publish-download-pdf" onClick={() => run('files.releasePdf', { releaseId: last.id, onFileResult: setNotice })}>下载 PDF</button>
        <button onClick={() => run('files.open')}>发布历史</button>
      </section>}
      {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    </section>
    <section className="catena-publish-card">
      <h2 id="reader-proof" tabIndex={-1}>脱敏读者预览</h2>
      <button onClick={()=>run('publish.jump',{homeAction:()=>document.querySelector<HTMLElement>('.catena-publish h1')?.focus()})}>返回审批 ↑</button>
      <iframe data-testid="publish-reader-preview" title="脱敏读者预览" className="catena-reader-preview" sandbox="" srcDoc={srcDoc} />
      <div className="catena-file-actions">
        <button data-testid="publish-preview-pdf" disabled={!srcDoc}
          onClick={() => run('files.previewPdf', { html: srcDoc, filename: 'Aurea-预览.pdf', onFileResult: setNotice })}>导出预览 PDF</button>
      </div>
    </section>
  </main>;
}
