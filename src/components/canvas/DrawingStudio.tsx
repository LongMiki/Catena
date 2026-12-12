import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer, type MouseEvent as ReactMouse } from 'react';
import { Circle, Component, Image, LayoutTemplate, Minus, MoveUpRight, PenTool, Shapes, Square, Type,
  type LucideIcon } from 'lucide-react';
import { useReactFlow, useViewport, type Node, type NodeProps } from '@xyflow/react';
import { drawingLabels, newDrawing, pathData, resolvedDrawing, staticSvg, type Drawing, type DrawingKind, type Anchor, type Point } from '../../engines/drawings';
import { useCatenaStore, type CatenaStoreState } from '../../store/useCatenaStore';
import type { ActionContext, ActionDefinition } from '../../engines/actions';
import { ACTION_REGISTRY } from '../workspace/workspaceActions';
import { DraftField } from '../report/DraftField';
import { isTextEditingElement,isCompositionKey } from '../../engines/actions';
import { drawingEndpoints,resizeCorner } from '../../engines/drawingGesture';
import { shapeToPath, moveAnchors, smoothAnchor, cornerAnchor, insertAnchor, removeAnchors, nearestSegment, inHandle, isSmooth, pressurePathData } from '../../engines/vector';
import { bounds, flattenDrawing, strokeOutlineContours, type BooleanOperation } from '../../engines/vectorKernel';
import { drawingsToSvg } from '../../engines/drawingSvg';
import { parseSvgDrawings } from '../../engines/svgImport';
import { downloadProjectFile } from '../../engines/projectFiles';

let pendingTextFocus:string|null=null;

const DRAWING_ICONS: Record<DrawingKind, LucideIcon> = {
  rect: Square, ellipse: Circle, line: Minus, arrow: MoveUpRight, text: Type, svg: Image, path: PenTool
};

