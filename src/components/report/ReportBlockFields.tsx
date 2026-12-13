import {useState} from 'react';
import {ResearchAssistant} from '../inspector/ResearchAssistant';
import {canPublishCard} from '../../engines/references';
import { getCardDisplayTitle, getLiveCard, type Project, type ReportBlock, type ReportSection } from '../../types/schema';
import type { WorkspaceDispatch } from '../workspace/workspaceActions';
import { DraftField } from './DraftField';
import { ReferencePicker } from './ReferencePicker';

export function SectionTitleField({ section, run }: { section: ReportSection; run: WorkspaceDispatch }) {
  return <DraftField label={`章节标题 · ${section.title || '未命名章节'}`} value={section.title}
    onCommit={(value) => run('report.sectionTitle', { sectionId: section.id, value })} />;
}

export function ReportBlockFields({ block, project, run }: { block: ReportBlock; project: Project; run: WorkspaceDispatch }) {
  const [assistant,show]=useState(false);
  const sources=block.refs.flatMap(id=>{const card=getLiveCard(project,id);return card&&canPublishCard(project,id)?[card]:[];});
  const ready=sources.length>0&&sources.length===block.refs.length;
  const section = project.report.sections.find((entry) => entry.blocks.some((item) => item.id === block.id));
  const index = section?.blocks.findIndex((item) => item.id === block.id) ?? -1;
  return <>
    <section className="inspector-group">
      <h3>表达</h3>
      <div className="inspector-fields">
        <DraftField label="表达标题" value={block.heading ?? ''} onCommit={(value) =>
          run('report.blockField', { blockId: block.id, blockField: 'heading', value })} />
        <DraftField label="读者说明" value={block.caption} multiline onCommit={(value) =>
          run('report.blockField', { blockId: block.id, blockField: 'caption', value })} />
        <button disabled={!ready} onClick={()=>run('ai.open',{homeAction:()=>show(true)})}>辅助撰写读者说明</button>
        {!ready&&<small>请先排除私人、失效或未经核对的引用。</small>}
        {assistant&&ready&&<ResearchAssistant key={block.id} block={block} cards={sources} close={()=>show(false)}/>}
        {block.kind === 'compare' && <>
          <DraftField label="共同评价准则" value={block.criterion ?? ''} onCommit={(value) =>
            run('report.blockField', { blockId: block.id, blockField: 'criterion', value })} />
          <label>暂定选中方案<select aria-label="暂定选中方案" data-testid="compare-choice"
            value={block.choice && block.refs.includes(block.choice) && getLiveCard(project, block.choice) ? block.choice : ''}
            onChange={(event) => run('report.blockChoice', { blockId: block.id, choice: event.target.value || null })}>
            <option value="">待定</option>
            {block.refs.map((id, optionIndex) => {
              const card = getLiveCard(project, id);
              return card ? <option key={id} value={id}>{optionIndex === 0 ? 'A' : 'B'} · {getCardDisplayTitle(card)}</option> : null;
            })}
          </select></label>
          {block.refs.map((id, optionIndex) => getLiveCard(project, id) && <DraftField key={id}
            label={`方案 ${optionIndex === 0 ? 'A' : 'B'} 评价`} multiline
            value={block.optionNotes && Object.hasOwn(block.optionNotes, id) ? block.optionNotes[id] : ''}
            onCommit={(value) => run('report.optionNote', { blockId: block.id, cardId: id, value })} />)}
          <DraftField label="决定理由" value={block.reason ?? ''} multiline onCommit={(value) =>
            run('report.blockField', { blockId: block.id, blockField: 'reason', value })} />
        </>}
      </div>
    </section>

    <section className="inspector-group">
      <h3>引用</h3>
      <div className="inspector-fields">
        <ReferencePicker key={JSON.stringify(block.refs)} project={project} block={block} run={run} />
        {block.refs.map((id) => {
          const source = getLiveCard(project, id);
          return source
            ? <button key={id} className="inspector-source-link" onClick={() => run('card.reveal', { cardId: id })}>
              原卡 · {getCardDisplayTitle(source)}
            </button>
            : <p key={id} className="catena-reference-missing">引用已归档或缺失</p>;
        })}
      </div>
    </section>

    {section && <section className="inspector-group">
      <h3>章节</h3>
      <div className="inspector-fields">
        {project.report.sections.length > 1 && <label>移动到章节<select aria-label="移动到章节" value={section.id}
          onChange={(event) => run('report.moveBlock', { blockId: block.id, sectionId: event.target.value })}>
          {project.report.sections.map((item) => <option key={item.id} value={item.id}>{item.title || '未命名章节'}</option>)}
        </select></label>}
        <SectionTitleField key={section.id} section={section} run={run} />
      </div>
    </section>}

    <div className="inspector-actions">
      <button disabled={index <= 0} onClick={() => run('report.moveBlock', { blockId: block.id, step: -1 })}>上移</button>
      <button disabled={!section || index >= section.blocks.length - 1}
        onClick={() => run('report.moveBlock', { blockId: block.id, step: 1 })}>下移</button>
      <button className="is-danger" data-testid="report-remove-block"
        onClick={() => run('selection.delete', { blockId: block.id })}>移除表达块</button>
    </div>
  </>;
}
