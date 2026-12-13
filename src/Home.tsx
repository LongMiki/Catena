import {useEffect,useRef,useState} from 'react';
import {liveQuery} from 'dexie';
import {Star,Plus,Upload,BookOpen,Search,Folder,Archive,LayoutGrid,List} from 'lucide-react';
import {db,loadProjectRecord,type ProjectSummary,type FileOp} from './db/dexie';
import {runWorkspaceAction as run} from './components/workspace/workspaceActions';
import {downloadProjectFile,exportPrivateBackup} from './engines/projectFiles';
import {useCatenaStore} from './store/useCatenaStore';
import './home.css';

const steps=[
  ['捕获材料','在画布空白处双击输入，或直接粘贴文字、链接与图片。'],
  ['组织表达','选中卡片，打开同源表达预览，选择目标章节加入 Aurea。原卡更新会同步到草稿。'],
  ['交付成果','在预览与发布中逐项批准正文与依据。核对读者预览后冻结版本，下载离线 HTML。']
];
const key='catena.home.tour.v1';
function firstStep(){try{return localStorage.getItem(key)?-1:0;}catch{return 0;}}
export function Home({error}:{error:string}){
  const [rows,setRows]=useState<ProjectSummary[]>();
  const [message,tell]=useState(error);
  useEffect(()=>tell(error),[error]);
  const [step,setStep]=useState(firstStep);
  const [filter,setFilter]=useState(0);
  const [layout,setLayout]=useState(()=>{try{return localStorage.getItem('catena.home.layout')==='list'?'list':'grid';}catch{return 'grid';}});
  const [tag,filterTag]=useState('');
  const tags=[...new Set((rows??[]).flatMap(p=>p.tags))].sort((a,b)=>a.localeCompare(b,'zh'));
  const [query,search]=useState('');
  const [sort,order]=useState('recent');
  const [busy,lock]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const switching=useCatenaStore(s=>s.switchingProject);
  useEffect(()=>{
    const sub=liveQuery(()=>db.summaries.toArray()).subscribe({next:setRows,error:()=>tell('无法读取本地项目，请检查浏览器存储权限。')});
    return ()=>sub.unsubscribe();
  },[]);
  const list=(rows??[]).filter(p=>(!tag||p.tags.includes(tag))&&p.archived===(filter===2)&&(filter!==1||p.favorite)&&
    [p.title,...p.tags].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>sort==='name'?a.title.localeCompare(b.title,'zh'):sort==='modified'?b.updatedAt.localeCompare(a.updatedAt):
      (b.lastOpenedAt||b.updatedAt).localeCompare(a.lastOpenedAt||a.updatedAt));
  const open=(id:string)=>{location.hash='/p/'+encodeURIComponent(id)+'/canvas';};
  function result(text:string,failed?:boolean){
    if(failed)tell(text);else open(useCatenaStore.getState().project.id);
  }
  function tour(n:number){
    run('home.tour',{homeAction:()=>{
      setStep(n);
      if(n<0)try{localStorage.setItem(key,'done');}catch{tell('浏览器无法记住教程进度。');}
    }});
  }
  async function change(p:ProjectSummary,op:Exclude<FileOp,'touch'>|'export'){
    if(busy||switching)return;
    const title=op==='tags'?prompt('编辑标签，用逗号分隔',p.tags.join('，')):op==='rename'?prompt('项目名称',p.title):undefined;
    if(title===null)return;
    if(op==='delete'&&!confirm('永久删除「'+p.title+'」及全部附件与冻结版本？此操作无法撤销。'))return;
    if(op==='export'&&!confirm('私有 ZIP 含私人卡片、附件与历史版本，请妥善保存。继续下载？'))return;
    lock(true);tell('');
    try{
      if(op==='export'){
        const record=await loadProjectRecord(p.id);
        if(!record)throw Error('项目已删除。');
        const bytes=await exportPrivateBackup(record.data);
        downloadProjectFile(p.title+'-私有备份.zip',new Blob([new Uint8Array(bytes)],{type:'application/zip'}));
      }else{
        await useCatenaStore.getState().fileOperation(p.id,op,title,p.updatedAt);
        if(op==='duplicate'){search('');filterTag('');setFilter(0);tell('已创建独立副本。');}
      }
    }catch(e){tell(e instanceof Error?e.message:'操作未完成，请重试。');}finally{lock(false);}
  }
  return <main className="home" aria-label="Catena 首页">
    <aside><h1><span>纂</span> Catena</h1><nav aria-label="项目分类">
      {['最近项目','我的收藏','已归档'].map((name,i)=><button key={name} aria-pressed={filter===i} onClick={()=>run('home.filter',{homeAction:()=>setFilter(i)})}>
        {i===0?<Folder/>:i===1?<Star/>:<Archive/>}{name}</button>)}
    </nav><button onClick={()=>tour(0)}><BookOpen/>新手教程</button></aside>
    <section className="home-main">
      <header><label><Search/><input type="search" aria-label="搜索项目" placeholder="搜索项目或标签" value={query} onChange={e=>search(e.target.value)}/></label>
      <button disabled={busy||switching} onClick={()=>run('home.import',{homeAction:()=>input.current?.click()})}><Upload/>导入 ZIP</button>
      <input ref={input} hidden type="file" aria-label="选择私有备份" accept=".zip" onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file)run('files.restore',{file,onFileResult:result});
      }}/>
      <button className="primary" disabled={busy||switching} onClick={()=>run('files.create',{projectKind:'blank',onFileResult:result})}><Plus/>新建项目</button></header>
      {message&&<p role="status">{message}</p>}
      {step>=0&&<section className="tour" aria-label="三步入门" aria-live="polite">
        <small>入门指南　0{step+1} / 03</small><h2>{steps[step][0]}</h2><p>{steps[step][1]}</p>
        <footer><button disabled={busy||switching} onClick={()=>run('files.create',{projectKind:'blank',onFileResult:(text,failed)=>{
          if(!failed){const id=useCatenaStore.getState().project.id;sessionStorage.setItem('catena.practice',id);tour(-1);}
          result(text,failed);
        }})}>开始实操</button><button className="primary" onClick={()=>tour(step===2?-1:step+1)}>{step===2?'完成教程':'下一步'}</button>
        {step>0&&<button onClick={()=>tour(step-1)}>上一步</button>}<button onClick={()=>tour(-1)}>跳过</button></footer>
      </section>}
      <div className="home-title"><h2>{['最近项目','我的收藏','已归档'][filter]} <small>{list.length}</small></h2>
      <div className="home-options">
      {tags.length>0&&<select aria-label="按标签筛选" value={tag} onChange={e=>filterTag(e.target.value)}>
        <option value="">全部标签</option>{tags.map(t=><option key={t}>{t}</option>)}</select>}
      <select aria-label="项目排序" value={sort} onChange={e=>order(e.target.value)}><option value="recent">最近打开</option><option value="modified">最近修改</option><option value="name">名称排序</option></select>
      {(['grid','list'] as const).map(view=><button key={view} aria-pressed={layout===view} aria-label={view==='grid'?'网格视图':'列表视图'} onClick={()=>run('home.filter',{homeAction:()=>{
        setLayout(view);try{localStorage.setItem('catena.home.layout',view);}catch{tell('此浏览器无法记住视图偏好。');}
      }})}>{view==='grid'?<LayoutGrid/>:<List/>}</button>)}</div></div>
      {(query||tag)&&<button onClick={()=>run('home.filter',{homeAction:()=>{search('');filterTag('');}})}>清除筛选{tag?' · '+tag:''}</button>}
      {!rows&&!message&&<p>读取本地项目中…</p>}
      {rows&&!list.length&&<p>{query||tag?'没有匹配的项目':filter?'这里还没有项目':'从空白项目开始，或打开示例了解完整流程。'}</p>}
      <div className="home-grid" data-layout={layout}>{list.map(p=><article key={p.id}>
        <button className="home-open" disabled={busy||switching} onClick={()=>run('home.open',{projectId:p.id})}>
          <span className={'cover cover'+p.cover} aria-hidden="true"> {p.preview?.length?<svg viewBox="0 0 280 130" className="mini-map">{p.preview.map(({kind,x,y,w,h},i)=>
            kind==='ellipse'?<ellipse key={i} cx={x+w/2} cy={y+h/2} rx={w/2} ry={h/2}/>:
            kind==='card'?<g key={i}><rect x={x} y={y} width={w} height={h} rx={Math.min(2,h/8)} fill="var(--panel)"/>
            {w>14&&h>10&&<><path d={'M'+(x+w*.12)+' '+(y+h*.24)+'h'+w*.38} stroke="var(--accent)" strokeWidth={Math.min(2,h*.1)}/>
              {[.48,.65,.82].map((fraction,k)=><path key={k} d={'M'+(x+w*.12)+' '+(y+h*fraction)+'h'+w*(k===2?.5:.74)} stroke="var(--line-strong)"/>)}</>}</g>:
            kind==='line'||kind==='arrow'?<line key={i} x1={x} y1={y} x2={x+w} y2={y+h}/>:
            <rect key={i} x={x} y={y} width={w} height={h} rx={2} fill='var(--soft)'/>)}</svg>:<><i/><i/><i/></>}</span>
          <b>{p.title}</b><small>{p.cards} 张卡片 · {p.drawings} 个图形 · {new Date(p.updatedAt).toLocaleDateString('zh-CN')}</small>
          {p.tags.length>0&&<small className="home-tags">{p.tags.join(' · ')}</small>}</button>
        <button className="home-star" disabled={busy||switching} aria-label="收藏" aria-pressed={p.favorite} onClick={()=>run('home.favorite',{homeAction:()=>void change(p,'favorite')})}><Star fill={p.favorite?'currentColor':'none'}/></button>
        <details><summary>项目操作</summary><footer>
          {(['rename','tags','cover','duplicate','archive','export','delete'] as const).map((op,i)=><button key={op} disabled={busy||switching} onClick={()=>run('home.'+op,{homeAction:()=>void change(p,op)})}>{['重命名','编辑标签','切换封面色','复制',p.archived?'恢复':'归档','导出私有 ZIP','删除'][i]}</button>)}
        </footer></details>
      </article>)}</div>
      <footer><button disabled={busy||switching} onClick={()=>run('files.create',{projectKind:'demo',onFileResult:result})}>打开示例项目</button>
      <small>项目仅保存在此浏览器。清除站点数据前，请导出私有 ZIP。</small></footer>
    </section>
  </main>;
}
