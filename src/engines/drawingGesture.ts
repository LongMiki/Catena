import type { DrawingKind,Point } from './drawings';

export function drawingEndpoints(kind:DrawingKind,start:Point,pointer:Point,shift:boolean,center:boolean):[Point,Point] {
  if(!shift&&!center)return [start,pointer];
  let dx=pointer.x-start.x,dy=pointer.y-start.y;
  if(shift&&(kind==='line'||kind==='arrow')){
    const angle=Math.round(Math.atan2(dy,dx)/(Math.PI/12))*Math.PI/12;
    const length=Math.hypot(dx,dy);
    dx=length*Math.cos(angle);dy=length*Math.sin(angle);
  }else if(shift&&(kind==='rect'||kind==='ellipse')){
    const side=Math.max(Math.abs(dx),Math.abs(dy));
    dx=(dx<0?-1:1)*side;dy=(dy<0?-1:1)*side;
  }
  return [center?{x:start.x-dx,y:start.y-dy}:start,{x:start.x+dx,y:start.y+dy}];
}
export interface TransformBox {x:number;y:number;w:number;h:number;rotation:number}

/** Project the pointer delta onto the object's local axes; keep the opposite
 * corner (or the centre for Alt) fixed in world coordinates. */
export function resizeCorner(box:TransformBox,delta:Point,sx:number,sy:number,ratio:boolean,center:boolean):TransformBox {
  const angle=box.rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const factor=center?2:1;
  let w=Math.max(8,box.w+factor*sx*(delta.x*c+delta.y*s));
  let h=Math.max(8,box.h+factor*sy*(-delta.x*s+delta.y*c));
  if(ratio){
    const scale=Math.max(8/box.w,8/box.h,(w*box.w+h*box.h)/(box.w**2+box.h**2));
    w=box.w*scale;h=box.h*scale;
  }
  const dx=center?0:(w-box.w)*sx/2,dy=center?0:(h-box.h)*sy/2;
  return {...box,w,h,x:box.x+(box.w-w)/2+c*dx-s*dy,y:box.y+(box.h-h)/2+s*dx+c*dy};
}
