import { useEffect, useRef } from 'react';
import { Eye, FileText, Plus, Printer, Redo2, Undo2 } from 'lucide-react';
import { useCatenaStore } from '../../store/useCatenaStore';
import { BLOCK_LABELS, getLiveCard } from '../../types/schema';
import { RightInspector } from '../inspector/RightInspector';
import { LeftSidebar } from '../sidebar/LeftSidebar';
import { LiveBlockPreview } from './LiveBlockPreview';
import { ReaderPreview } from './ReaderPreview';
import { CARD_REF_MIME, runWorkspaceAction as run } from '../workspace/workspaceActions';
import { EmptyState } from '../workspace/EmptyState';
import { DraftField } from './DraftField';

export function ReportWorkspace() {
  const { project, selection, canUndo, canRedo, readerPreview } = useCatenaStore();
  const blocks=project.report.sections.flatMap(s=>s.blocks);
  const sourceCount=new Set(blocks.flatMap(b=>b.refs)).size;
  const blockRef = useRef<HTMLElement>(null);
  const focusCaption = (blockId: string) => {
    const block = document.querySelector(`[data-testid="report-block-${blockId}"]`);
    const field = block?.querySelector<HTMLElement>('.catena-paper-caption, .catena-paper-caption textarea, .catena-paper-caption input');
    field?.focus();
    field?.scrollIntoView({ block: 'nearest' });
  };
  const selectedSection = project.report.sections.find((section) => section.blocks.some((block) => block.id === selection.blockId));
  const selectedSectionId = selectedSection?.id;
  const selectedIndex = selectedSection?.blocks.findIndex((block) => block.id === selection.blockId);
  useEffect(() => {
    blockRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selection.blockId, selectedSectionId, selectedIndex]);

  return <main className="canvas-workspace catena-report-workspace">
    <LeftSidebar run={run} />
    <div className="catena-report-body">
    <div className="catena-report-scroll" aria-label="Aurea 成果草稿" tabIndex={-1} data-workspace-focus>
      <div className="catena-report-toolbar">
        <button onClick={() => run('report.selectDocument')}><FileText size={13} aria-hidden="true" />文档属性</button>
        <button data-testid="report-add-section" onClick={() => run('report.addSection')}><Plus size={13} aria-hidden="true" />新建章节</button>
        <button disabled={!canUndo()} onClick={() => run('history.undo')}><Undo2 size={13} aria-hidden="true" />撤销</button>
        <button disabled={!canRedo()} onClick={() => run('history.redo')}><Redo2 size={13} aria-hidden="true" />重做</button>
        <button data-testid="reader-preview-toggle" aria-pressed={readerPreview} onClick={() => run('view.readerPreview')}>
          <Eye size={13} aria-hidden="true" />读者预览
        </button>
        <button data-testid="report-print" onClick={() => run('report.print')}><Printer size={13} aria-hidden="true" />打印</button>
      </div>
      <article className="catena-report-paper">
        <header className="catena-paper-cover">
          <div className="catena-cover-eyebrow"><span>CATENA · 纂</span><span>AUREA / RESEARCH EDITION</span></div>
          <h1><DraftField inline label="草稿文档标题" testId="report-title" placeholder="未命名成果" value={project.report.title}
            onFocus={() => run('report.selectDocument')}
            className="catena-paper-title" onCommit={(value) => run('report.field', { reportField: 'title', value })} /></h1>
          <DraftField inline label="封面副标题" placeholder="副标题（可选）" value={project.report.subtitle ?? ''}
            onFocus={() => run('report.selectDocument')}
            className="catena-paper-subtitle" onCommit={(value) => run('report.field', { reportField: 'subtitle', value })} />
          <DraftField inline multiline label="草稿导语" placeholder="添加导语" value={project.report.intro}
            onFocus={() => run('report.selectDocument')}
            className="catena-paper-intro" onCommit={(value) => run('report.field', { reportField: 'intro', value })} />
          <div className="catena-cover-meta">
            <span>№ 001</span>
            {project.report.author && <span>{project.report.author}</span>}
            <span>{project.releases.length ? `第 ${project.releases[project.releases.length - 1].version} 版已冻结` : '本地草稿'}</span>
            <span>{project.report.sections.length} 章</span>
            <span>{blocks.length} 个表达块</span><span>{sourceCount} 项引用</span>
          </div>
          <div className="catena-chain" aria-hidden="true"><span /><i /><i /><span /></div>
        </header>
        {!project.report.sections.length && <EmptyState title="还没有章节" testId="empty-report"
          actions={<button data-testid="empty-add-section" onClick={() => run('report.addSection')}>新建第一章</button>}>
          先建一节，再把卡片放进去；读者看到的是引用内容加上你写的说明。
        </EmptyState>}
        {project.report.sections.map((section, index) => <section id={'section-' + section.id} key={section.id}
          data-testid="report-section" data-section-id={section.id}
          aria-label={section.title} className="catena-report-section"
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes(CARD_REF_MIME)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={(event) => {
            if (!event.dataTransfer.types.includes(CARD_REF_MIME)) return;
            event.preventDefault();
            const id = event.dataTransfer.getData(CARD_REF_MIME);
            const card = getLiveCard(project, id);
            if (card && card.kind !== 'heading') run('projection.add', { cardIds: [id], sectionId: section.id });
          }}>
          <h2>{!/^\s*\d{1,2}\s*[\/·]/.test(section.title) && <span className="catena-chapter-no">{String(index + 1).padStart(2, '0')}</span>}<DraftField inline label={`草稿章节标题 · ${section.title || '未命名章节'}`}
            testId="report-section-title"
            onFocus={() => run('report.selectDocument')}
            className="catena-paper-section-title" placeholder="未命名章节" value={section.title}
            onCommit={(value) => run('report.sectionTitle', { sectionId: section.id, value })} /></h2>
          {section.blocks.map((block) => <section key={block.id}
            data-testid={`report-block-${block.id}`} data-block-kind={block.kind} data-block-id={block.id}
            ref={selection.blockId === block.id ? blockRef : undefined}
            className={`catena-report-block${selection.blockId === block.id ? ' is-selected' : ''}`}>
            <button aria-pressed={selection.blockId === block.id} className="catena-block-select"
              onClick={() => run('report.openBlock', { blockId: block.id })}>选择{BLOCK_LABELS[block.kind]}</button>
            <button className="catena-block-edit" data-testid={`block-edit-${block.id}`}
              onClick={() => focusCaption(block.id)}>改这段</button>
            <LiveBlockPreview project={project} block={block} run={run} captionEditor={
              <DraftField inline multiline label="草稿读者说明" placeholder="添加读者说明" value={block.caption}
                onFocus={() => run('report.openBlock', { blockId: block.id })}
                className="catena-paper-caption" onCommit={(value) => run('report.blockField', { blockId: block.id, blockField: 'caption', value })} />
            } />
          </section>)}
          {!section.blocks.length && <EmptyState compact testId={`empty-section-${section.id}`}
            title="这一节还没有内容"
            actions={<button onClick={() => run('sidebar.library')}>从材料库选择</button>}>
            在左侧材料库点选或拖入卡片，它会成为这一节的第一个表达块。
          </EmptyState>}
        </section>)}
        <footer className="catena-paper-colophon" aria-label="草稿页脚">
          <span>由 Catena 编纂 · 纂</span>
          <span>{project.releases.length
            ? `第 ${project.releases[project.releases.length - 1].version} 版 · ${project.releases[project.releases.length - 1].at.slice(0, 10)}`
            : '本地草稿 · 仅保存在本机'}</span>
        </footer>
      </article>
    </div>
    {readerPreview && <ReaderPreview project={project} run={run} />}
    </div>
    <RightInspector run={run} />
  </main>;
}
