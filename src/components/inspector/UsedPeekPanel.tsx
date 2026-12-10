import { BLOCK_LABELS, getCard, getCardDisplayTitle, type Project } from '../../types/schema';
import { getReferencingBlocks } from '../../engines/references';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';
import { EmptyState } from '../workspace/EmptyState';

export function UsedPeekPanel({ project, cardId, run }: { project: Project; cardId: string; run: WorkspaceDispatch }) {
  const blocks = getReferencingBlocks(project, cardId);
  return <>
    <h2>引用去向</h2>
    <p>{getCardDisplayTitle(getCard(project, cardId))}</p>
    {blocks.map((block) => {
      const section = project.report.sections.find((item) => item.blocks.some((entry) => entry.id === block.id));
      return <section key={block.id}>
        <div className="canvas-muted">{section?.title}</div>
        {block.caption && <p>{block.caption}</p>}
        <button onClick={() => run('report.openBlock', { blockId: block.id })}>{block.heading || BLOCK_LABELS[block.kind]} · 跳转</button>
      </section>;
    })}
    {!blocks.length && <EmptyState compact title="尚未加入 Aurea 成果">
      在画布里选中这张卡片并「转换表达」，它就会出现在章节里。
    </EmptyState>}
  </>;
}
