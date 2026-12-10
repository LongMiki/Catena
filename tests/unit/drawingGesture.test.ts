import {expect,it} from 'vitest';
import {drawingEndpoints,resizeCorner} from '../../src/engines/drawingGesture';

it('keeps the opposite corner fixed on a rotated box',()=>{
  const box={x:20,y:30,w:100,h:60,rotation:90};
  const next=resizeCorner(box,{x:-10,y:20},1,1,false,false);
  expect(next.w).toBeCloseTo(120);expect(next.h).toBeCloseTo(70);
  expect(next.x+next.w/2+next.h/2).toBeCloseTo(100);
  expect(next.y+next.h/2-next.w/2).toBeCloseTo(10);
});
it('combines ratio lock and centre resize',()=>{
  const box={x:-20,y:20,w:80,h:40,rotation:30};
  const next=resizeCorner(box,{x:-12,y:8},-1,1,true,true);
  expect(next.w/next.h).toBeCloseTo(2);
  expect(next.x+next.w/2).toBeCloseTo(20);
  expect(next.y+next.h/2).toBeCloseTo(40);
});
it('draws equal radii around the initial center in every quadrant',()=>{
  for(const x of [-8,8])for(const y of [-3,3]){
    const [a,b]=drawingEndpoints('ellipse',{x:2,y:5},{x:2+x,y:5+y},true,true);
    expect(Math.abs(a.x-b.x)).toBe(16);expect(Math.abs(a.y-b.y)).toBe(16);
    expect([(a.x+b.x)/2,(a.y+b.y)/2]).toEqual([2,5]);
  }
});
it('snaps the direction while preserving the pointer distance',()=>{
  const [,b]=drawingEndpoints('arrow',{x:0,y:0},{x:8,y:3},true,false);
  expect(Math.atan2(b.y,b.x)).toBeCloseTo(Math.PI/12);
  expect(Math.hypot(b.x,b.y)).toBeCloseTo(Math.hypot(8,3));
});