export type ShapeNode = Node<{drawing:Drawing},'drawing'>;
type Payload = ActionContext & {items?:Drawing[]; ids?:string[]; cardIds?:string[]; kind?:DrawingKind; name?:string; operation?:BooleanOperation};
const dispatch = (id:string,details:Payload={})=>ACTION_REGISTRY.execute('drawing.'+id,useCatenaStore.getState(),details);
const anchor=(p:Point):Anchor=>({...p,dx:0,dy:0});
function fitted(kind:DrawingKind,points:Anchor[]) {
  const x=Math.min(...points.map(p=>p.x)), y=Math.min(...points.map(p=>p.y));
  const w=Math.max(2,...points.map(p=>p.x-x)), h=Math.max(2,...points.map(p=>p.y-y));
  return {...newDrawing(kind,{x,y}),w,h,points:points.map(p=>({...p,x:(p.x-x)*100/w,y:(p.y-y)*100/h,dx:p.dx*100/w,dy:p.dy*100/h,
    ix:p.ix===undefined?undefined:p.ix*100/w,iy:p.iy===undefined?undefined:p.iy*100/h}))};
}
function roundedRectPath(w:number,h:number,radii:[number,number,number,number]) {
  const [tl,tr,br,bl]=radii.map(r=>Math.max(0,Math.min(r,Math.min(w,h)/2))) as [number,number,number,number];
  return `M ${tl} 0 H ${w-tr} A ${tr} ${tr} 0 0 1 ${w} ${tr} V ${h-br} A ${br} ${br} 0 0 1 ${w-br} ${h} H ${bl} A ${bl} ${bl} 0 0 1 0 ${h-bl} V ${tl} A ${tl} ${tl} 0 0 1 ${tl} 0 Z`;
}
function ellipseArc(d:Drawing,start:number,end:number) {
  const rx=d.w/2,ry=d.h/2,cx=rx,cy=ry;
  const a1=start*Math.PI/180,a2=end*Math.PI/180;
  const sx=cx+rx*Math.cos(a1),sy=cy+ry*Math.sin(a1);
  const ex=cx+rx*Math.cos(a2),ey=cy+ry*Math.sin(a2);
  const large=Math.abs(end-start)>180?1:0,sweep=end>start?1:0;
  return {
    arc:`M ${sx} ${sy} A ${rx} ${ry} 0 ${large} ${sweep} ${ex} ${ey}`,
    pie:`M ${cx} ${cy} L ${sx} ${sy} A ${rx} ${ry} 0 ${large} ${sweep} ${ex} ${ey} Z`
  };
}
function Graphic({d,gradientId}:{d:Drawing;gradientId?:string}) {
  const fill=d.fillType&&d.fillType!=='solid'&&gradientId?`url(#${gradientId})`:d.fill;
  const props={stroke:d.stroke,strokeWidth:d.weight,fill,strokeDasharray:d.dashed?'6 4':undefined};
  const lineProps={stroke:d.stroke,strokeWidth:d.weight,fill:'none',strokeDasharray:d.dashed?'6 4':undefined};
  if(d.kind==='rect') {
    const radii=d.radii;
    if(radii&&radii.some(radius=>radius>0))return <path {...props} d={roundedRectPath(d.w,d.h,radii)}/>;
    return <rect width={d.w} height={d.h} rx={d.radius} {...props}/>;
  }
  if(d.kind==='ellipse') {
    const start=d.arcStart??0,end=d.arcEnd??360;
    if(end-start>0.1&&Math.abs(end-start)<359.9){
      const arc=ellipseArc(d,start,end);
      return <g><path d={arc.pie} fill={fill} stroke="none"/><path d={arc.arc} {...lineProps}/></g>;
    }
    return <ellipse cx={d.w/2} cy={d.h/2} rx={d.w/2} ry={d.h/2} {...props}/>;
  }
  if(d.kind==='svg') return <image width={d.w} height={d.h} href={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(d.svg)}/>;
  if(d.kind==='text') return <foreignObject width={d.w} height={d.h}>
    <div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',color:d.stroke,fontWeight:d.bold?700:400,fontSize:d.fontSize,
      lineHeight:1.2,textAlign:d.align==='middle'?'center':d.align==='end'?'right':'left'}}>{d.text}</div></foreignObject>;
  const local=(loop:Anchor[])=>loop.map(p=>({x:p.x*d.w/100,y:p.y*d.h/100,dx:p.dx*d.w/100,dy:p.dy*d.h/100,
    ix:p.ix===undefined?undefined:p.ix*d.w/100,iy:p.iy===undefined?undefined:p.iy*d.h/100}));
  const points=local(d.points);
  const pathText=useMemo(()=>{
    const loops=[d.points,...(d.subpaths??[])].map(local);
    return loops.map((loop,index)=>pathData(loop,index===0?d.closed:true)).join(' ');
  },[d.points,d.subpaths,d.w,d.h,d.closed]);
  const last=points.at(-1), previous=points.at(-2);
  const pressure=d.pressures&&d.pressures.length===d.points.length&&d.points.length<=400
    ? pressurePathData(points,d.pressures,d.weight):'';
  if(pressure)return <><path d={pressure} fill={d.stroke} stroke="none" opacity={d.opacity}/></>;
  return <><path {...props} fillRule="evenodd" fill={d.closed?fill:'none'} d={pathText}/>
    {d.kind==='arrow' && last && previous && <path transform={'translate('+last.x+' '+last.y+') rotate('+Math.atan2(last.y-previous.y,last.x-previous.x)*180/Math.PI+')'} d="M 0 0 L -12 -5 L -12 5 Z" fill={d.stroke}/>}</>;
}
export function DrawingNode({data,selected}:NodeProps<ShapeNode>) {
  const d=data.drawing;
  const flow=useReactFlow();
  const gesture=useRef<{start:Point;sx:number;sy:number;rotate:boolean}|null>(null);
  const [box,setBox]=useState<Drawing|null>(null);
  const shown=box??d;
  const transform=(ev:ReactPointer)=>{
    const g=gesture.current;if(!g)return null;
    const p=flow.screenToFlowPosition({x:ev.clientX,y:ev.clientY});
    if(!g.rotate)return {...d,...resizeCorner(d,{x:p.x-g.start.x,y:p.y-g.start.y},g.sx,g.sy,ev.shiftKey||d.kind==='svg',ev.altKey)};
    const angle=(pt:Point)=>Math.atan2(pt.y-d.y-d.h/2,pt.x-d.x-d.w/2)*180/Math.PI;
    const rotation=d.rotation+angle(p)-angle(g.start);
    return {...d,rotation:ev.shiftKey?Math.round(rotation/15)*15:rotation};
  };
  const stopTransform=()=>{gesture.current=null;setBox(null);};
  useEffect(()=>{
    if(!box)return;
    const cancel=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();stopTransform();}};
    window.addEventListener('keydown',cancel,true);window.addEventListener('blur',stopTransform);
    return ()=>{window.removeEventListener('keydown',cancel,true);window.removeEventListener('blur',stopTransform);};
  },[Boolean(box)]);
  const [draft,setDraft]=useState<Drawing|null>(null);
  const [editing,setEditing]=useState(()=>pendingTextFocus===d.id);
  const [text,setText]=useState(d.text);
  const editor=useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(()=>{
    if(!editing)return;
    if(pendingTextFocus===d.id)pendingTextFocus=null;
    const field=editor.current;
    field?.focus();field?.setSelectionRange(field.value.length,field.value.length);
    let frame=0;
    const focusWhenMeasured=()=>{
      if(!field?.isConnected)return;
      if(getComputedStyle(field).visibility==='hidden'){frame=requestAnimationFrame(focusWhenMeasured);return;}
      field.focus({preventScroll:true});
    };
    frame=requestAnimationFrame(focusWhenMeasured);
    return ()=>cancelAnimationFrame(frame);
  },[editing,d.id]);
  useEffect(()=>{
    if(!selected||editing||d.kind!=='text'||d.source)return;
    const key=(e:KeyboardEvent)=>{
      const sel=useCatenaStore.getState().selection;
      if(sel.kind!=='drawings'||sel.drawingIds?.length!==1||document.querySelector('dialog[open]')||
        isTextEditingElement(document.activeElement)||document.activeElement?.closest('button,summary,a[href]')||
        e.ctrlKey||e.metaKey||e.altKey||e.defaultPrevented)return;
      const ime=isCompositionKey(e)||e.key==='Process';
      if(!ime&&e.key!=='Enter'&&(e.key.length!==1||e.code==='Space'))return;
      if(!ime)e.preventDefault();
      e.stopPropagation();setText(d.text+(ime||e.key==='Enter'?'':e.key));setEditing(true);
    };
    document.addEventListener('keydown',key,true);
    return ()=>document.removeEventListener('keydown',key,true);
  },[selected,editing,d]);
  const svg=useRef<SVGSVGElement>(null);
  const {zoom}=useViewport();
  const uid=useId().replace(/:/g,'');
  const gradientId=`grad-${d.id}-${uid}`;
  const [nodeEdit,setNodeEdit]=useState(false);
  const [networkEdit,setNetworkEdit]=useState(false);
  const [selectedNodes,setSelectedNodes]=useState<number[]>([]);
  const [activeLoop,setActiveLoop]=useState(0);
  const current=draft??d;
  const loopPoints=activeLoop===0?current.points:(current.subpaths?.[activeLoop-1]??[]);
  const loopDrawing={...current,points:loopPoints,closed:activeLoop===0?current.closed:true};
  const replaceLoop=(base:Drawing,points:Anchor[]):Drawing=>activeLoop===0?{...base,points}
    :{...base,subpaths:(base.subpaths??[]).map((loop,index)=>index===activeLoop-1?points:loop)};
  const [marquee,setMarquee]=useState<{x1:number;y1:number;x2:number;y2:number}|null>(null);
  const marqueeStart=useRef<Point|null>(null);
  const nodeDrag=useRef<{start:{x:number;y:number};origin:Drawing;indexes:number[];handle:'in'|'out'|null}|null>(null);
  const networkDrag=useRef<{id:string;start:{x:number;y:number};origin:Drawing}|null>(null);
  const localPercent=(ev:{clientX:number;clientY:number})=>{
    const matrix=svg.current?.getScreenCTM();
    if(!matrix)return null;
    const p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(matrix.inverse());
    return {x:p.x*100/current.w,y:p.y*100/current.h,px:p.x,py:p.y};
  };
  const exitNodes=()=>{setNodeEdit(false);setSelectedNodes([]);setActiveLoop(0);setDraft(null);};
  const beginNodes=()=>{
    if(!selected||d.source||d.network||d.kind==='svg'||d.kind==='text')return;
    if(d.kind==='rect'||d.kind==='ellipse')dispatch('edit',{items:[shapeToPath(d)]});
    setNodeEdit(true);setSelectedNodes([]);setActiveLoop(0);setDraft(null);
  };
  const computeNode=(ev:ReactPointer<Element>)=>{
    const drag=nodeDrag.current;if(!drag)return null;
    const p=localPercent(ev);if(!p)return null;
    if(drag.handle){
      const dx=p.x-drag.origin.points[drag.indexes[0]].x;
      const dy=p.y-drag.origin.points[drag.indexes[0]].y;
      return {...drag.origin,points:drag.origin.points.map((anchor,index)=>index===drag.indexes[0]
        ?{...anchor,dx,dy,ix:-dx,iy:-dy}:anchor)};
    }
    return moveAnchors(drag.origin,drag.indexes,{x:p.x-drag.start.x,y:p.y-drag.start.y});
  };
  const startNode=(ev:ReactPointer<Element>,index:number,handle:'in'|'out'|null=null)=>{
    ev.stopPropagation();try{ev.currentTarget.setPointerCapture(ev.pointerId);}catch{/* synthetic pen/touch */}
    let indexes=selectedNodes;
    if(handle)indexes=[index];
    else if(!selectedNodes.includes(index)){indexes=ev.shiftKey?[...selectedNodes,index]:[index];setSelectedNodes(indexes);}
    else if(ev.shiftKey){indexes=selectedNodes.filter(item=>item!==index);setSelectedNodes(indexes);if(!indexes.length)return;}
    const start=localPercent(ev);if(!start)return;
    nodeDrag.current={start:{x:start.x,y:start.y},origin:loopDrawing,indexes,handle};
    setDraft(current);
  };
  const updateNode=(ev:ReactPointer<Element>)=>{const next=computeNode(ev);if(next)setDraft(replaceLoop(current,next.points));};
  const finishNode=(ev:ReactPointer<Element>)=>{
    const next=computeNode(ev);nodeDrag.current=null;setDraft(null);
    if(next&&next!==d)dispatch('edit',{items:[replaceLoop(current,next.points)]});
  };
  const applyToSelected=(fn:(drawing:Drawing,index:number)=>Drawing)=>{
    if(!selectedNodes.length)return;
    let next=loopDrawing;
    for(const index of selectedNodes)next=fn(next,index);
    dispatch('edit',{items:[replaceLoop(current,next.points)]});
  };
  const computeNetwork=(ev:ReactPointer<Element>)=>{
    const drag=networkDrag.current;if(!drag)return null;
    const p=localPercent(ev);if(!p)return null;
    const dx=p.x-drag.start.x,dy=p.y-drag.start.y;
    return {...drag.origin,network:{...drag.origin.network!,nodes:drag.origin.network!.nodes.map(node=>
      node.id===drag.id?{...node,x:Math.max(-50,Math.min(150,node.x+dx)),y:Math.max(-50,Math.min(150,node.y+dy))}:node)}};
  };
  const startNetworkNode=(ev:ReactPointer<Element>,id:string)=>{
    ev.stopPropagation();ev.currentTarget.setPointerCapture(ev.pointerId);
    const start=localPercent(ev);if(!start)return;
    networkDrag.current={id,start:{x:start.x,y:start.y},origin:current};setDraft(current);
  };
  const finishNetwork=(ev:ReactPointer<Element>)=>{
    const next=computeNetwork(ev);networkDrag.current=null;setDraft(null);
    if(next)dispatch('edit',{items:[next]});
  };
  const splitNetworkEdge=(ev:ReactMouse<SVGLineElement>,index:number)=>{
    ev.stopPropagation();
    const network=current.network;if(!network)return;
    const edge=network.edges[index];if(!edge)return;
    const from=network.nodes.find(node=>node.id===edge.from);
    const to=network.nodes.find(node=>node.id===edge.to);
    if(!from||!to)return;
    const id=`n-${crypto.randomUUID()}`;
    dispatch('edit',{items:[{...current,network:{
      nodes:[...network.nodes,{id,x:(from.x+to.x)/2,y:(from.y+to.y)/2}],
      edges:[...network.edges.slice(0,index),{from:edge.from,to:id},{from:id,to:edge.to},...network.edges.slice(index+1)]
    }}]});
  };
  const marqueeDown=(ev:ReactPointer<Element>)=>{    if(ev.button!==0)return;
    const point=localPercent(ev);if(!point)return;
    ev.stopPropagation();ev.currentTarget.setPointerCapture(ev.pointerId);
    marqueeStart.current={x:point.px,y:point.py};
    setMarquee({x1:point.px,y1:point.py,x2:point.px,y2:point.py});
  };
  const marqueeMove=(ev:ReactPointer<Element>)=>{
    if(!marqueeStart.current)return;
    const point=localPercent(ev);if(!point)return;
    setMarquee(prev=>prev?{...prev,x2:point.px,y2:point.py}:prev);
  };
  const marqueeEnd=(ev:ReactPointer<Element>)=>{
    const start=marqueeStart.current;const point=localPercent(ev);
    if(!start||!point)return;
    const left=Math.min(start.x,point.px),right=Math.max(start.x,point.px);
    const top=Math.min(start.y,point.py),bottom=Math.max(start.y,point.py);
    const pad=32/zoom;
    const hits=loopPoints.flatMap((anchorPoint,index)=>{
      const x=anchorPoint.x*current.w/100,y=anchorPoint.y*current.h/100;
      return x>=left-pad&&x<=right+pad&&y>=top-pad&&y<=bottom+pad?[index]:[];
    });
    setSelectedNodes(ev.shiftKey?[...new Set([...selectedNodes,...hits])]:hits);
    setMarquee(null);marqueeStart.current=null;
  };
  useEffect(()=>{
    if(!nodeEdit)return;
    const onKey=(event:KeyboardEvent)=>{
      if(isTextEditingElement(document.activeElement))return;
      if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();exitNodes();return;}
      if(event.key==='Tab'&&current.points.length){
        event.preventDefault();event.stopImmediatePropagation();
        const direction=event.shiftKey?-1:1;
        const at=selectedNodes[0]??-1;
        setSelectedNodes([(at+direction+current.points.length)%current.points.length]);
        return;
      }
      if(event.key.startsWith('Arrow')&&selectedNodes.length){
        event.preventDefault();event.stopImmediatePropagation();
        const step=(event.shiftKey?10:1)/zoom;
        const delta={x:event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,
          y:event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0};
        const next=moveAnchors(loopDrawing,selectedNodes,{x:delta.x*100/current.w,y:delta.y*100/current.h});
        dispatch('edit',{items:[replaceLoop(current,next.points)]});
        return;
      }
      if((event.key==='Delete'||event.key==='Backspace')&&selectedNodes.length){
        event.preventDefault();event.stopImmediatePropagation();
        const next=removeAnchors(loopDrawing,selectedNodes);
        if(next!==loopDrawing){dispatch('edit',{items:[replaceLoop(current,next.points)]});setSelectedNodes([]);}
      }
    };
    document.addEventListener('keydown',onKey,true);
    return()=>document.removeEventListener('keydown',onKey,true);
  },[nodeEdit,selectedNodes,current,zoom]);
  useEffect(()=>{
    if(!nodeEdit)return;
    const onDouble=(event:MouseEvent)=>{
      const target=event.target as Element|null;
      if(target?.closest('.drawing-node'))return;
      event.preventDefault();event.stopImmediatePropagation();exitNodes();
    };
    document.addEventListener('dblclick',onDouble,true);
    return()=>document.removeEventListener('dblclick',onDouble,true);
  },[nodeEdit]);
  useEffect(()=>{if(!selected){setNodeEdit(false);setSelectedNodes([]);setNetworkEdit(false);}},[selected]);
  useEffect(()=>{
    if(!networkEdit)return;
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();setNetworkEdit(false);}
    };
    document.addEventListener('keydown',onKey,true);
    return()=>document.removeEventListener('keydown',onKey,true);
  },[networkEdit]);
  const single=useCatenaStore(s=>s.selection.cardIds.length+(s.selection.drawingIds?.length??0)===1);
  const canResize=single&&selected&&!editing&&!nodeEdit&&!networkEdit&&!d.source&&!d.points.some(p=>p.binding);
  const localAnchors=loopPoints.map(p=>({...p,
    x:p.x*current.w/100,y:p.y*current.h/100,
    dx:p.dx*current.w/100,dy:p.dy*current.h/100,
    ix:p.ix===undefined?undefined:p.ix*current.w/100,
    iy:p.iy===undefined?undefined:p.iy*current.h/100}));
  const insertOnSegment=(ev:ReactMouse<SVGPathElement>)=>{
    ev.stopPropagation();
    const point=localPercent(ev);if(!point)return;
    const near=nearestSegment(loopDrawing,{x:point.x*current.w/100,y:point.y*current.h/100});
    const next=insertAnchor(loopDrawing,near.index,near.t);
    dispatch('edit',{items:[replaceLoop(current,next.points)]});setSelectedNodes([near.index+1]);
  };
  return <><div data-kind={d.kind} data-node-edit={nodeEdit?'true':undefined} className={'drawing-node'+(selected?' selected':'')+(nodeEdit?' node-editing':'')} style={{position:'relative',width:shown.w,height:shown.h,transform:'translate('+(shown.x-d.x)+'px,'+(shown.y-d.y)+'px) rotate('+shown.rotation+'deg)'}} onDoubleClick={ev=>{
    ev.stopPropagation();
    if(d.kind==='text'&&!d.source){setText(d.text);setEditing(true);return;}
    if(d.network){setNetworkEdit(value=>!value);setNodeEdit(false);setSelectedNodes([]);return;}
    if(d.source||d.kind==='svg')return;
    if(nodeEdit)exitNodes();else beginNodes();
  }}>
    {editing ? <textarea ref={editor} aria-label="编辑图形文字" className="nodrag nopan" value={text} onChange={e=>setText(e.target.value)}
      onKeyDown={e=>{if(e.key==='Escape'&&!isCompositionKey(e.nativeEvent)){e.preventDefault();e.stopPropagation();e.currentTarget.closest<HTMLElement>('.canvas-surface')?.focus();}}}
      onBlur={()=>{if(text!==d.text)dispatch('edit',{items:[{...d,text}]});setEditing(false);}}/> :
    <svg ref={svg} width="100%" height="100%" viewBox={'0 0 '+d.w+' '+d.h} preserveAspectRatio="none" overflow="visible"
      onPointerMove={ev=>{if(nodeDrag.current)updateNode(ev);if(networkDrag.current)setDraft(computeNetwork(ev));}}
      onPointerUp={ev=>{if(nodeDrag.current)finishNode(ev);else if(networkDrag.current)finishNetwork(ev);}}
      onPointerCancel={()=>{nodeDrag.current=null;networkDrag.current=null;setDraft(null);}}>
      <g opacity={d.opacity}>
        {current.network ? <>
          {current.network.edges.map((edge,index)=>{
            const from=current.network!.nodes.find(node=>node.id===edge.from);
            const to=current.network!.nodes.find(node=>node.id===edge.to);
            if(!from||!to)return null;
            return <g key={index}>
              <line className="vector-network-edge-hit" x1={from.x*d.w/100} y1={from.y*d.h/100}
                x2={to.x*d.w/100} y2={to.y*d.h/100} stroke="transparent" strokeWidth={14/zoom}
                onDoubleClick={networkEdit?ev=>splitNetworkEdge(ev,index):undefined}/>
              <line className="vector-network-edge" x1={from.x*d.w/100} y1={from.y*d.h/100}
                x2={to.x*d.w/100} y2={to.y*d.h/100} stroke={d.stroke} strokeWidth={d.weight} strokeDasharray={d.dashed?'6 4':undefined}
                pointerEvents="none"/>;
            </g>;
          })}
          {current.network.nodes.map(node=><g key={node.id}>
            {networkEdit&&<circle className="vector-network-hit nodrag nopan" cx={node.x*d.w/100} cy={node.y*d.h/100} r={12/zoom} fill="transparent"
              onPointerDown={ev=>startNetworkNode(ev,node.id)} onPointerMove={ev=>{if(networkDrag.current)setDraft(computeNetwork(ev));}}
              onPointerUp={ev=>{if(networkDrag.current)finishNetwork(ev);}}/>}
            <circle className="vector-network-node" cx={node.x*d.w/100} cy={node.y*d.h/100}
              r={4/zoom} fill={d.fill} stroke={d.stroke} strokeWidth={1.5/zoom}
              pointerEvents={networkEdit?'none':undefined}/>
          </g>)}
        </> : <>
          <defs>
            {current.fillType==='linear'&&<linearGradient id={gradientId} gradientTransform={`rotate(${current.gradientAngle??0} .5 .5)`}>
              <stop offset="0" stopColor={current.gradientFrom??current.fill}/>
              <stop offset="1" stopColor={current.gradientTo??current.stroke}/>
            </linearGradient>}
            {current.fillType==='radial'&&<radialGradient id={gradientId}>
              <stop offset="0" stopColor={current.gradientFrom??current.fill}/>
              <stop offset="1" stopColor={current.gradientTo??current.stroke}/>
            </radialGradient>}
          </defs>
          <Graphic d={current} gradientId={gradientId}/>
        </>}
      </g>
      {nodeEdit&&!d.network&&<rect className="vector-marquee-hit nodrag nopan" x={0} y={0} width={current.w} height={current.h} fill="transparent"
        onPointerDown={marqueeDown} onPointerMove={marqueeMove} onPointerUp={marqueeEnd}
        onPointerCancel={()=>{setMarquee(null);marqueeStart.current=null;}}/>}
      {nodeEdit&&<path className="vector-hit nodrag nopan" d={pathData(localAnchors,current.closed)}
        fill="none" stroke="transparent" strokeWidth={14/zoom} onDoubleClick={insertOnSegment}
        onPointerDown={marqueeDown} onPointerMove={marqueeMove} onPointerUp={marqueeEnd}/>}
      {nodeEdit&&loopPoints.map((p,i)=>{
        // Large figures: while dragging, only the selected anchors stay in the
        // DOM. The path still updates live; this keeps 1000 anchors near 60fps.
        if(draft&&!selectedNodes.includes(i))return null;
        const x=p.x*current.w/100,y=p.y*current.h/100;
        const incoming=inHandle(p),ix=x+incoming.x*current.w/100,iy=y+incoming.y*current.h/100;
        const ox=x+p.dx*current.w/100,oy=y+p.dy*current.h/100;
        const active=selectedNodes.includes(i);
        return <g key={i} className="nodrag nopan vector-anchor-group" data-index={i}>
          {active&&<>
            <line x1={ix} y1={iy} x2={ox} y2={oy} stroke="#527363" strokeWidth={1/zoom}/>
            <circle className="vector-handle" data-handle="in" cx={ix} cy={iy} r={3.5/zoom} fill="#527363" onPointerDown={ev=>startNode(ev,i,'in')}/>
            <circle className="vector-handle" data-handle="out" cx={ox} cy={oy} r={3.5/zoom} fill="#527363" onPointerDown={ev=>startNode(ev,i,'out')}/>
          </>}
          <circle className="vector-anchor-hit" cx={x} cy={y} r={12/zoom} fill="transparent" onPointerDown={ev=>startNode(ev,i)}/>
          <circle className="vector-anchor" data-index={i} data-smooth={isSmooth(p)} data-selected={active}
            cx={x} cy={y} r={(active?5.5:4.5)/zoom} fill={active?'#7a3b2e':'white'} stroke="#7a3b2e" strokeWidth={1.5/zoom}
            onPointerDown={ev=>startNode(ev,i)}/>
        </g>;
      })}
      {marquee&&<rect className="vector-marquee" pointerEvents="none"
        x={Math.min(marquee.x1,marquee.x2)} y={Math.min(marquee.y1,marquee.y2)}
        width={Math.abs(marquee.x2-marquee.x1)} height={Math.abs(marquee.y2-marquee.y1)}
        fill="rgba(122, 59, 46, .08)" stroke="#7a3b2e" strokeWidth={1/zoom}/>}
    </svg>}
    {d.network&&<div className="vector-network-badge">网络 · {networkEdit?'编辑':'只读'}</div>}
    {canResize&&[[-1,-1],[1,-1],[-1,1],[1,1],[0,-1]].map(([sx,sy])=><button type="button" key={sx+':'+sy}
      aria-label={sx===0?'旋转图形':'缩放图形 '+sx+' '+sy} className="drawing-transform nodrag nopan"
      style={{left:sx===0?'50%':sx<0?'0%':'100%',top:sx===0?'calc(-20px / var(--canvas-zoom,1))':sy<0?'0%':'100%',
        borderRadius:sx===0?'50%':0,cursor:sx===0?'crosshair':sx===sy?'nwse-resize':'nesw-resize'}}
      onClick={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onPointerDown={ev=>{
        ev.preventDefault();ev.stopPropagation();ev.currentTarget.setPointerCapture(ev.pointerId);
        gesture.current={start:flow.screenToFlowPosition({x:ev.clientX,y:ev.clientY}),sx,sy,rotate:sx===0};setBox(d);
      }} onPointerMove={ev=>{const next=transform(ev);if(next)setBox(next);}}
      onPointerUp={ev=>{const next=transform(ev);if(next)dispatch('edit',{items:[next]});stopTransform();}}
      onLostPointerCapture={stopTransform} onPointerCancel={stopTransform}/>)}
    {networkEdit&&d.network&&<div className="vector-toolbar nodrag nopan" data-testid="network-toolbar" onPointerDown={ev=>ev.stopPropagation()}>
      <span>{current.network?.nodes.length ?? 0} 节点 · {current.network?.edges.length ?? 0} 边</span>
      <span>拖动节点 · 双击边拆边</span>
      <button data-testid="network-done" onClick={()=>setNetworkEdit(false)}>完成</button>
    </div>}
    {nodeEdit&&<div className="vector-toolbar nodrag nopan" data-testid="vector-toolbar" onPointerDown={ev=>ev.stopPropagation()}>
      <span>{loopPoints.length} 节点 · {selectedNodes.length} 选中</span>
      {current.subpaths?.length?<>{[0,...current.subpaths.map((_,index)=>index+1)].slice(0,6).map(index=>
        <button key={index} data-testid={`vector-loop-${index}`} aria-pressed={activeLoop===index}
          onClick={()=>{setActiveLoop(index);setSelectedNodes([]);}}>{index===0?'主轮廓':`轮廓 ${index+1}`}</button>
      )}</>:null}
      {selectedNodes.length===1&&loopPoints[selectedNodes[0]]&&<>
        <VecNumber label="锚点 X" value={loopPoints[selectedNodes[0]].x}
          onCommit={value=>dispatch('edit',{items:[replaceLoop(current,loopPoints.map((anchorItem,index)=>index===selectedNodes[0]?{...anchorItem,x:value}:anchorItem))]})}/>
        <VecNumber label="锚点 Y" value={loopPoints[selectedNodes[0]].y}
          onCommit={value=>dispatch('edit',{items:[replaceLoop(current,loopPoints.map((anchorItem,index)=>index===selectedNodes[0]?{...anchorItem,y:value}:anchorItem))]})}/>
      </>}
      <button data-testid="vector-smooth" disabled={!selectedNodes.length} onClick={()=>applyToSelected(smoothAnchor)}>平滑</button>
      <button data-testid="vector-corner" disabled={!selectedNodes.length} onClick={()=>applyToSelected(cornerAnchor)}>角点</button>
      <button data-testid="vector-close" aria-pressed={current.closed} onClick={()=>dispatch('edit',{items:[{...current,closed:!current.closed}]})}>{current.closed?'断开':'闭合'}</button>
      <button data-testid="vector-delete" disabled={!selectedNodes.length} onClick={()=>{
        const next=removeAnchors(loopDrawing,selectedNodes);
        if(next!==loopDrawing){dispatch('edit',{items:[replaceLoop(current,next.points)]});setSelectedNodes([]);}
      }}>删除节点</button>
      <button data-testid="vector-done" onClick={exitNodes}>完成</button>
    </div>}
  </div></>;
}

