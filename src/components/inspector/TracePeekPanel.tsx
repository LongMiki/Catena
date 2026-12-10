import { isRevisionDrifted } from '../../engines/relations';
import { getCard, getCardDisplayTitle, getCurrentRevision, type Project } from '../../types/schema';
import { CardImage, SourceLocator } from '../workspace/cardMedia';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';

export function TracePeekPanel({ project, cardId, run }: { project: Project; cardId: string; run: WorkspaceDispatch }) {
  const card = getCard(project, cardId);
  const revision = getCurrentRevision(card);
  return <>
    <h2>出处回查</h2>
    <p className="inspector-meta">{getCardDisplayTitle(card)} · {card?.rev.length ?? 0} 个修订</p>
    <section className="inspector-group">
      <h3>当前来源</h3>
      <div className="inspector-fields">
        {revision?.source
          ? <SourceLocator value={revision.source} />
          : <p className="inspector-hint">没有记录来源定位。</p>}
      </div>
    </section>
    <section className="inspector-group">
      <h3>来源链</h3>
      <Origins project={project} cardId={cardId} path={new Set([cardId])} run={run} />
    </section>
  </>;
}

function Origins({ project, cardId, path, run }: {
  project: Project; cardId: string; path: Set<string>; run: WorkspaceDispatch;
}) {
  const links = project.relations.filter((link) => link.type === 'derived_from' && link.from === cardId);
  if (!links.length) {
    if (path.size > 1) return null;
    const revision = getCurrentRevision(getCard(project, cardId));
    return <p className="inspector-hint">{revision?.source ? '暂无派生来源' : '来源未知 · 暂无派生来源'}</p>;
  }
  return <div className="catena-origins">
    {links.map((link) => {
      const source = getCard(project, link.to);
      const snapshot = source?.rev.find((revision) => revision.id === link.based);
      const latest = getCurrentRevision(source);
      return <section key={link.id}>
        <strong>{source ? getCardDisplayTitle(source) : '来源已缺失'}</strong>
        {source?.archived && <small className="catena-private-label">已归档</small>}
        {source && !source.archived && <button className="inspector-source-link" onClick={() => run('card.reveal', { cardId: source.id })}>定位来源卡</button>}
        {isRevisionDrifted(project, link) && <p className="canvas-drift">出处已更新 · 以下为当时修订</p>}
        <div className="catena-revision-label">锚定修订</div>
        <p className="canvas-source-text">{snapshot?.body ?? '原始修订缺失'}</p>
        <CardImage asset={snapshot?.asset} />
        {snapshot?.source ? <SourceLocator value={snapshot.source} /> :
          snapshot && <small className="canvas-muted">来源未知</small>}
        {latest && latest.id !== snapshot?.id && <details open>
          <summary>当前修订</summary>
          <p className="canvas-source-text">{latest.body}</p>
          <CardImage asset={latest.asset} /><SourceLocator value={latest.source} />
        </details>}
        {source && !path.has(source.id) && <Origins project={project} cardId={source.id} path={new Set([...path, source.id])} run={run} />}
      </section>;
    })}
  </div>;
}
