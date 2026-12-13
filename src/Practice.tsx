import {useState} from 'react';
import {useCatenaStore} from './store/useCatenaStore';
import {getCurrentRevision} from './types/schema';
import {exampleId,lessonId,sample} from './engines/lesson';
import {runWorkspaceAction as run} from './components/workspace/workspaceActions';

export function Practice(){
  const project=useCatenaStore(s=>s.project);
  const mode=useCatenaStore(s=>s.mode);
  const [visible,show]=useState(true);
  if(project.id!==lessonId||!visible)return null;
  const card=project.cards.find(c=>c.id===exampleId&&!c.archived);
  const body=card&&getCurrentRevision(card)?.body.trim();
  const written=!!body&&body!==sample;
  const block=project.report.sections.some(s=>s.blocks.some(b=>b.refs.includes(exampleId)));
  const finished=project.releases.length>0;
  const label=finished?'已冻结第一版 · 可以下载 HTML 了':!card?'练习卡已归档，请从图层的归档列表恢复':card.private?'练习卡已设为私人，请先核对公开范围':
    !written?'1 / 3　双击「'+(card.title||'观察卡')+'」，改写正文并点完成':!block?'2 / 3　选中观察卡，点「转换表达」并加入章节':
    mode==='preview'?'3 / 3　勾选正文，检查预览后确认冻结':'3 / 3　先检查草稿，再核对公开范围';
  return <div className="practice" data-step={finished?'done':!written?1:!block?2:3} aria-label="实操教程">
    <span role="status">{label}</span>
    {!finished&&card&&(!written||!block||card.private?
      <button onClick={()=>run('card.reveal',{cardId:card.id})}>定位观察卡</button>:
      <>{mode==='canvas'&&<button onClick={()=>run('mode.report')}>检查草稿</button>}
        {mode!=='preview'&&<button onClick={()=>run('publish.preview')}>前往审批</button>}</>)}
    <button onClick={()=>run('home.tour',{homeAction:()=>show(false)})}>{finished?'完成练习':'收起提示'}</button>
  </div>;
}
