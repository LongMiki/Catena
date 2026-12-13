import type {Release} from '../types/schema';

export function compareReleases(before:Release,after:Release){
  const previous=new Map(before.json.cards.map(card=>[card.id,card]));
  const current=new Map(after.json.cards.map(card=>[card.id,card]));
  const changes:{id:string;label:string;old?:string;next?:string}[]=[];
  for(const id of new Set([...previous.keys(),...current.keys()])){
    const a=previous.get(id),b=current.get(id);
    if(a&&b&&JSON.stringify(a)===JSON.stringify(b))continue;
    changes.push({id,label:(!a?'新增':!b?'移除':'更新')+' · '+(b?.title||a?.title||'无标题材料'),
      old:a?.revision.body,next:b?.revision.body});
  }
  return {changes,report:JSON.stringify(before.json.report)!==JSON.stringify(after.json.report),
    relations:JSON.stringify(before.json.relations)!==JSON.stringify(after.json.relations)};
}
