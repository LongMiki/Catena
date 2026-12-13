import {expect,it} from 'vitest';
import {endpoint,aiInput,citationNumbers} from '../../src/engines/assistant';
import {tagsFrom,thumbnail} from '../../src/engines/thumbnail';
import {compileFrozenRelease} from '../../src/engines/compiler';
import {getPublishCandidates} from '../../src/engines/references';
import type {Project} from '../../src/types/schema';
import seed from '../../fixtures/demo-project.json';

it('restricts custom endpoints to HTTPS and local HTTP',()=>{
  expect(endpoint('http://localhost:11434/v1/chat/completions')).toContain('11434');
  for(const url of ['http://example.org','https://user:key@example.org','javascript:alert(0)','https://example.org/?key=x'])expect(()=>endpoint(url)).toThrow();
});
it('omits private geometry, titles, and bodies from previews and blocks mixed sends',()=>{
  const p=structuredClone(seed) as unknown as Project;
  const card=p.cards[0];
  const hidden={...card,private:true,x:99999};
  expect(thumbnail({...p,cards:[card,hidden]})).toEqual(thumbnail({...p,cards:[card]}));
  expect(aiInput([card,hidden])).toBe('');
  expect(tagsFrom('甲，乙, 甲、 丙')).toEqual(['甲','乙','丙']);
});
it('AI approval is tied to a revision and never publishes internal metadata',()=>{
  const project=structuredClone(seed) as unknown as Project;
  const ids=getPublishCandidates(project).direct;
  const card=project.cards.find(c=>c.id===ids[0])!;
  const freeze=()=>compileFrozenRelease(project,{approvedIds:new Set(ids),approvedHistoryEdgeIds:new Set()});
  card.aiDraft=true;expect(freeze).toThrow(/核对/);
  card.aiReviewedRevision=card.current;
  const v1=freeze();expect(JSON.stringify(v1.json)).not.toContain('aiReviewedRevision');
  card.current='new';card.rev.push({...card.rev[0],id:'new'});
  expect(freeze).toThrow(/核对/);
});

import {evidenceReview,readServices,service,writeServices} from '../../src/engines/research';

it('separates contrary evidence from hidden sources without revealing private titles',()=>{
  const p=structuredClone(seed) as unknown as Project;
  expect(evidenceReview(p,['C01'])[0].assessment).toContain('并存');
  const source=p.cards.find(c=>c.id==='U05')!;
  source.private=true;source.title='SECRET-ASSISTANT';
  const review=evidenceReview(p,['C01']);
  expect(review[0].assessment).not.toContain('并存');
  expect(JSON.stringify(review)).not.toContain('SECRET-ASSISTANT');
});
it('service profiles whitelist fields, reject unsafe URLs and tolerate corrupted storage',()=>{
  const config={...service('本地','http://localhost:11434/v1/chat/completions','local'),key:'SECRET'};
  writeServices([config]);
  expect(JSON.stringify(readServices())).not.toContain('SECRET');
  expect(()=>service('x','https://example.org/?apiKey=secret','local')).toThrow();
  localStorage.setItem('catena.services.v1','invalid');
  expect(readServices()).toEqual([]);
  localStorage.removeItem('catena.services.v1');
});

it('仅检查明确材料编号并去重',()=>{expect(citationNumbers('材料 1 和材料1，材料0、材料 99，2026 年',2)).toEqual({valid:[1],unknown:[0,99]})});
