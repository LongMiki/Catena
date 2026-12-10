import {expect,it} from 'vitest';
import {useCatenaStore as store} from '../../src/store/useCatenaStore';
import {newDrawing} from '../../src/engines/drawings';

it('remaps both internal connector endpoints and preserves the original revision',()=>{
  const initial=store.getState();
  const card=initial.project.cards.find(c=>!c.archived)!;
  const rect=newDrawing('rect',{x:50,y:60});
  const arrow=newDrawing('arrow',{x:80,y:90});
  arrow.points=[card.id,'drawing:'+rect.id].map((id,i)=>({
    x:i*100,y:0,dx:0,dy:0,binding:{id,u:0,v:0}
  }));
  // Exercise the transaction without writing IndexedDB in jsdom.
  store.setState({projectLoading:false,storageConflict:true,project:{...initial.project,drawings:[rect,arrow]}});
  const [copy]=store.getState().duplicateCards([card.id],undefined,undefined,[rect.id,arrow.id]);
  const {project,selection}=store.getState();
  const [shape,line]=project.drawings!.slice(-2);
  expect(selection.kind).toBe('mixed');
  expect(line.points.map(p=>p.binding?.id)).toEqual([copy,'drawing:'+shape.id]);
  expect(project.drawings![1]).toEqual(arrow);
  expect(project.cards.find(c=>c.id===copy)?.current).not.toBe(card.current);
  expect(project.cards.find(c=>c.id===card.id)).toEqual(card);
  store.setState(initial);
});
