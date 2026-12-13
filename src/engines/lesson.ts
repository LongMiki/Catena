import {db,saveRestoredProject} from '../db/dexie';
import {nowIso,uid,type Card,type Project} from '../types/schema';

export const lessonId='catena-first-study';
export const exampleId='lesson-observation';
export const sample='下午三点，窗边的座位都坐满了，靠过道还有六个空位。';
const marker='catena.lesson.installed.v1';

export function lessonProject():Project{
  const at=nowIso();
  function card(id:string,title:string,body:string,x:number,y:number,kind:Card['kind']):Card{
    const current=uid();
    return {id,title,x,y,w:310,h:176,kind,at,group:null,private:id!==exampleId,archived:false,current,
      rev:[{id:current,at,body,source:'',asset:null}]};
  }
  return {schemaVersion:3,id:lessonId,title:'第一份研究 · 从观察到发布',groups:[],relations:[],releases:[],
    report:{title:'图书馆里，大家喜欢坐哪儿？',intro:'',sections:[{id:uid(),title:'现场观察',blocks:[]}]},
    cards:[
      card('lesson-start','01　改写右侧的观察 →','双击右边的「窗边座位」，把示例改成你看到的现象，再点「完成」。试着写下时间、地点和人数。',0,0,'question'),
      card(exampleId,'窗边座位',sample,342,0,'source'),
      card('lesson-compose','02　让观察成为正文','选中「窗边座位」，点「转换表达」，加入「现场观察」章节。去 Aurea 看看，再回来改原卡，草稿也会更新。',0,208,'insight'),
      card('lesson-publish','03　交付第一版','进「预览与发布」，勾选观察卡并检查读者预览。确认冻结后下载 HTML。带锁的教学卡不会进入成果。',342,208,'decision')
    ]};
}

// Serialize competing first launches. Never overwrite an edited project or change the last-opened pointer.
export async function installLesson(explicit=false){
  if(!explicit)try{if(localStorage.getItem(marker))return;}catch{/* IndexedDB still guards duplicates. */}
  await db.transaction('rw',db.projects,db.assets,db.releases,db.summaries,async()=>{
    const existing=await db.summaries.get(lessonId);
    if(existing){
      if(explicit&&existing.archived)await db.summaries.update(lessonId,{archived:false});
      return;
    }
    if(!explicit&&await db.projects.count())return;
    await saveRestoredProject(lessonProject(),[]);
  });
  try{localStorage.setItem(marker,'1');}catch{/* optional preference */}
}
