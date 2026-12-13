import {expect,it} from 'vitest';
import {regroup,groupPath} from '../../src/engines/groups';
import {lessonProject} from '../../src/engines/lesson';
import {validateProject} from '../../src/types/schema';

it('keeps child membership on nested grouping, restore and ungroup',()=>{
  const p=lessonProject(), ids=p.cards.map(c=>c.id);
  regroup(p,ids.slice(0,2),[],'inside');
  regroup(p,ids.slice(0,3),[],'outside');
  expect(groupPath(p.groups,p.cards[0].group)).toEqual(['inside','outside']);
  expect(validateProject(JSON.parse(JSON.stringify(p)))).toBe(true);
  regroup(p,ids.slice(0,3),[],null);
  expect(p.groups.map(g=>g.id)).toEqual(['inside']);
  expect(p.cards[2].group).toBeNull();
  expect(p.cards[0].group).toBe('inside');
});
it('rejects cyclic and dangling groups',()=>{
  const p=lessonProject();
  p.groups=[{id:'g1',parentId:'g2',title:'a'}];
  expect(validateProject(p)).toBe(false);
  p.groups.push({id:'g2',parentId:'g1',title:'b'});
  expect(validateProject(p)).toBe(false);
});
