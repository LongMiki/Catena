import 'fake-indexeddb/auto';
import {afterEach,expect,it} from 'vitest';
import {db,manageProject,saveRestoredProject,summary} from '../../src/db/dexie';
import {parseProjectRoute,projectPath} from '../../src/engines/routes';
import seed from '../../fixtures/demo-project.json';
import type {Project} from '../../src/types/schema';

const project=()=>structuredClone(seed) as unknown as Project;
afterEach(async()=>{await Promise.all(db.tables.map(table=>table.clear()));});
it('summary never carries private bodies or frozen records',()=>{
  const data=project(), item=summary({data,id:data.id,updatedAt:'2020'});
  expect(item.createdAt).toBe('2020');
  expect(item.cards).toBe(data.cards.filter(c=>!c.archived).length);
  expect(JSON.stringify(item)).not.toContain('PRIVATE-TEST');
  expect(item).not.toHaveProperty('data');
});
it('routes round trip and reject unknown or malformed hashes',()=>{
  for(const mode of ['canvas','report','preview'] as const)
    expect(parseProjectRoute(projectPath('id_2',mode))).toEqual({id:'id_2',mode});
  for(const hash of ['#/p/x/edit','#/p/%/report','#/p/a%2Fb/canvas','#/'])expect(parseProjectRoute(hash)).toBeNull();
});
it('archives and restores without losing a favorite',async()=>{
  const data=project();await saveRestoredProject(data,[]);
  for(const op of ['favorite','archive','archive'] as const)await manageProject(data.id,op);
  expect(await db.summaries.get(data.id)).toMatchObject({favorite:true,archived:false});
});
it('copy and delete are isolated by project',async()=>{
  const data=project();await saveRestoredProject(data,[]);
  await manageProject(data.id,'duplicate');
  const copy=(await db.summaries.toArray()).find(p=>p.id!==data.id)!;
  await manageProject(copy.id,'rename','独立');
  expect((await db.projects.get(data.id))?.data.title).toBe(data.title);
  await manageProject(copy.id,'delete');
  expect(await db.projects.count()).toBe(1);
  expect(await db.summaries.get(copy.id)).toBeUndefined();
});
it('rolls back the first copied blob when a later attachment is missing',async()=>{
  const data=project();
  const asset={name:'a',mime:'text/plain',size:1,id:'first'};
  data.cards[0].rev[0].asset=asset;
  data.cards[1].rev[0].asset={...asset,id:'missing'};
  await saveRestoredProject(data,[{...asset,projectId:data.id,createdAt:'2020',blob:new Blob(['x'])}]);
  await expect(manageProject(data.id,'duplicate')).rejects.toThrow('附件缺失');
  expect(await db.assets.count()).toBe(1);
  expect(await db.summaries.count()).toBe(1);
});
