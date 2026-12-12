export const drawingLabels = {rect:'矩形', ellipse:'椭圆', line:'线段', arrow:'箭头', text:'文本', svg:'SVG 插图', path:'钢笔路径'} as const;
export type DrawingKind = keyof typeof drawingLabels;
export type Point = {x:number; y:number};
export type Anchor = Point & {dx:number; dy:number; ix?:number; iy?:number; binding?:{id:string;u:number;v:number}};
export interface Drawing extends Point {
  group?:string|null;
  id:string; kind:DrawingKind; name:string; w:number; h:number; rotation:number;
  fill:string; stroke:string; weight:number; opacity:number; radius:number; dashed:boolean;
  text:string; fontSize:number; bold:boolean; align:'start'|'middle'|'end';
  points:Anchor[]; closed:boolean; svg:string; master?:boolean; source?:string; layer?:number;
  assembly?:string; instanceSet?:string;
  radii?:[number,number,number,number];
  arcStart?:number; arcEnd?:number;
  subpaths?:Anchor[][];
  pressures?:number[];
  fillType?:'solid'|'linear'|'radial';
  gradientFrom?:string; gradientTo?:string; gradientAngle?:number;
  network?:VectorNetwork;
}
export interface DrawingTemplate {id:string; name:string; items:Drawing[]}
export interface NetworkNode {id:string;x:number;y:number}
export interface VectorNetwork {nodes:NetworkNode[];edges:{from:string;to:string}[]}
export function newDrawing(kind:DrawingKind, pos:Point):Drawing {
  return {id:crypto.randomUUID(),kind,name:drawingLabels[kind],...pos,w:160,h:90,rotation:0,
    stroke:'#45463e',fill:'#efe4c9',weight:2,opacity:1,radius:4,dashed:false,text:'文本',
    fontSize:24,bold:false,align:'start',points:[],closed:false,svg:''};
}
export function resolvedDrawing(item:Drawing, items:Drawing[]):Drawing {
  const master = item.source && items.find(other=>other.id===item.source && other.master);
  return master ? {...master,id:item.id,x:item.x,y:item.y,layer:item.layer,source:item.source,master:false,assembly:undefined,instanceSet:item.instanceSet} : item;
}
export function pathData(points:Anchor[],closed:boolean) {
  if (!points.length) return '';
  let d = 'M '+points[0].x+' '+points[0].y;
  const count = closed ? points.length : points.length-1;
  for (let i=0;i<count;i++) {
    const a=points[i], b=points[(i+1)%points.length];
    const inX=b.ix ?? -b.dx, inY=b.iy ?? -b.dy;
    d+=' C '+[a.x+a.dx,a.y+a.dy,b.x+inX,b.y+inY,b.x,b.y].join(' ');
  }
  return d+(closed?' Z':'');
}

// Rebuild a static geometry-only SVG. The result is displayed in an image context.
export function staticSvg(input:string) {
  if (input.length>3*1024*1024 || /<!DOCTYPE/i.test(input)) throw new Error('SVG 超过限制或包含不支持的文档声明');
  const root=new DOMParser().parseFromString(input,'image/svg+xml').documentElement;
  if (root.localName!=='svg') throw new Error('无法解析 SVG 图形');
  const tags=new Set('svg g defs linearGradient radialGradient stop rect circle ellipse line polyline polygon path title desc'.split(' '));
  const attrs=new Set('viewBox width height x y x1 x2 y1 y2 cx cy r rx ry d points fill stroke stroke-width fill-rule stroke-linecap stroke-linejoin opacity fill-opacity stroke-opacity transform id offset stop-color stop-opacity gradientUnits gradientTransform'.split(' '));
  const doc=document.implementation.createDocument('http://www.w3.org/2000/svg','svg',null);
  function copy(from:Element,to:Element) {
    for(const attr of Array.from(from.attributes)) {
      if(attr.name==='xmlns') continue;
      if(!attrs.has(attr.name)) continue;
      if(/[<>\\]/i.test(attr.value)) continue;
      if(/url\s*\(/i.test(attr.value) && !/^url\(\s*#[A-Za-z0-9_-]+\s*\)$/i.test(attr.value.trim())) continue;
      to.setAttribute(attr.name,attr.value);
    }
    for(const child of Array.from(from.children)) {
      if(!tags.has(child.localName)) throw new Error('此 SVG 含不支持的元素：'+child.localName+'。请导出为基础路径。');
      const next=doc.createElementNS(doc.documentElement.namespaceURI,child.localName);
      to.appendChild(next); copy(child,next);
    }
  }
  copy(root,doc.documentElement);
  if(!doc.querySelector('path,rect,circle,ellipse,line,polyline,polygon')) throw new Error('SVG 没有可显示的基础图形');
  return new XMLSerializer().serializeToString(doc.documentElement);
}
function validDrawing(d:Drawing) {
  return d && typeof d.id==='string' && Object.hasOwn(drawingLabels,d.kind) &&
    [d.x,d.y,d.w,d.h,d.rotation,d.weight,d.opacity,d.radius,d.fontSize].every(Number.isFinite) &&
    d.w>0 && d.h>0 && d.opacity>=0 && d.opacity<=1 && d.weight>=0 &&
    [d.fill,d.stroke].every(v=>/^#[\da-f]{6}$/i.test(v)) &&
    [d.name,d.text,d.svg].every(v=>typeof v==='string') && ['start','middle','end'].includes(d.align) &&
    (d.radii===undefined||(Array.isArray(d.radii)&&d.radii.length===4&&d.radii.every(v=>Number.isFinite(v)&&v>=0))) &&
    [d.arcStart,d.arcEnd,d.gradientAngle].every(v=>v===undefined||Number.isFinite(v)) &&
    (d.subpaths===undefined||(Array.isArray(d.subpaths)&&d.subpaths.every(loop=>Array.isArray(loop)&&loop.every(p=>p&&[p.x,p.y,p.dx,p.dy].every(Number.isFinite))))) &&
    (d.pressures===undefined||(Array.isArray(d.pressures)&&d.pressures.every(value=>Number.isFinite(value)&&value>=0&&value<=1))) &&
    (d.fillType===undefined||['solid','linear','radial'].includes(d.fillType)) &&
    [d.gradientFrom,d.gradientTo].every(v=>v===undefined||/^#[\da-f]{6}$/i.test(v)) &&
    (d.network===undefined||(d.network.nodes.every(n=>typeof n.id==='string'&&Number.isFinite(n.x)&&Number.isFinite(n.y))&&
      d.network.edges.every(e=>typeof e.from==='string'&&typeof e.to==='string'))) &&
    Array.isArray(d.points) && d.points.every(p=>p && [p.x,p.y,p.dx,p.dy].every(Number.isFinite) &&
      [p.ix,p.iy].every(v=>v===undefined||Number.isFinite(v))) &&
    (d.kind!=='svg' || staticSvg(d.svg)===d.svg);
}
export function validScene(items:Drawing[]=[],templates:DrawingTemplate[]=[]) {
  try {
    return Array.isArray(items) && items.every(validDrawing) && new Set(items.map(d=>d.id)).size===items.length &&
      items.every(d=>!d.source || (!d.master && items.some(m=>m.master && !m.source && m.id===d.source))) &&
      Array.isArray(templates) && templates.every(t=>typeof t.id==='string' && typeof t.name==='string' && Array.isArray(t.items) && t.items.every(validDrawing));
  } catch {return false;}
}
