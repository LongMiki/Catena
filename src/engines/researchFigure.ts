import { getCardDisplayTitle,getLiveCard,type Project,type ReportBlock } from '../types/schema';
import { resolvedDrawing,pathData,staticSvg } from './drawings';
import { pressurePathData } from './vector';

export const figureKey=(id:string)=>'figure:'+id;
export const drawingKey=(id:string)=>'drawing:'+id;
export function figureNotes(project:Project,block:ReportBlock,approved:Set<string>) {
  return (project.drawings??[]).filter(d=>block.drawingRefs?.includes(d.id)&&approved.has(drawingKey(d.id)))
    .map(d=>resolvedDrawing(d,project.drawings!)).filter(d=>d.kind==='text'&&d.text).map(d=>d.text);
}

/** Build the picture from approved objects only; never capture the workspace DOM. */
export async function renderResearchFigure(project:Project,block:ReportBlock,approved:Set<string>) {
  const cards=block.refs.flatMap(id=>{
    const c=getLiveCard(project,id);return c&&!c.private&&approved.has(id)?[c]:[];
  });
  const drawings=(project.drawings??[]).filter(d=>block.drawingRefs?.includes(d.id)&&approved.has(drawingKey(d.id)))
    .map(d=>resolvedDrawing(d,project.drawings!)).filter(d=>d.points.every(p=>!p.binding||
      cards.some(c=>c.id===p.binding!.id)||block.drawingRefs?.some(id=>drawingKey(id)===p.binding!.id&&approved.has(drawingKey(id)))));
  if(!cards.length&&!drawings.length)return '';
  const objects=[...cards,...drawings];
  const x=Math.min(...objects.map(o=>o.x))-16,y=Math.min(...objects.map(o=>o.y))-16;
  const w=Math.max(...objects.map(o=>o.x+o.w))-x+16,h=Math.max(...objects.map(o=>o.y+o.h))-y+16;
  const scale=Math.min(2,1500/w,1000/h);
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.ceil(w*scale));canvas.height=Math.max(1,Math.ceil(h*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('无法生成研究图');
  ctx.scale(scale,scale);ctx.translate(-x,-y);ctx.fillStyle='#fffefa';ctx.fillRect(x,y,w,h);
  function label(value:string,width:number,height:number,size:number) {
    let line='',baseline=size;
    for(const ch of value){
      if(ch==='\n'||(line&&ctx!.measureText(line+ch).width>width)){
        ctx!.fillText(line,0,baseline);baseline+=size*1.25;line='';
        if(baseline>height)return;
      }
      if(ch!=='\n')line+=ch;
    }
    ctx!.fillText(line,0,baseline);
  }
  for(const card of cards){
    ctx.save();ctx.translate(card.x,card.y);ctx.fillStyle='#f5f4f0';ctx.fillRect(0,0,card.w,card.h);
    ctx.translate(10,10);ctx.fillStyle='#272923';ctx.font='16px sans-serif';label(getCardDisplayTitle(card),card.w-20,card.h-20,16);ctx.restore();
  }
  for(const d of drawings){
    ctx.save();ctx.translate(d.x+d.w/2,d.y+d.h/2);ctx.rotate(d.rotation*Math.PI/180);ctx.translate(-d.w/2,-d.h/2);
    ctx.strokeStyle=d.stroke;ctx.fillStyle=d.fill;ctx.lineWidth=d.weight;ctx.globalAlpha=d.opacity;ctx.setLineDash(d.dashed?[6,4]:[]);
    const gradient=()=>{
      if(d.fillType==='linear'){
        const angle=(d.gradientAngle??0)*Math.PI/180,cx=d.w/2,cy=d.h/2,r=Math.max(d.w,d.h)/2;
        const g=ctx.createLinearGradient(cx-Math.cos(angle)*r,cy-Math.sin(angle)*r,cx+Math.cos(angle)*r,cy+Math.sin(angle)*r);
        g.addColorStop(0,d.gradientFrom??d.fill);g.addColorStop(1,d.gradientTo??d.stroke);return g;
      }
      if(d.fillType==='radial'){
        const g=ctx.createRadialGradient(d.w/2,d.h/2,1,d.w/2,d.h/2,Math.max(d.w,d.h)/2);
        g.addColorStop(0,d.gradientFrom??d.fill);g.addColorStop(1,d.gradientTo??d.stroke);return g;
      }
      return d.fill;
    };
    ctx.beginPath();
    if(d.kind==='text'){ctx.fillStyle=d.stroke;ctx.font=(d.bold?'bold ':'')+d.fontSize+'px sans-serif';label(d.text,d.w,d.h,d.fontSize);}
    else if(d.kind==='svg'){const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(staticSvg(d.svg));await img.decode();ctx.drawImage(img,0,0,d.w,d.h);}
    else if(d.kind==='rect'){
      ctx.fillStyle=gradient();
      ctx.roundRect(0,0,d.w,d.h,(d.radii??d.radius) as number | number[]);
      ctx.fill();if(d.weight)ctx.stroke();
    }else if(d.kind==='ellipse'){
      const start=(d.arcStart??0)*Math.PI/180,end=(d.arcEnd??360)*Math.PI/180;
      if(end-start>0.01&&Math.abs(end-start)<Math.PI*2-0.01){
        ctx.beginPath();ctx.moveTo(d.w/2,d.h/2);ctx.ellipse(d.w/2,d.h/2,d.w/2,d.h/2,0,start,end);ctx.closePath();
        ctx.fillStyle=gradient();ctx.fill();
        ctx.beginPath();ctx.ellipse(d.w/2,d.h/2,d.w/2,d.h/2,0,start,end);ctx.stroke();
      }else{
        ctx.ellipse(d.w/2,d.h/2,d.w/2,d.h/2,0,0,Math.PI*2);
        ctx.fillStyle=gradient();ctx.fill();if(d.weight)ctx.stroke();
      }
    }else{
      const map=(loop:typeof d.points)=>loop.map(p=>{
        const b=p.binding,t=b&&(cards.find(c=>c.id===b.id)??drawings.find(o=>drawingKey(o.id)===b.id));
        return {x:t&&b?t.x+t.w*b.u-d.x:p.x*d.w/100,y:t&&b?t.y+t.h*b.v-d.y:p.y*d.h/100,
          dx:p.dx*d.w/100,dy:p.dy*d.h/100,
          ix:p.ix===undefined?undefined:p.ix*d.w/100,iy:p.iy===undefined?undefined:p.iy*d.h/100};
      });
      const loops=[map(d.points),...(d.subpaths??[]).map(map)];
      const pts=loops[0];
      if(d.pressures&&d.pressures.length===d.points.length){
        const outline=pressurePathData(pts,d.pressures,d.weight);
        if(outline){ctx.fillStyle=d.stroke;ctx.fill(new Path2D(outline));}
      }else{
        const path=new Path2D(loops.map((loop,index)=>pathData(loop,index===0?d.closed:true)).join(' '));
        if(d.closed){ctx.fillStyle=gradient();ctx.fill(path,'evenodd');}
        if(d.weight)ctx.stroke(path);
      }
      const a=pts.at(-2),b=pts.at(-1);if(d.kind==='arrow'&&a&&b){ctx.translate(b.x,b.y);ctx.rotate(Math.atan2(b.y-a.y,b.x-a.x));ctx.fillStyle=d.stroke;ctx.fill(new Path2D('M0 0 L-12 -5 L-12 5 Z'));}
    }
    ctx.restore();
  }
  return canvas.toDataURL('image/png');
}
