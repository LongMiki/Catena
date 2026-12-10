import { useMemo, useRef } from 'react';
import { buildReview, diffTotal, IMPACT_LABELS, type PublicationDiff } from '../../engines/review';
import { useCatenaStore } from '../../store/useCatenaStore';
import { useModalFocus } from '../overlays/useModalFocus';
import { runWorkspaceAction as run } from '../workspace/workspaceActions';
import './review.css';

const when = (iso: string | null | undefined) => (iso ? iso.slice(0, 16).replace('T', ' ') : '—');

/** Leave the review dialog and land on the block it refers to. */
function openBlock(blockId: string) {
  run('review.close');
  run('report.openBlock', { blockId });
}

function DiffGroups({ diff }: { diff: PublicationDiff }) {
  const groups: Array<{ title: string; items: string[] }> = [
    {
      title: '公开材料',
      items: [
        ...diff.cardsAdded.map((title) => `新增公开 · ${title}`),
        ...diff.cardsRevised.map((title) => `材料已修订 · ${title}`),
        ...diff.cardsRemoved.map((title) => `本次不再公开 · ${title}`)
      ]
    },
    {
      title: '依据关系',
      items: [
        diff.relationsAdded ? `新增 ${diff.relationsAdded} 条` : '',
        diff.relationsRemoved ? `移除 ${diff.relationsRemoved} 条` : '',
        diff.relationsRetyped ? `改变类型 ${diff.relationsRetyped} 条` : '',
        diff.relationsReanchored ? `重新锚定 ${diff.relationsReanchored} 条` : ''
      ].filter(Boolean)
    },
    {
      title: '章节与表达块',
      items: [
        ...diff.sectionsAdded.map((title) => `新增章节 · ${title}`),
        ...diff.sectionsRemoved.map((title) => `移除章节 · ${title}`),
        ...diff.blocksAdded.map((where) => `新增表达块 · ${where}`),
        ...diff.blocksRemoved.map((where) => `移除表达块 · ${where}`),
        ...diff.blocksMoved
      ]
    },
    {
      title: '作者文字',
      items: [
        ...diff.reportTextChanged,
        ...diff.fieldsChanged.map((change) =>
          `${change.where} · ${change.field}：${change.before || '（空）'} → ${change.after || '（空）'}`)
      ]
    }
  ].filter((group) => group.items.length);
  const optional = diff.cardsOptional.length
    ? <p className="review-muted">另有 {diff.cardsOptional.length} 张可选依据，可在发布页一并公开。</p>
    : null;
  if (!groups.length) {
    return <>{optional ?? <p className="review-empty">与 V{diff.version} 一致：公开材料、章节与文字都没有变化。</p>}</>;
  }
  return <>
    <div className="review-diff" data-testid="review-diff">
      {groups.map((group) => <section key={group.title}>
        <h4>{group.title}</h4>
        <ul>{group.items.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </section>)}
    </div>
    {optional}
  </>;
}

export function ReviewPanel() {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const project = useCatenaStore((state) => state.project);
  useModalFocus(dialog, closeButton);

  const review = useMemo(() => buildReview(project), [project]);
  const { release, changedCards, affectedBlocks, staleAnchors, notes, diff, brokenRefs } = review;

  const blocksFor = (cardId: string) => affectedBlocks.filter((block) => block.cardIds.includes(cardId));
  const diffCount = diff ? diffTotal(diff) : 0;

  return <dialog ref={dialog} className="review-dialog" aria-labelledby="review-title" data-testid="review-panel"
    onCancel={(event) => { event.preventDefault(); run('review.close'); }}>
    <header className="review-header">
      <div>
        <h2 id="review-title">作者复核</h2>
        <p className="review-sub">
          {release ? `对照已冻结的 V${release.version} · ${when(release.at)}` : '尚未冻结发布：先冻结 V1 才能对照改动'}
        </p>
      </div>
      <button ref={closeButton} className="review-close" data-testid="review-close"
        onClick={() => run('review.close')}>关闭</button>
    </header>

    <div className="review-summary" role="group" aria-label="复核摘要">
      <span data-testid="review-count-cards">{changedCards.length} 张材料有改动</span>
      <span data-testid="review-count-blocks">{affectedBlocks.length} 个表达块受影响</span>
      <span data-testid="review-count-stale">{staleAnchors.length} 处仍引用旧修订</span>
      <span data-testid="review-count-notes">{notes.length} 条说明待复核</span>
    </div>

    <div className="review-body">
      <section aria-labelledby="review-impact">
        <h3 id="review-impact"><b>1</b>改动会落在哪些章节和表达块<span className="review-badge">{affectedBlocks.length}</span></h3>
        {!release ? <p className="review-empty">还没有可对照的冻结版本。冻结一版后，这里会列出每张材料的改动去向。</p>
          : !changedCards.length ? <p className="review-empty">自 V{release.version} 以来没有材料修订。</p>
            : <ul className="review-list">
              {changedCards.map((card) => <li key={card.id} data-testid={`review-card-${card.id}`}>
                <div className="review-row">
                  <strong>{card.title}</strong>
                  <small>{card.frozenRevisionId ? '已修订' : '本次新增公开'} · {when(card.at)}</small>
                </div>
                {blocksFor(card.id).length
                  ? <ul className="review-hits">
                    {blocksFor(card.id).map((block) => <li key={block.blockId}>
                      <button data-testid={`review-jump-${block.blockId}`} onClick={() => openBlock(block.blockId)}>
                        {block.sectionTitle} · {block.label}
                      </button>
                      <small>{block.reasons.map((reason) => IMPACT_LABELS[reason]).join(' / ')}</small>
                    </li>)}
                  </ul>
                  : <p className="review-muted">尚未进入任何表达块，改动不会影响公开成果。</p>}
              </li>)}
            </ul>}
        {brokenRefs.length > 0 && <div className="review-alert" role="status">
          <strong>阻断项</strong>
          <ul>{brokenRefs.map((item) => <li key={`${item.blockId}-${item.cardId}`}>
            {item.sectionTitle} · {item.label}：{item.reason}
            <button onClick={() => openBlock(item.blockId)}>去修复</button>
          </li>)}</ul>
        </div>}
      </section>

      <section aria-labelledby="review-stale">
        <h3 id="review-stale"><b>2</b>哪些判断仍引用旧修订<span className="review-badge">{staleAnchors.length}</span></h3>
        {!staleAnchors.length ? <p className="review-empty">所有派生判断都锚定在来源的当前修订上。</p>
          : <ul className="review-list">
            {staleAnchors.map((anchor) => <li key={anchor.id} data-testid="review-stale-item">
              <div className="review-row">
                <strong>{anchor.fromTitle}</strong>
                <small>仍锚定「{anchor.toTitle}」的旧修订</small>
              </div>
              <details className="review-compare">
                <summary>对照锚定修订与当前修订</summary>
                <p><span>锚定</span>{anchor.basedBody || '（空）'}</p>
                <p><span>当前</span>{anchor.currentBody || '（空）'}</p>
              </details>
              <div className="review-actions">
                <button data-testid={`review-reanchor-${anchor.id}`}
                  onClick={() => run('review.reanchor', { edgeId: anchor.id })}>以当前修订重新锚定</button>
                {anchor.blockIds[0] && <button onClick={() => openBlock(anchor.blockIds[0])}>在草稿中查看</button>}
              </div>
            </li>)}
          </ul>}
      </section>

      <section aria-labelledby="review-notes">
        <h3 id="review-notes"><b>3</b>哪些作者说明需要重新审阅<span className="review-badge">{notes.length}</span></h3>
        {!notes.length ? <p className="review-empty">所有作者说明都在最新来源修订之后确认过。</p>
          : <ul className="review-list">
            {notes.map((note) => <li key={note.blockId} data-testid="review-note-item">
              <div className="review-row">
                <strong>{note.sectionTitle} · {note.blockLabel}</strong>
                <small>{note.reviewedAt ? `上次确认 ${when(note.reviewedAt)}` : '从未确认'} · 最新来源修订 {when(note.latestAt)}</small>
              </div>
              <dl className="review-fields">
                {note.fields.map((field) => <div key={field.field}>
                  <dt>{field.label}</dt><dd>{field.text}</dd>
                </div>)}
              </dl>
              <div className="review-actions">
                <button data-testid={`review-mark-${note.blockId}`}
                  onClick={() => run('review.markNotes', { blockIds: [note.blockId] })}>这条说明仍然准确</button>
                <button onClick={() => openBlock(note.blockId)}>打开编辑</button>
              </div>
            </li>)}
          </ul>}
      </section>

      <section aria-labelledby="review-diff">
        <h3 id="review-diff"><b>4</b>V2 相比 V1 改了什么<span className="review-badge">{diffCount}</span></h3>
        {!diff ? <p className="review-empty">尚无基线版本。冻结 V1 之后，这里会逐项列出公开范围的增减与文字变化。</p>
          : <DiffGroups diff={diff} />}
      </section>
    </div>

    <footer className="review-footer">
      <span>复核只读地汇总草稿与冻结版本；重新锚定和确认说明都会写入撤销栈。</span>
      <button onClick={() => run('review.close')}>返回工作区</button>
    </footer>
  </dialog>;
}
