import {ServiceProfiles} from './ServiceProfiles';
import {evidenceReview} from '../../engines/research';
import {RELATION_LABELS,getCurrentRevision,type ReportBlock} from '../../types/schema';
import {useEffect,useRef,useState} from 'react';
import {citationNumbers,aiInput,ask,endpoint,instruction,tasks,extractHighlights} from '../../engines/assistant';
import type {Card} from '../../types/schema';
import {useModalFocus} from '../overlays/useModalFocus';
import {runWorkspaceAction as run} from '../workspace/workspaceActions';
import {useCatenaStore} from '../../store/useCatenaStore';

export function ResearchAssistant({cards,close,block}:{cards:Card[];close:()=>void;block?:ReportBlock}){
  const dialog=useRef<HTMLDialogElement>(null);
  const request=useRef<AbortController|null>(null);
  useModalFocus(dialog);
  useEffect(()=>()=>request.current?.abort(),[]);
  const [url,address]=useState('http://127.0.0.1:11434/v1/chat/completions');
  const [remote,setRemote]=useState(false);
  const [model,choose]=useState('');
  const [key,secret]=useState('');
  const choices=block?['撰写一段简短的读者说明，用自己的话解释结论与局限，不要复述原文，不要添加材料外事实','用谨慎的措辞概述分歧与尚需验证的问题，不要复制原文']:tasks;
  const [task,select]=useState(choices[0]);
  const [checked,verify]=useState(false);
  const [initial]=useState(()=>({cards,block}));
  const project=useCatenaStore(s=>s.project);
  const review=evidenceReview(project,cards.map(c=>c.id));
  const stale=block!==initial.block||cards.length!==initial.cards.length||cards.some((c,i)=>c!==initial.cards[i]);
  const [answer,edit]=useState('');
  const [busy,lock]=useState(false);
  const [error,notice]=useState('');
  const text=aiInput(cards);
  const citations=citationNumbers(answer,cards.length);
  const [source,setSource]=useState(0);
  const selected=cards[source];
  function exit(){run('ai.close',{homeAction:()=>{request.current?.abort();close();}});}
  const [tested,setTested]=useState('');
  async function send(probe=false){
    if(busy||!text||stale)return;
    verify(false);
    const controller=new AbortController();
    request.current=controller;
    const timer=setTimeout(()=>controller.abort(),60000);
    lock(true);notice('');setTested('');
    try{
      endpoint(url);
      if(probe){
        await ask(url,model,key.trim(),'仅回复 OK','连接测试',controller.signal);
        setTested('连接成功 · '+model+' · '+new URL(url).host+'。未发送项目内容。使用密钥时请重新填写。');
      }else edit(await ask(url,model,key.trim(),task,text,controller.signal));
    }catch(e){
      notice(controller.signal.aborted?'已取消或请求超时。':e instanceof TypeError?'无法连接，请检查完整接口地址、服务状态和跨域许可。':e instanceof Error?e.message:'请求失败。');
    }finally{clearTimeout(timer);lock(false);secret('');}
  }
  return <dialog className="research-ai" ref={dialog} aria-label="研究助手" onCancel={e=>{e.preventDefault();exit();}}>
    <h2>{block?'辅助撰写读者说明':'研究助手'}</h2>
    <div className="assistant-context"><span>{cards.length} 张材料 · {text.length} 字符</span><b>{remote?'确认后发送至指定接口':'仅在此设备处理'}</b></div>
    {stale&&<p role="alert">材料或表达已变化，请关闭后重新打开。</p>}
    <details className="service-profiles">
      <summary>本地证据复核 · {review.length} 张材料</summary>
      <small>按已建立的非私人关系汇总，不会自动发送关联卡片。支持和质疑可以同时成立。</small>
      {review.map((r,i)=><section key={r.id}><b>材料 {i+1} · {r.title}</b><p>{r.assessment}</p>
        {r.rows.map((row,j)=><button key={j} onClick={()=>{exit();run('card.reveal',{cardId:row.id});}}>
          {RELATION_LABELS[row.type]} · {row.title}{row.drift?' · 仍锚定旧修订':''} ↗</button>)}
      </section>)}
    </details>
    {block&&<p>只使用当前表达块直接引用的材料。原说明不会发送。离线摘录仅供核对，不能直接写入说明。</p>}
    <button disabled={busy} onClick={()=>run('ai.configure',{homeAction:()=>{secret('');edit('');notice('');setRemote(!remote);}})}>{remote?'返回离线摘录':'使用自定义 AI 接口'}</button>
    {remote?<><p>仅发送下列材料与指令。外部服务可能收费或留存数据。密钥仅用于本次请求，建议使用本地模型或受限密钥。</p>
    <fieldset disabled={busy} onChange={()=>setTested('')}>
      <ServiceProfiles url={url} model={model} apply={p=>{setTested('');address(p.url);choose(p.model);secret('');edit('');verify(false);}}/>
      <label>完整接口地址<input type="url" value={url} onChange={e=>{address(e.target.value);secret('');}}/></label>
      <label>模型名称<input value={model} placeholder="填写服务提供的模型 ID" onChange={e=>choose(e.target.value)}/></label>
      <label>API Key（本地可留空）<input type="password" autoComplete="off" value={key} onChange={e=>secret(e.target.value)}/></label>
      <button disabled={!model.trim()||!url.trim()||stale} onClick={()=>run('ai.test',{homeAction:()=>void send(true)})}>测试连接</button>
      <small>仅发送固定测试语句，可能产生少量费用。</small>
      {tested&&<p role="status">{tested}</p>}
      <label>任务<select value={task} onChange={e=>{select(e.target.value);edit('');verify(false);}}>{choices.map(t=><option key={t}>{t}</option>)}</select></label>
    </fieldset>
    <pre>{instruction(task)}{'\n\n'}{text}</pre>
    </>:<><p>免费离线摘录 · 不联网</p><p>按共同词语选取最多五句原文，保留材料编号。此模式不使用大模型。</p>
    <pre>{text}</pre></>}
    {error&&<p role="alert">{error}</p>}
    {answer&&<label>建议草稿 · 请核对来源<textarea value={answer} rows={6} onChange={e=>{edit(e.target.value);verify(false);}}/></label>}
    {answer.trim()&&<section className="source-check" aria-label="核对建议来源">
      <h3>逐项核对原文</h3>
      {citations.unknown.length>0&&<p role="alert">找不到材料 {citations.unknown.join('、')}，请更正编号后再保存。</p>}
      <small>{citations.valid.length?'标记表示建议提及的编号，仍需人工核实。':'建议未标明材料编号，请核对以下原文。'}</small>
      <div>{cards.map((card,i)=><button key={card.id} aria-pressed={i===source} onClick={()=>run('ai.source',{homeAction:()=>setSource(i)})}>材料 {i+1}{citations.valid.includes(i+1)?' · 已提及':''}</button>)}</div>
      {selected&&<blockquote>{selected.title&&<b>{selected.title}</b>}{getCurrentRevision(selected)?.body}</blockquote>}
    </section>}
    {block&&remote&&answer.trim()&&<>
      <p>当前说明 · {block.caption||'尚未填写'}</p>
      <label className="ai-confirm"><input type="checkbox" checked={checked} onChange={e=>verify(e.target.checked)}/>我已核对来源与措辞，确认替换说明。该文字将随成果公开。</label>
    </>}
    <footer><button onClick={exit}>{busy?'取消请求':'关闭'}</button>
    {remote?<button disabled={stale||!model.trim()||!text||busy} onClick={()=>run('ai.send',{homeAction:()=>void send()})}>{busy?'整理中…':'确认发送'}</button>:<button onClick={()=>run('ai.extract',{homeAction:()=>{
      const summary=extractHighlights(cards);edit(summary);if(!summary)notice('所选材料没有文字。');
    }})}>离线提取要点</button>}
    {answer.trim()&&block&&remote&&<button disabled={busy||!!citations.unknown.length||!checked||stale||cards.some(c=>getCurrentRevision(c)?.body.trim()===answer.trim())} onClick={()=>{
      const current=useCatenaStore.getState();
      if(current.project!==project||current.selection.blockId!==block.id){notice('表达已变化，请重新选择。');return;}
      run('report.blockField',{blockId:block.id,blockField:'caption',value:answer.trim()});exit();
    }}>替换读者说明</button>}
    {answer.trim()&&!block&&<button disabled={busy||stale||!!citations.unknown.length} onClick={()=>{
      const {project,selection}=useCatenaStore.getState();
      if(selection.cardIds.length!==cards.length||cards.some(c=>!selection.cardIds.includes(c.id)||!project.cards.includes(c))){
        notice('所选材料已变化，请关闭后重新选择。');return;
      }
      run('ai.accept',{body:answer,value:remote?'model':'local'});exit();
    }}>保存为私人洞察</button>}</footer>
  </dialog>;
}
