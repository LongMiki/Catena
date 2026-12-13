import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useStore,type Node,type Viewport} from '@xyflow/react';

export type Box={x:number;y:number;w:number;h:number};
type Item=Box & {stored?:Box;id:string;rotation:number;card:boolean};
export function frameItems(nodes:Node[],drawings:(Box & {id:string})[]=[]):Item[]{
  const byId=new Map(nodes.map(n=>[n.id,n]));
  return nodes.filter(n=>n.selected&&n.type!=='group').map(n=>{
    const parent=n.parentId?byId.get(n.parentId)?.position:undefined;
    return {stored:n.type==='drawing'?drawings.find(d=>'drawing:'+d.id===n.id):undefined,id:n.id,card:n.type==='card',x:n.position.x+(parent?.x??0),y:n.position.y+(parent?.y??0),
      w:n.measured?.width??Number(n.style?.width),h:n.measured?.height??Number(n.style?.height??n.style?.minHeight),
      rotation:(n.data.drawing as {rotation:number}|undefined)?.rotation??0};
  });
}
export function bounds(items:Item[]):Box{
  const edges=items.map(i=>{
    const angle=i.rotation*Math.PI/180,c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle));
    const w=c*i.w+s*i.h,h=s*i.w+c*i.h;
    return {x:i.x+(i.w-w)/2,y:i.y+(i.h-h)/2,w,h};
  });
  const x=Math.min(...edges.map(i=>i.x)),y=Math.min(...edges.map(i=>i.y));
  return {x,y,w:Math.max(...edges.map(i=>i.x+i.w))-x,h:Math.max(...edges.map(i=>i.y+i.h))-y};
}
export function SelectionFrame({items,view,disabled,apply}:{items:Item[];view:Viewport;disabled:boolean;apply:(boxes:Record<string,Box>)=>void}){
  const width=useStore(s=>s.width);
  const height=useStore(s=>s.height);
  // Keep resize controls reachable when the selection crosses a viewport edge.
  // The outline and transform still use the full, unclipped world bounds.
  function grip(start:number,size:number,limit:number,dir:number){
    const corner=start+(dir<0?0:size);
    return Math.max(13,Math.min(limit-13,corner))-start;
  }
  const [drag,set]=useState<null|{x:number;y:number;dx:number;dy:number;box:Box;items:Item[];scale:number;center:boolean}>(null);
  useEffect(()=>{
    const cancel=()=>set(null);
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();cancel();}};
    if(!drag)return;
    window.addEventListener('blur',cancel);window.addEventListener('keydown',key,true);
    return ()=>{window.removeEventListener('blur',cancel);window.removeEventListener('keydown',key,true);};
  },[!!drag]);

  const b=drag?.box??bounds(items),z=view.zoom;
  const origin=(d:NonNullable<typeof drag>,center:boolean)=>({
    x:d.box.x+d.box.w*(center ? 0.5 : d.dx<0?1:0),y:d.box.y+d.box.h*(center ? 0.5 : d.dy<0?1:0)
  });
  const transform=(i:Box,d:NonNullable<typeof drag>):Box=>{
    const o=origin(d,d.center),s=d.scale;
    return {x:o.x+(i.x-o.x)*s,y:o.y+(i.y-o.y)*s,w:i.w*s,h:i.h*s};
  };
  const frame=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const surface=frame.current?.parentElement;
    if(!surface||!drag)return;
    const animations:Animation[]=[];
    for(const item of drag.items){
      const node=surface.querySelector<HTMLElement>('.react-flow__node[data-id="'+CSS.escape(item.id)+'"]');
      if(!node)continue;
      const next=transform(item,drag);
      // Append to React Flow's translation without writing its inline position.
      const value='translate('+(next.x-item.x)+'px,'+(next.y-item.y)+'px) scale('+drag.scale+')';
      animations.push(node.animate([{transform:value,composite:'add'},{transform:value,composite:'add'}],{duration:1,fill:'both'}));
    }
    return ()=>animations.forEach(animation=>animation.cancel());
  },[drag]);
  if(items.length<2)return null;
  const current=drag?transform(b,drag):b;
  function update(e:React.PointerEvent,finish:boolean){
    if(!drag)return;
    const dx=(e.clientX-drag.x)*drag.dx,dy=(e.clientY-drag.y)*drag.dy;
    const min=Math.max(...drag.items.map(i=>i.card?Math.max(Math.min(160,i.w)/i.w,76/i.h):Math.max(2/i.w,2/i.h)));
    const scale=Math.max(min,1+(e.altKey?2:1)*(dx*b.w+dy*b.h)/(z*(b.w*b.w+b.h*b.h)));
    const next={...drag,scale,center:e.altKey};
    if(!finish)return set(next);
    set(null);
    if(!disabled&&Math.abs(scale-1)>.0001)apply(Object.fromEntries(drag.items.map(i=>[i.id,transform(i.stored??i,next)])));
  }
  return <div ref={frame} className="selection-frame" data-testid="selection-frame" style={{left:view.x+current.x*z,top:view.y+current.y*z,width:current.w*z,height:current.h*z}}>
    {disabled?<span>含锁定对象或实例，无法整体缩放</span>:[[-1,-1],[1,-1],[-1,1],[1,1]].map(([dx,dy])=>
      <button key={dx+','+dy} aria-label={'等比缩放选区 '+dx+' '+dy} title="等比缩放 · Alt 从中心缩放 · Esc 取消"
        style={{left:grip(view.x+current.x*z,current.w*z,width,dx),top:grip(view.y+current.y*z,current.h*z,height,dy),cursor:dx===dy?'nwse-resize':'nesw-resize'}}
        onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);
          set({x:e.clientX,y:e.clientY,dx,dy,box:b,items,scale:1,center:e.altKey});}}
        onPointerMove={e=>update(e,false)} onPointerUp={e=>update(e,true)} onLostPointerCapture={()=>set(null)}/>)}
    {drag&&<span>{Math.round(drag.scale*100)}% · {Math.round(current.w)} × {Math.round(current.h)}</span>}
  </div>;
}
