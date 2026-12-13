import {db} from '../db/dexie';
import {uid,type Project} from '../types/schema';
import {resolvedDrawing} from './drawings';

// The OS clipboard receives only a random token. Content stays inside this tab.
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
