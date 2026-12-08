import {useEffect,useState} from 'react';
import {drawingKey,renderResearchFigure,figureNotes} from '../../engines/researchFigure';
import {type Project,type ReportBlock} from '../../types/schema';

export function ResearchFigure({project,block}:{project:Project;block:ReportBlock}){
  const [result,setResult]=useState<{block:ReportBlock;project:Project;url:string}|null>(null);
  useEffect(()=>{
    let active=true;
    const ids=new Set([...block.refs,...(block.drawingRefs??[]).map(drawingKey)]);
    void renderResearchFigure(project,block,ids).then(url=>{if(active)setResult({block,project,url});})
      .catch(()=>{if(active)setResult({block,project,url:''});});
    return()=>{active=false;};
  },[project,block]);
  if(result?.block!==block||result.project!==project)return <p>正在生成研究图…</p>;
  return result.url?<><img style={{maxWidth:'100%'}} alt="研究图" src={result.url}/>{figureNotes(project,block,new Set(block.drawingRefs?.map(drawingKey))).map((text,i)=><p key={i}>{text}</p>)}</>:<p>没有可预览的公开对象</p>;
}
