import {it,expect} from 'vitest';
import {computeGuides} from '../../src/components/canvas/alignment';
const box=(x:number,y:number)=>({id:String(x)+y,data:{},position:{x,y},width:100,height:60});
it('snaps to the equal horizontal gap between adjacent cards only',()=>{
  const others=[box(0,0),box(260,0),box(105,100)];
  expect(computeGuides(box(133,0),others)).toMatchObject({snapX:130,spacing:{axis:'x',gap:30}});
  expect(computeGuides(box(140,0),others).spacing).toBeUndefined();
});
it('shows distances for a vertical gap',()=>{
  expect(computeGuides(box(0,88),[box(0,0),box(0,180)])).toMatchObject({snapY:90,spacing:{axis:'y',gap:30}});
});
