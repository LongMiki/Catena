import { useCatenaStore } from '../../store/useCatenaStore';
import { type Project } from '../../types/schema';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';
import { LiveBlockPreview } from './LiveBlockPreview';

/** Read-only reader view of the current draft, rendered next to the paper. */
export function ReaderPreview({ project, run }: { project: Project; run: WorkspaceDispatch }) {
  const approvedIds = useCatenaStore((state) => state.approvedIds);
  const approved = new Set(approvedIds);
  const unapprovedIn = (refs: string[]) => refs.filter((id) => !approved.has(id)).length;
  const totalUnapproved = project.report.sections.reduce((sum, section) =>
    sum + section.blocks.reduce((count, block) => count + unapprovedIn(block.refs), 0), 0);
  return <aside className="catena-report-preview" aria-label="读者预览" data-testid="reader-preview">
    <header className="catena-reader-head">
      <span>读者预览</span>
      {totalUnapproved > 0
        ? <button className="catena-reader-approval" data-testid="reader-approval" onClick={() => run('publish.preview')}>
          {totalUnapproved} 处未批准 · 去审批
        </button>
        : <small>全部已批准</small>}
    </header>
    <article className="catena-reader-paper">
      <h1>{project.report.title || '未命名成果'}</h1>
      {project.report.intro && <p className="catena-reader-intro">{project.report.intro}</p>}
      {project.report.sections.map((section) => <section key={section.id}>
        <h2>{section.title || '未命名章节'}</h2>
        {section.blocks.map((block) => {
          const pending = unapprovedIn(block.refs);
          return <div key={block.id} className="catena-reader-block">
            {pending > 0 && <button className="catena-reader-approval" onClick={() => run('publish.preview')}>
              {pending} 处未批准
            </button>}
            <LiveBlockPreview project={project} block={block} run={run} />
          </div>;
        })}
        {!section.blocks.length && <p className="catena-reader-empty">这一节还没有内容。</p>}
      </section>)}
      {!project.report.sections.length && <p className="catena-reader-empty">还没有章节。</p>}
    </article>
  </aside>;
}
