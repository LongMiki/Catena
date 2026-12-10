import { BLOCK_LABELS, getCard, getCardDisplayTitle, type Project } from '../../types/schema';
import { getReferencingBlocks } from '../../engines/references';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';
import { EmptyState } from '../workspace/EmptyState';

export function UsedPeekPanel({ project, cardId, run }: { project: Project; cardId: string; run: WorkspaceDispatch }) {
  const blocks = getReferencingBlocks(project, cardId);
  return <>
    <h2>引用去向</h2>
    <p className="inspector-meta">{getCardDisplayTitle(getCard(project, cardId))}</p>
    {!blocks.length
      ? <EmptyState compact title="尚未加入 Aurea 成果">
        在画布里选中这张卡片并「转换表达」，它就会出现在章节里。
      </EmptyState>
      : <section className="inspector-group">
        <h3>出现在</h3>
        <div className="inspector-fields">
          {blocks.map((block) => {
            const section = project.report.sections.find((item) => item.blocks.some((entry) => entry.id === block.id));
            return <button key={block.id} className="inspector-source-link" onClick={() => run('report.openBlock', { blockId: block.id })}>
              <span className="inspector-source-section">{section?.title || '未命名章节'}</span>
              <span>{block.heading || BLOCK_LABELS[block.kind]} · 跳转</span>
            </button>;
          })}
        </div>
      </section>}
  </>;
}
