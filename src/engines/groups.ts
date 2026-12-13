import type {Group,Project} from '../types/schema';

export function groupPath(groups:Group[],leaf?:string|null){
  const path:string[]=[];
  while(leaf&&!path.includes(leaf)){
    path.push(leaf);
    leaf=groups.find(g=>g.id===leaf)?.parentId;
  }
  return path;
}

export function regroup(project:Project,ids:string[],drawingIds:string[],newId:string|null){
  const {groups}=project;
  const objects=[...project.cards,...project.drawings??[]];
  const chosen=new Set([...project.cards.filter(c=>!c.archived&&ids.includes(c.id)),
    ...(project.drawings??[]).filter(d=>drawingIds.includes(d.id))]);
  if(!chosen.size)return;
  const paths=new Map(objects.map(o=>[o,groupPath(groups,o.group)]));
  const complete=groups.filter(g=>{
    const members=objects.filter(o=>paths.get(o)!.includes(g.id));
    return members.length&&members.every(o=>chosen.has(o));
  });
  const roots=complete.filter(g=>!complete.some(parent=>parent.id===g.parentId));
  const rootIds=new Set(roots.map(g=>g.id));
  const loose=[...chosen].filter(o=>!paths.get(o)!.some(id=>rootIds.has(id)));
  if(newId){
    if(roots.length===1&&!loose.length)return;
    groups.push({id:newId,title:'未命名分组'});
    for(const g of roots)g.parentId=newId;
    for(const o of loose)o.group=newId;
  }else{
    const parent=(id:string)=>groups.find(g=>g.id===id)?.parentId;
    for(const o of objects)if(o.group&&(rootIds.has(o.group)||loose.includes(o)))o.group=parent(o.group)??null;
    for(const g of groups)if(g.parentId&&rootIds.has(g.parentId))g.parentId=parent(g.parentId);
  }
  const used=new Set(objects.flatMap(o=>groupPath(groups,o.group)));
  project.groups=groups.filter(g=>used.has(g.id));
}
