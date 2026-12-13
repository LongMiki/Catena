import type {Project} from '../types/schema';

// Store geometry only, never text, asset URLs, IDs or private card coordinates.
export function thumbnail(data:Project){
  if(!Array.isArray(data?.cards))return [];
  const items=[
    ...data.cards.filter(c=>c&&!c.archived&&!c.private).map(c=>({...pick(c),kind:'card'})),
    ...(Array.isArray(data.drawings)?data.drawings:[]).filter(Boolean).map(d=>({...pick(d),kind:d.kind}))
  ].filter(i=>[i.x,i.y,i.w,i.h].every(Number.isFinite)).slice(0,120);
  if(!items.length)return [];
  const left=Math.min(...items.map(i=>i.x)),top=Math.min(...items.map(i=>i.y));
  const w=Math.max(1,...items.map(i=>i.x+i.w-left)),h=Math.max(1,...items.map(i=>i.y+i.h-top));
  const scale=Math.min(252/w,106/h);
  return items.map(i=>({kind:i.kind,x:140+(i.x-left-w/2)*scale,y:65+(i.y-top-h/2)*scale,w:i.w*scale,h:i.h*scale}));
}
function pick({x,y,w,h}:{x:number;y:number;w:number;h:number}){return {x,y,w,h};}
export function tagsFrom(text:string){
  return [...new Set(text.split(/[,，、]/).map(t=>t.trim()).filter(Boolean))];
}