function VecNumber({label,value,onCommit}:{label:string;value:number;onCommit:(value:number)=>void}) {
  const [draft,setDraft]=useState(value.toFixed(1));
  useEffect(()=>setDraft(value.toFixed(1)),[value]);
  const commit=()=>{
    const next=Number(draft);
    if(Number.isFinite(next)&&next!==value)onCommit(Math.max(-1000,Math.min(1000,next)));
    else setDraft(value.toFixed(1));
  };
  return <label className="vector-xy">{label.endsWith('X')?'X':'Y'}
    <input aria-label={label} value={draft} onChange={event=>setDraft(event.target.value)} onBlur={commit}
      onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();if(event.key==='Escape'){setDraft(value.toFixed(1));event.currentTarget.blur();}}}/>
  </label>;
}

export function useDrawingStudio() {
  const {project,selection}=useCatenaStore();
  const flow=useReactFlow();
  const all=project.drawings??[];
  const selected=all.filter(d=>selection.drawingIds?.includes(d.id));
  const item=selected.length===1?resolvedDrawing(selected[0],all):null;
  const [tool,setTool]=useState<DrawingKind|null>(null);
  const [points,setPoints]=useState<Anchor[]>([]);
  const [continueId,setContinueId]=useState<string|null>(null);
  const [tip,setTip]=useState<Point|null>(null);
  const [modifiers,setModifiers]=useState({shift:false,center:false});
  const [error,setError]=useState('');
  const [pressures,setPressures]=useState<number[]>([]);
  const [booleanPending,setBooleanPending]=useState(false);
  const [booleanProgress,setBooleanProgress]=useState(0);
  const booleanWorker=useRef<Worker|null>(null);
  const [templateName,setTemplateName]=useState('研究模板');
  const menu=useRef<HTMLDetailsElement>(null), input=useRef<HTMLInputElement>(null), overlay=useRef<SVGSVGElement>(null);
  const vectorInput=useRef<HTMLInputElement>(null);
  const down=useRef<Point|null>(null);
  const cancel=()=>{setTool(null);setPoints([]);setPressures([]);setTip(null);setContinueId(null);down.current=null;};
  const finishPath=()=>{
    if(points.length>=2){
      const shape=fitted('path',points);
      const ink=pressures.length===points.length&&pressures.some(value=>value<0.999)?pressures:undefined;
      const base=continueId?all.find(d=>d.id===continueId):null;
      if(base&&!base.source)dispatch('edit',{items:[{...base,x:shape.x,y:shape.y,w:shape.w,h:shape.h,points:shape.points,pressures:ink,closed:false}]});
      else dispatch('edit',{items:[{...shape,pressures:ink}]});
    }
    cancel();
  };
  const startContinue=()=>{
    if(!item||item.kind!=='path'||item.closed||item.source)return;
    const flowPoints=item.points.map(p=>({x:item.x+p.x*item.w/100,y:item.y+p.y*item.h/100,
      dx:p.dx*item.w/100,dy:p.dy*item.h/100,
      ix:p.ix===undefined?undefined:p.ix*item.w/100,iy:p.iy===undefined?undefined:p.iy*item.h/100}));
    setTool('path');setContinueId(item.id);setPoints(flowPoints);setPressures(item.pressures??item.points.map(()=>1));setTip(null);
  };
  const snapPoint=(raw:Point,last:Point|undefined,constrain:boolean)=>{
    let point={...raw};
    if(constrain&&last){
      const dx=point.x-last.x,dy=point.y-last.y,len=Math.hypot(dx,dy);
      const angle=Math.round(Math.atan2(dy,dx)/(Math.PI/4))*(Math.PI/4);
      point={x:last.x+Math.cos(angle)*len,y:last.y+Math.sin(angle)*len};
    }else{
      point={x:Math.round(point.x/10)*10,y:Math.round(point.y/10)*10};
    }
    let best:Point|null=null,bestDistance=8/flow.getZoom();
    for(const drawing of all){
      if(drawing.id===continueId||drawing.source||drawing.kind==='text')continue;
      for(const anchorPoint of drawing.points){
        const candidate={x:drawing.x+anchorPoint.x*drawing.w/100,y:drawing.y+anchorPoint.y*drawing.h/100};
        const distance=Math.hypot(candidate.x-point.x,candidate.y-point.y);
        if(distance<bestDistance){best=candidate;bestDistance=distance;}
      }
    }
    return best??point;
  };
  function command(id:string,label:string,fn:(s:CatenaStoreState,p:Payload)=>void):ActionDefinition<CatenaStoreState> {
    return {id:'drawing.'+id,label,group:'研究画布',palette:false,shortcut:'',available:s=>s.mode==='canvas',run:(s,p)=>fn(s,p??{})};
  }
  const center=()=>{const b=document.querySelector('.canvas-surface')!.getBoundingClientRect();return flow.screenToFlowPosition({x:b.left+b.width/2,y:b.top+b.height/2});};
  useLayoutEffect(()=>ACTION_REGISTRY.attachScope('drawings',[
    command('tool','选择绘制工具',(_,p)=>{cancel();setError('');if(menu.current)menu.current.open=false;if(p.kind==='svg')input.current?.click();else setTool(p.kind??null);}),
    command('edit','修改画布图形',(s,p)=>{if(p.items?.length)s.editDrawings('编辑画布图形',p.items);}),
    command('select','选中图形',(s,p)=>s.selectDrawings(p.ids??[],p.cardIds)),
    command('remove','移除图形',(s)=>s.editDrawings('移除图形',[],s.selection.drawingIds)),
    command('finish','完成路径',finishPath),command('cancel','取消绘制',cancel),
    command('continue','继续路径',()=>startContinue()),
    command('boolean','布尔运算',(s,p)=>{
      if(!p.operation)return;
      const closed=selected.filter(d=>d.kind==='path'&&d.closed&&!d.source).map(d=>resolvedDrawing(d,all));
      if(closed.length!==2)return;
      const anchorCount=closed.reduce((total,drawing)=>total+drawing.points.length+(drawing.subpaths?.reduce((sum,loop)=>sum+loop.length,0)??0),0);
      if(anchorCount>2000&&!window.confirm(`布尔运算包含 ${anchorCount} 个锚点，将放到后台计算。继续？`))return;
      const [a,b]=closed;
      const ids=closed.map(d=>d.id);
      const worker=new Worker(new URL('../../engines/booleanWorker.ts',import.meta.url),{type:'module'});
      booleanWorker.current?.terminate();booleanWorker.current=worker;setBooleanPending(true);setBooleanProgress(0);
      worker.onmessage=(event:MessageEvent<{type?:'progress';percent?:number;phase?:string;ok?:boolean;contours?:Array<Array<[number,number]>>;box?:{x:number;y:number;w:number;h:number};error?:string}>)=>{
        const reply=event.data;
        if(reply.type==='progress'){setBooleanProgress(reply.percent??0);return;}
        worker.terminate();if(booleanWorker.current===worker)booleanWorker.current=null;
        setBooleanPending(false);setBooleanProgress(0);
        if(!reply.ok||!reply.contours?.length||!reply.box){setError(reply.error??'布尔运算失败');return;}
        const box=reply.box;
        const toAnchors=(ring:Array<[number,number]>)=>ring.map(([x,y])=>({x:(x-box.x)*100/box.w,y:(y-box.y)*100/box.h,dx:0,dy:0}));
        const shape={...newDrawing('path',{x:box.x,y:box.y}),w:box.w,h:box.h,closed:true,
          fill:a.fill,stroke:a.stroke,weight:a.weight,dashed:a.dashed,opacity:a.opacity,fillType:a.fillType,
          gradientFrom:a.gradientFrom,gradientTo:a.gradientTo,gradientAngle:a.gradientAngle};
        s.editDrawings('布尔运算',[{...shape,points:toAnchors(reply.contours[0]),subpaths:reply.contours.slice(1).map(toAnchors)}],ids);
      };
      worker.onerror=()=>{worker.terminate();if(booleanWorker.current===worker)booleanWorker.current=null;setBooleanPending(false);setError('布尔运算失败');};
      worker.postMessage({a,b,operation:p.operation});
    }),
    command('outline','描边转填充',(s)=>{      if(!item||item.kind!=='path'||!item.closed||item.weight<=0||item.subpaths?.length)return;
      const contours=strokeOutlineContours(flattenDrawing(item)[0],item.weight);
      if(contours.length!==2)return;
      const box=bounds(contours);
      const toAnchors=(ring:Array<[number,number]>)=>ring.map(([x,y])=>({x:(x-box.x)*100/box.w,y:(y-box.y)*100/box.h,dx:0,dy:0}));
      s.editDrawings('描边转填充',[{...newDrawing('path',{x:box.x,y:box.y}),w:box.w,h:box.h,closed:true,
        points:toAnchors(contours[0]),subpaths:[toAnchors(contours[1])],
        fill:item.stroke,stroke:item.stroke,weight:0,opacity:item.opacity,name:`描边 · ${item.name}`}],[item.id]);
    }),
    command('network','转为网络',(s)=>{
      if(!item||item.kind!=='path'||item.network)return;
      const nodes=item.points.map((point,index)=>({id:`n${index}`,x:point.x,y:point.y}));
      const edges=nodes.map((node,index)=>({from:node.id,to:nodes[(index+1)%nodes.length].id}));
      s.editDrawings('转为网络',[{...item,network:{nodes,edges}}],[]);
    }),
    command('exportSvg','导出 SVG',()=>{
      const items=selected.length?selected.map(d=>resolvedDrawing(d,all)):all;
      if(!items.length)return;
      downloadProjectFile('Catena-研究图.svg',new Blob([drawingsToSvg(items)],{type:'image/svg+xml;charset=utf-8'}));
    }),
    command('template','保存图形模板',(s,p)=>{if(selected.length && p.name?.trim())s.editDrawings('保存图形模板',[],[],{id:crypto.randomUUID(),name:p.name.trim(),items:selected.map(d=>({...resolvedDrawing(d,all),master:false,source:undefined,assembly:undefined,instanceSet:undefined}))});}),
    command('insert','插入模板',(s,p)=>{const t=s.project.drawingTemplates?.find(t=>t.id===p.name);if(!t)return;
      const pos=center(),x=Math.min(...t.items.map(d=>d.x)),y=Math.min(...t.items.map(d=>d.y));
      s.editDrawings('插入模板',t.items.map(d=>({...d,id:crypto.randomUUID(),x:pos.x+d.x-x,y:pos.y+d.y-y})));if(menu.current)menu.current.open=false;}),
    command('master','设为主组件',(s)=>{
      if(!selected.length || selected.some(d=>d.source||d.master))return;
      const assembly=selected.length>1?crypto.randomUUID():undefined;
      s.editDrawings('设为主组件',selected.map(d=>({...d,master:true,assembly})));
    }),
    command('instance','插入组件实例',(s,p)=>{
      const m=all.find(d=>d.id===p.name&&d.master);if(!m)return;
      const members=m.assembly?all.filter(d=>d.assembly===m.assembly):[m];
      const offset=Math.max(...members.map(d=>d.x+d.w))-Math.min(...members.map(d=>d.x))+24;
      const instanceSet=m.assembly?crypto.randomUUID():undefined;
      s.editDrawings('插入组件实例',members.map(d=>({...d,id:crypto.randomUUID(),x:d.x+offset,source:d.id,master:false,assembly:undefined,instanceSet})));
      if(menu.current)menu.current.open=false;
    }),
    command('detach','解除联动',(s)=>{if(item?.source)s.editDrawings('解除实例联动',(item.instanceSet?all.filter(d=>d.instanceSet===item.instanceSet):[item]).map(d=>({...resolvedDrawing(d,all),source:undefined,instanceSet:undefined})));}),
  ]));
  useEffect(()=>{if(!tool)return;
    const keys=(e:KeyboardEvent)=>{if(document.querySelector('dialog[open]') || e.isComposing || (e.target instanceof Element && e.target.closest('input,textarea,select')))return;
      if(e.key==='Escape'||(tool==='path'&&e.key==='Enter')){e.preventDefault();e.stopImmediatePropagation();dispatch(e.key==='Escape'?'cancel':'finish');}};
    document.addEventListener('keydown',keys,true);return()=>document.removeEventListener('keydown',keys,true);
  },[tool]);
  async function importFile(file:File,pos:Point) {
    const projectId=project.id;
    try {
      if(file.size>3*1024*1024)throw new Error('SVG 超过 3 MB');
      const svg=staticSvg(await file.text());
      if(useCatenaStore.getState().project.id!==projectId)return;
      const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
      const box=root.getAttribute('viewBox')?.trim().split(/[ ,]+/).map(Number);
      const ratio=box?.[2] && box[3]>0 ? box[2]/box[3] : parseFloat(root.getAttribute('width')??'')/parseFloat(root.getAttribute('height')??'');
      dispatch('edit',{items:[{...newDrawing('svg',pos),name:file.name,svg,w:200,h:Number.isFinite(ratio)&&ratio>0?Math.max(1,200/ratio):200}]});
      setError('');
    } catch(e){setError(e instanceof Error?e.message:'导入失败');}
  }
  async function importVectorFile(file:File,pos:Point) {
    const projectId=project.id;
    try {
      if(file.size>3*1024*1024)throw new Error('SVG 超过 3 MB');
      const drawings=parseSvgDrawings(await file.text(),{origin:pos});
      if(useCatenaStore.getState().project.id!==projectId)return;
      dispatch('edit',{items:drawings.map((drawing,index)=>({...drawing,name:drawings.length===1?file.name.replace(/\.svg$/i,''):`${file.name.replace(/\.svg$/i,'')} ${index+1}`}))});
      setError('');
    } catch(e){setError(e instanceof Error?e.message:'SVG 导入失败');}
  }

  const toolbar=<details ref={menu} className="drawing-menu"><summary><Shapes size={14} aria-hidden="true"/>图形与组件</summary><div>
    {Object.entries(drawingLabels).map(([kind,label])=>{const Icon=DRAWING_ICONS[kind as DrawingKind];return <button key={kind} onClick={()=>dispatch('tool',{kind:kind as DrawingKind})}><Icon size={13} aria-hidden="true"/>{label}</button>})}
    {(project.drawingTemplates??[]).map(t=><button key={t.id} onClick={()=>dispatch('insert',{name:t.id})}><LayoutTemplate size={13} aria-hidden="true"/>模板 · {t.name}</button>)}
    {all.filter(d=>d.master && (!d.assembly || all.find(o=>o.assembly===d.assembly)?.id===d.id)).map(d=><button key={d.id} onClick={()=>dispatch('instance',{name:d.id})}><Component size={13} aria-hidden="true"/>实例 · {d.name}{d.assembly?'（组合）':''}</button>)}
    <button onClick={()=>vectorInput.current?.click()}><PenTool size={13} aria-hidden="true"/>导入 SVG（可编辑）</button>
    <input ref={input} hidden type="file" accept=".svg,image/svg+xml" onChange={e=>{const f=e.target.files?.[0];if(f)void importFile(f,center());e.target.value='';}}/>
    <input ref={vectorInput} data-testid="svg-vector-input" hidden type="file" accept=".svg,image/svg+xml" onChange={e=>{const f=e.target.files?.[0];if(f)void importVectorFile(f,center());e.target.value='';}}/>
  </div></details>;
  function point(e:ReactPointer) {
    const p=flow.screenToFlowPosition({x:e.clientX,y:e.clientY});
    if(tool!=='line'&&tool!=='arrow')return p;
    const targets=flow.getNodes().filter(n=>n.type==='card'||(n.type==='drawing'&&!['arrow','line'].includes((n as ShapeNode).data.drawing.kind))).flatMap(n=>{
      const b=flow.getNodesBounds([n]);
      return [[.5,0],[.5,1],[0,.5],[1,.5]].map(([u,v])=>({x:b.x+b.width*u,y:b.y+b.height*v,binding:{id:n.id,u,v}}));
    });
    return targets.find(t=>Math.hypot(t.x-p.x,t.y-p.y)<9/flow.getZoom())??p;
  }
  const view=flow.getViewport();
  const preview=tool&&tool!=='path'&&down.current&&tip?drawingEndpoints(tool,down.current,tip,modifiers.shift,modifiers.center):null;
  const layer=<>{booleanPending&&<div className="boolean-progress" role="status">布尔运算中… {booleanProgress}%</div>}{tool&&<svg className="drawing-overlay" ref={overlay} aria-label="绘图区" onPointerDown={e=>{
    if(e.button!==0)return;try{e.currentTarget.setPointerCapture(e.pointerId);}catch{/* synthetic pen */}down.current=point(e);setTip(down.current);
  }} onPointerMove={e=>{const raw=point(e);setTip(tool==='path'?snapPoint(raw,points.at(-1),e.shiftKey):raw);setModifiers({shift:e.shiftKey,center:e.altKey});}} onPointerCancel={()=>{down.current=null;setTip(null);}} onPointerUp={e=>{
    const a=down.current;if(!a)return;down.current=null;const raw=point(e);
    const b=tool==='path'?snapPoint(raw,points.at(-1),e.shiftKey):raw;
    if(tool==='path'){
      const close=points.length>=2&&Math.hypot(b.x-points[0].x,b.y-points[0].y)<10/flow.getZoom();
      if(close){const shape=fitted('path',points);const ink=pressures.length===points.length&&pressures.some(value=>value<0.999)?pressures:undefined;dispatch('edit',{items:[{...shape,closed:true,pressures:ink}]});cancel();return;}
      setPoints([...points,{...a,dx:b.x-a.x,dy:b.y-a.y,ix:-(b.x-a.x),iy:-(b.y-a.y)}]);
      setPressures([...pressures,e.pointerType==='pen'?(e.pressure||0.5):1]);return;
    }
    const click=Math.hypot(b.x-a.x,b.y-a.y)<3;
    const shape=fitted(tool,drawingEndpoints(tool,a,click?{x:a.x+160,y:a.y+(tool==='text'?44:80)}:b,e.shiftKey,e.altKey).map(anchor));
    if(tool!=='line'&&tool!=='arrow')shape.points=[];
    if(tool==='text'){shape.text='';pendingTextFocus=shape.id;}
    dispatch('edit',{items:[shape]});cancel();
  }}><g transform={'translate('+view.x+' '+view.y+') scale('+view.zoom+')'} pointerEvents="none">
    {tool==='path'?<>
      <path d={pathData(points,false)} fill="none" stroke="#9b4335" strokeWidth={2/flow.getZoom()}/>
      {tip&&points.length>0&&<path d={pathData([points.at(-1)!,anchor(tip)],false)} fill="none" stroke="#9b4335"
        strokeDasharray="5 4" strokeWidth={1.5/flow.getZoom()}/>}
      {tip&&points.length>1&&Math.hypot(tip.x-points[0].x,tip.y-points[0].y)<10/flow.getZoom()&&
        <circle cx={points[0].x} cy={points[0].y} r={6/flow.getZoom()} fill="none" stroke="#9b4335" strokeWidth={2/flow.getZoom()}/>}
    </>:
      preview&&<g transform={'translate('+Math.min(preview[0].x,preview[1].x)+' '+Math.min(preview[0].y,preview[1].y)+')'}><Graphic d={fitted(tool,preview.map(anchor))}/></g>}
  </g></svg>}
  {tool&&<div className="drawing-guide">{drawingLabels[tool]} · {tool==='path'?'点击角点，拖动出平滑手柄；Shift 45°，自动吸附网格/锚点；点回首节点闭合': '在画布点击或拖出尺寸'}
    {tool==='path'&&<button disabled={points.length<2} onClick={()=>dispatch('finish')}>完成路径</button>}<button onClick={()=>dispatch('cancel')}>取消</button></div>}
  {error&&<div role="alert" className="canvas-notice">{error}</div>}</>;
  const update=(patch:Partial<Drawing>)=>{if(item)dispatch('edit',{items:[{...item,...patch}]});};
  const numeric=(key:'x'|'y'|'w'|'h'|'rotation'|'weight'|'opacity'|'radius'|'fontSize',label:string,min=-100000,max=100000)=>item&&<DraftField key={key} label={label} value={String(item[key])} onCommit={value=>{
    const n=Number(value);if(!value.trim()||!Number.isFinite(n))return;
    const v=Math.max(min,Math.min(max,n));update(item.kind==='svg'&&key==='w'?{w:v,h:item.h*v/item.w}:item.kind==='svg'&&key==='h'?{h:v,w:item.w*v/item.h}:{[key]:v});
  }}/>;
  const inspector=selected.length>0 && <aside className="canvas-inspector catena-right-inspector" aria-label="图形属性">
    <h2>{item?.source?'实例属性':item?.master?'主组件属性':'图形属性'}</h2>
    <p className="inspector-hint">研究图：在画布上同时选中卡片与图形，再「转换表达」生成图文块。</p>
    <div className="selection-layout">{['group.create','group.ungroup',...selected.length>1?Array.from({length:6},(_,i)=>'selection.align'+i):[],'layer.front','layer.up','layer.down','layer.back'].map(id=>{
      const a=ACTION_REGISTRY.get(id);
      return a&&<button key={id} disabled={!a.available(useCatenaStore.getState())} onClick={()=>ACTION_REGISTRY.execute(id,useCatenaStore.getState())}>{a.label}</button>;
    })}</div>
    {item&&project.report.sections.flatMap(section=>section.blocks.filter(b=>b.drawingRefs?.some(id=>id===item.id||all.find(d=>d.id===id)?.source===item.id)).map(b=><button key={b.id} onClick={()=>ACTION_REGISTRY.execute('report.openBlock',useCatenaStore.getState(),{blockId:b.id} as Payload)}>影响草稿 · {section.title}</button>))}
    {item?<>{item.source?<p>主组件名称 · {item.name}</p>:<DraftField label="名称" value={item.name} onCommit={name=>update({name})}/>}
      {numeric('x','X')}{numeric('y','Y')}
      <button onClick={()=>update({layer:Math.max(0,...all.map(d=>d.layer??0),...project.cards.map(c=>c.layer??0))+1})}>置顶图形</button>
      <button onClick={()=>update({layer:Math.min(0,...all.map(d=>d.layer??0),...project.cards.map(c=>c.layer??0))-1})}>置底图形</button>
      {item.source?<><button onClick={()=>dispatch('select',{ids:[item.source!]})}>编辑主组件</button><button onClick={()=>dispatch('detach')}>解除实例联动</button></>:<>
        {numeric('w','宽度',1)}{numeric('h','高度',1)}{numeric('rotation','旋转角度')}{numeric('opacity','不透明度',0,1)}
        {(item.kind==='rect'||item.kind==='ellipse'||(item.kind==='path'&&item.closed))&&<label>填充<input type="color" value={item.fill} onChange={e=>update({fill:e.target.value})}/></label>}
        {(item.kind==='rect'||item.kind==='ellipse'||(item.kind==='path'&&item.closed))&&<>
          <label>填充类型<select aria-label="填充类型" value={item.fillType??'solid'} onChange={e=>update({fillType:e.target.value as Drawing['fillType']})}>
            <option value="solid">纯色</option><option value="linear">线性渐变</option><option value="radial">径向渐变</option>
          </select></label>
          {item.fillType&&item.fillType!=='solid'&&<>
            <label>渐变起点<input type="color" aria-label="渐变起点" value={item.gradientFrom??item.fill} onChange={e=>update({gradientFrom:e.target.value})}/></label>
            <label>渐变终点<input type="color" aria-label="渐变终点" value={item.gradientTo??item.stroke} onChange={e=>update({gradientTo:e.target.value})}/></label>
            {item.fillType==='linear'&&<DraftField label="渐变角度" value={String(item.gradientAngle??0)} onCommit={value=>{
              const n=Number(value);if(Number.isFinite(n))update({gradientAngle:n});
            }}/>}
          </>}
        </>}
        {item.kind!=='svg'&&<label>{item.kind==='text'?'文字颜色':'描边颜色'}<input type="color" value={item.stroke} onChange={e=>update({stroke:e.target.value})}/></label>}
        {item.kind!=='svg'&&item.kind!=='text'&&<>{numeric('weight','线宽',0,100)}<label><input type="checkbox" checked={item.dashed} onChange={e=>update({dashed:e.target.checked})}/>虚线</label></>}
        {item.kind==='rect'&&<div className="vector-corners">{[0,1,2,3].map(index=>
          <DraftField key={index} label={`圆角 ${index+1}`} value={String(item.radii?.[index]??0)} onCommit={value=>{
            const n=Number(value);if(!Number.isFinite(n))return;
            const radii=[...(item.radii??[0,0,0,0])] as [number,number,number,number];
            radii[index]=Math.max(0,n);update({radii});
          }}/>
        )}</div>}
        {item.kind==='ellipse'&&<>
          <DraftField label="弧起点" value={String(item.arcStart??0)} onCommit={value=>{
            const n=Number(value);if(Number.isFinite(n))update({arcStart:Math.max(0,Math.min(360,n))});
          }}/>
          <DraftField label="弧终点" value={String(item.arcEnd??360)} onCommit={value=>{
            const n=Number(value);if(Number.isFinite(n))update({arcEnd:Math.max(0,Math.min(360,n))});
          }}/>
        </>}
        {item.kind==='text'&&<><DraftField label="文字内容" multiline value={item.text} onCommit={text=>update({text})}/>{numeric('fontSize','字号',1,500)}
          <label><input type="checkbox" checked={item.bold} onChange={e=>update({bold:e.target.checked})}/>粗体</label>
          <select aria-label="文字对齐" value={item.align} onChange={e=>update({align:e.target.value as Drawing['align']})}><option value="start">左对齐</option><option value="middle">居中</option><option value="end">右对齐</option></select></>}
        {(item.kind==='line'||item.kind==='arrow')&&<button onClick={()=>update({kind:item.kind==='line'?'arrow':'line'})}>{item.kind==='line'?'添加箭头':'移除箭头'}</button>}
        {item.kind==='path'&&<>{!item.closed&&<button onClick={()=>dispatch('continue')}>继续路径</button>}
          {item.closed&&item.weight>0&&!item.subpaths?.length&&<button onClick={()=>dispatch('outline')}>描边转填充</button>}
          <label><input type="checkbox" checked={item.closed} onChange={e=>update({closed:e.target.checked})}/>闭合路径</label>
          {item.subpaths?.length?<p>复合路径 · {item.subpaths.length+1} 个轮廓（子轮廓暂不可单独编辑）</p>:null}
          {!item.network&&<button onClick={()=>dispatch('network')}>转为网络（只读）</button>}
          {item.network&&<p>网络只读：{item.network.nodes.length} 个节点 · {item.network.edges.length} 条边。共享节点编辑将在下一版开放。</p>}
          <p>拖动节点调整位置，Alt 拖动节点调整曲线手柄。</p>
          {item.points.map((p,i)=><div key={i}>节点 {i+1}
            <button disabled={!item.closed&&i===item.points.length-1} onClick={()=>{
              const next=item.points[(i+1)%item.points.length];
              const mid=anchor({x:(p.x+next.x)/2+3*(p.dx-next.dx)/8,y:(p.y+next.y)/2+3*(p.dy-next.dy)/8});
              mid.dx=(next.x-p.x)/4-(p.dx+next.dx)/8;mid.dy=(next.y-p.y)/4-(p.dy+next.dy)/8;
              const pts=[...item.points];pts.splice(i+1,0,mid);
              const pressures=item.pressures&&item.pressures.length===item.points.length
                ?[...item.pressures]:undefined;
              if(pressures)pressures.splice(i+1,0,(pressures[i]+pressures[(i+1)%pressures.length])/2);
              update({points:pts,...(pressures?{pressures}:{})});
            }}>插入节点</button>
            <button disabled={item.points.length<=2} onClick={()=>{
              const next=removeAnchors(item,[i]);
              if(next!==item)update({points:next.points,pressures:next.pressures});
            }}>删除节点</button></div>)}</>}
        <button onClick={()=>item.master?dispatch('instance',{name:item.id}):dispatch('master')}>{item.master?'创建实例':'设为主组件'}</button>
      </>}</>:<><p>已选 {selected.length} 个图形</p>
        {selected.length===2&&selected.every(d=>d.kind==='path'&&d.closed&&!d.source)&&<div className="boolean-actions">
          {([['union','并'],['intersection','交'],['difference','差'],['xor','异或']] as const).map(([operation,label])=>
            <button key={operation} onClick={()=>dispatch('boolean',{operation})}>{label}</button>)}
        </div>}
        <button onClick={()=>dispatch('exportSvg')}>导出 SVG</button>
        {selected.every(d=>!d.master&&!d.source)&&<button onClick={()=>dispatch('master')}>创建组合主组件</button>}
        {selected[0]?.assembly&&selected.every(d=>d.assembly===selected[0].assembly)&&<button onClick={()=>dispatch('instance',{name:selected[0].id})}>创建组合实例</button>}</>}
    <label>模板名称<input value={templateName} onChange={e=>setTemplateName(e.target.value)}/></label><button onClick={()=>dispatch('template',{name:templateName})}>保存为模板</button>
    <button onClick={()=>dispatch('exportSvg')}>导出 SVG</button>
    <button onClick={()=>dispatch('remove')}>删除所选图形</button>
  </aside>;
  return {toolbar,layer,inspector,importFile};
}
