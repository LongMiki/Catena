import {getEvidenceRelations} from './relations';
import {getLiveCard,getCardDisplayTitle,type Project} from '../types/schema';
import {endpoint} from './assistant';

export function evidenceReview(project:Project,ids:string[]){
  return ids.flatMap(id=>{
    const target=getLiveCard(project,id);
    if(!target||target.private)return [];
    const rows=getEvidenceRelations(project,[id]).flatMap(edge=>{
      const source=getLiveCard(project,edge.type==='derived_from'?edge.to:edge.from);
      if(!source||source.private)return [];
      return [{id:source.id,title:getCardDisplayTitle(source),type:edge.type,
        drift:edge.type==='derived_from'&&edge.based!==source.current}];
    });
    const support=rows.some(r=>r.type==='supports'),challenge=rows.some(r=>r.type==='challenges');
    const assessment=support&&challenge?'支持和质疑并存，请核对适用条件':challenge?'有质疑，未见支持关系':support?'有支持，尚未记录反例':'未记录支持或质疑关系';
    return [{id,title:getCardDisplayTitle(target),assessment,rows}];
  });
}

export type Service={name:string;url:string;model:string};
const storageKey='catena.services.v1';
export function service(name:string,url:string,model:string):Service{
  if(!name.trim()||!model.trim())throw Error('请填写配置名称与模型名称。');
  return {name:name.trim(),url:endpoint(url),model:model.trim()};
}
export function readServices():Service[]{
  try{
    const records:Service[]=JSON.parse(localStorage.getItem(storageKey)??'[]');
    return records.map(p=>service(p.name,p.url,p.model));
  }catch{return [];}
}
export function writeServices(records:Service[]){
  const clean=records.map(p=>service(p.name,p.url,p.model));
  localStorage.setItem(storageKey,JSON.stringify(clean));
  return clean;
}
