import {db,loadProjectRecord} from '../db/dexie';
import {uid,type Project} from '../types/schema';
import {resolvedDrawing} from './drawings';

// The OS clipboard receives only a random token. Tabs resolve only saved records using a same-origin token.
export const selectionBuffer:{current:null|{token:string;project:Project;ids:string[];drawings:string[]}}={current:null};

export async function transferSelection(data:NonNullable<typeof selectionBuffer.current>,destination:string){
  const {project,ids,drawings}=data;
  const cards=structuredClone(project.cards.filter(c=>ids.includes(c.id)&&!c.archived));
  const shapes=(project.drawings??[]).filter(d=>drawings.includes(d.id)).map(d=>{
    const shape=d.source&&!drawings.includes(d.source)
      ? {...resolvedDrawing(d,project.drawings!),source:undefined,instanceSet:undefined}:d;
    return {...shape,points:shape.points.map(p=>{
      const target=p.binding?.id;
      return target&&!ids.includes(target)&&!(target.startsWith('drawing:')&&drawings.includes(target.slice(8)))
        ? {...p,binding:undefined}:p;
    })};
  });
  const assets=new Map<string,string>();
  for(const card of cards)for(const rev of card.rev){
    const asset=rev.asset;
    if(!asset||asset.inlineDataUrl)continue;
    if(!assets.has(asset.id))assets.set(asset.id,uid());
    rev.asset={...asset,id:assets.get(asset.id)!};
  }
  if(assets.size)await db.transaction('rw',db.assets,db.projects,async()=>{
    if(!await db.projects.get(destination))throw Error('目标项目已关闭');
    for(const [source,id] of assets){
      const asset=await db.assets.get(source);
      if(!asset||asset.projectId!==project.id)throw Error('原附件已不可用');
      await db.assets.add({...asset,id,projectId:destination});
    }
  });
  return {...project,id:destination,cards,drawings:shapes,relations:project.relations.filter(r=>ids.includes(r.from)&&ids.includes(r.to)),releases:[]};
}

// Use a one-use request channel scoped by the opaque clipboard token. Do not
// broadcast project contents. The receiving tab reads its own validated DB.
let channel:BroadcastChannel|undefined;
export function offerSelection(data:NonNullable<typeof selectionBuffer.current>){
  selectionBuffer.current=data;
  channel?.close();
  if(typeof BroadcastChannel==='undefined')return;
  const sender=new BroadcastChannel('catena-copy-'+data.token);
  channel=sender;
  sender.onmessage=event=>{
    if(event.data!=='read')return;
    sender.postMessage({projectId:data.project.id,ids:data.ids,drawings:data.drawings,
      revisions:data.project.cards.filter(c=>data.ids.includes(c.id)).map(c=>[c.id,c.current])});
  };
}

export async function requestSelection(token:string){
  if(!/^[0-9a-f-]{36}$/.test(token))throw Error('无效的剪贴板');
  const receiver=new BroadcastChannel('catena-copy-'+token);
  const response=await new Promise<{projectId:string;ids:string[];drawings:string[];revisions:[string,string][]}>((resolve,reject)=>{
    const timeout=setTimeout(()=>{receiver.close();reject(Error('请保持原窗口打开并重新复制'));},1800);
    receiver.onmessage=event=>{
      if(event.data==='read')return;
      clearTimeout(timeout);receiver.close();resolve(event.data);
    };
    receiver.postMessage('read');
  });
  const project=(await loadProjectRecord(response.projectId))?.data;
  if(!project||response.revisions.some(([id,rev])=>!project.cards.some(c=>c.id===id&&c.current===rev&&!c.archived)))
    throw Error('材料已变化，请重新复制');
  return {token,project,ids:response.ids,drawings:response.drawings};
}
