import { type Project } from '../../types/schema';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';
import { LiveBlockPreview } from './LiveBlockPreview';

/** Read-only reader view of the current draft, rendered next to the paper. */
export function ReaderPreview({ project, run }: { project: Project; run: WorkspaceDispatch }) {
  return <aside className="catena-report-preview" aria-label="读者预览" data-testid="reader-preview">
    <header className="catena-reader-head"><span>读者预览</span><small>只读 · 当前草稿</small></header>
    <article className="catena-reader-paper">
      <h1>{project.report.title || '未命名成果'}</h1>
      {project.report.intro && <p className="catena-reader-intro">{project.report.intro}</p>}
      {project.report.sections.map((section) => <section key={section.id}>
        <h2>{section.title || '未命名章节'}</h2>
        {section.blocks.map((block) => <LiveBlockPreview key={block.id} project={project} block={block} run={run} />)}
        {!section.blocks.length && <p className="catena-reader-empty">这一节还没有内容。</p>}
      </section>)}
      {!project.report.sections.length && <p className="catena-reader-empty">还没有章节。</p>}
    </article>
  </aside>;
}
