// @vitest-environment node
import 'fake-indexeddb/auto';
import {afterEach,expect,it} from 'vitest';
import {db,manageProject,saveRestoredProject} from '../../src/db/dexie';
import seed from '../../fixtures/demo-project.json';
import type {Project} from '../../src/types/schema';

const project=()=>structuredClone(seed) as unknown as Project;
afterEach(async()=>{await Promise.all(db.tables.map(table=>table.clear()));});
it('cross-project transfers own independent attachment blobs and fail closed on missing source bytes',async()=>{
  const {transferSelection}=await import('../../src/engines/transfer');
  const source=project(),target=project();
  target.id='target';
  const card=source.cards[0],asset={id:'source-asset',name:'note.txt',mime:'text/plain',size:3};
  card.rev[0].asset=asset;
  await saveRestoredProject(source,[{...asset,projectId:source.id,blob:new Blob(['abc']),createdAt:'2026'}]);
  await saveRestoredProject(target,[]);
  const selection={token:'fixture',project:source,ids:[card.id],drawings:[]};
  const copy=await transferSelection(selection,target.id);
  const key=copy.cards[0].rev[0].asset!.id;
  expect(key).not.toBe(asset.id);
  expect(copy.cards).toHaveLength(1);
  expect(copy.releases).toEqual([]);
  await manageProject(source.id,'delete');
  const stored=await db.assets.get(key);
  expect(stored?.projectId).toBe(target.id);
  expect(await stored?.blob.text()).toBe('abc');
  await expect(transferSelection(selection,target.id)).rejects.toThrow('原附件已不可用');
});
