import {useState} from 'react';
import {useCatenaStore} from './store/useCatenaStore';
import {getCurrentRevision} from './types/schema';
import {runWorkspaceAction as run} from './components/workspace/workspaceActions';

export function Practice(){
  const {project,mode}=useCatenaStore();
  const [visible,show]=useState(()=>{try{return sessionStorage.getItem('catena.practice')===project.id;}catch{return false;}});
  if(!visible)return null;
  const card=project.cards.find(c=>!c.archived&&!c.private&&(c.title.trim()||getCurrentRevision(c)?.body.trim()));
  const block=card&&project.report.sections.flatMap(s=>s.blocks).find(b=>b.refs.includes(card.id));
  const finished=project.releases.length>0;
  const label=finished?'练习完成 · 已冻结第一版':!card?'1 / 3　新建笔记，输入一条观察并点击完成':!block?'2 / 3　选中笔记，点击转换表达并加入章节':'3 / 3　批准正文，核对预览并确认冻结发布';
  return <div className="practice" aria-label="实操教程">
    <span role="status">{label}</span>
    {!finished&&(!block&&mode!=='canvas'?<button onClick={()=>run('mode.canvas')}>回画布</button>:
      !card?<button onClick={()=>run('note.new')}>创建练习笔记</button>:
      !block?<button onClick={()=>run('card.reveal',{cardId:card.id})}>定位笔记</button>:
      mode!=='preview'?<button onClick={()=>run('publish.preview')}>前往审批</button>:null)}
    <button onClick={()=>run('home.tour',{homeAction:()=>{show(false);sessionStorage.removeItem('catena.practice');}})}>{finished?'完成练习':'退出练习'}</button>
  </div>;
}
