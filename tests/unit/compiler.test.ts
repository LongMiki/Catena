import { describe, it, expect } from 'vitest';
import demoSeed from '../../fixtures/demo-project.json';
import { Project, deepClone } from '../../src/types/schema';
import { compileFrozenRelease, renderPublicationPreview, sanitizeHttpUrl } from '../../src/engines/compiler';
import { getPublishCandidates } from '../../src/engines/references';
import { packBackupZip, unpackBackupZip } from '../../src/engines/backup';
import { strToU8, unzipSync, zipSync } from 'fflate';

describe('ReleaseCompiler & Privacy Invariants', () => {
  it('blocks publishing if a private card is referenced directly', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    project.report.sections[0].blocks.push({
      id: 'B-pvt',
      kind: 'reading',
      refs: ['PVT'],
      caption: ''
    });
    const candidates = getPublishCandidates(project);
    expect(candidates.blockers).toContain('PVT');
    expect(() =>
      compileFrozenRelease(project, {
        approvedIds: new Set([...candidates.direct]),
        approvedHistoryEdgeIds: new Set()
      })
    ).toThrow();
  });

  it('brands the cover credits and figure captions', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    project.report.subtitle = '副标题测试';
    project.report.author = '某某';
    project.report.sections[0].blocks.push({ id: 'B-fig', kind: 'image', refs: [], caption: '图注测试' });
    const html = renderPublicationPreview(project, { approvedIds: new Set(), approvedHistoryEdgeIds: new Set() });
    expect(html).toContain('副标题测试');
    expect(html).toContain('某某');
    expect(html).toContain('class="plate"');
    expect(html).toContain('<figcaption>图注测试</figcaption>');
  });

  it('compiles frozen HTML & JSON with zero PRIVATE-TEST leakage and XSS escaping', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    const c01 = project.cards.find((c) => c.id === 'C01')!;
    c01.rev[0].body = '<script>alert("xss")</script>核心判断';

    const candidates = getPublishCandidates(project);
    const v1 = compileFrozenRelease(project, {
      approvedIds: new Set([...candidates.direct, 'U07', 'U05', 'U09']),
      approvedHistoryEdgeIds: new Set()
    });

    expect(v1.version).toBe(1);
    expect(v1.html).not.toContain('PRIVATE-TEST');
    expect(JSON.stringify(v1.json)).not.toContain('PRIVATE-TEST');
    expect(v1.html).not.toContain('<script>alert');
    expect(v1.html).toContain('&lt;script&gt;alert');
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeHttpUrl('https://example.com')).toBe('https://example.com');
    expect(v1.json.generator).toBe('Catena 1.0');
    expect(v1.json.seal).toBe('纂');
    expect(v1.html).toContain('class="cover"');
    expect(v1.html).toContain('由 Catena 编纂');
    expect(v1.html).toContain('class="colophon"');

    project.releases.push(v1);
    c01.rev.push({
      id: 'rev-c01-v2',
      body: '第二版修订判断',
      source: '',
      asset: null,
      at: new Date().toISOString()
    });
    c01.current = 'rev-c01-v2';

    const v2 = compileFrozenRelease(project, {
      approvedIds: new Set([...candidates.direct]),
      approvedHistoryEdgeIds: new Set()
    });
    expect(v2.version).toBe(2);
    expect(v2.html).toContain('第二版修订判断');
    expect(v1.html).not.toContain('第二版修订判断');
  });

  it('round-trips full private backup ZIP with integrity check', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    const zipped = packBackupZip({ project });
    const restored = unpackBackupZip(zipped);
    expect(restored.project.id).toBe(project.id);
    expect(restored.project.cards.length).toBe(project.cards.length);
    const modified = unzipSync(zipped);
    modified['project.json'] = strToU8(JSON.stringify({ ...project, title: '校验失败' }));
    expect(() => unpackBackupZip(zipSync(modified))).toThrow('备份完整性校验失败');
  });

  it('projects only eligible approvals and explicit report fields', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    Object.assign(project.report, { privateMetadata: 'EXTRA-REPORT' });
    Object.assign(project.report.sections[0].blocks[0], { body: 'EXTRA-BLOCK' });
    project.cards.push({ ...deepClone(project.cards[0]), id: 'UNUSED', kind: 'source', title: 'UNRELATED-APPROVAL' });
    const compare = project.report.sections[1].blocks[0];
    compare.optionNotes = { PVT: 'PRIVATE-OPTION' };
    compare.choice = 'PVT';
    const options = {
      approvedIds: new Set([...getPublishCandidates(project).direct, 'PVT', 'UNUSED']),
      approvedHistoryEdgeIds: new Set<string>()
    };
    const release = compileFrozenRelease(project, options);
    const serialized = JSON.stringify(release);
    for (const token of ['EXTRA-REPORT', 'EXTRA-BLOCK', 'UNRELATED-APPROVAL', 'PRIVATE-OPTION', 'PRIVATE-TEST']) {
      expect(serialized).not.toContain(token);
    }
    expect(release.json.report.sections[1].blocks[0].choice).toBeNull();
    expect(renderPublicationPreview(project, { ...options, approvedIds: new Set(['PVT']) })).not.toContain('PRIVATE-TEST');
  });
});

it('opens a project ZIP without display preferences and preserves anchors and frozen output on round trip',()=>{
  const original=deepClone(demoSeed) as unknown as Project;
  const legacy=packBackupZip({project:original});
  const project=unpackBackupZip(legacy).project;
  expect(project.cards.every(c=>c.displayFormat===undefined)).toBe(true);
  const release=compileFrozenRelease(project,{
    approvedIds:new Set(getPublishCandidates(project).direct),
    approvedHistoryEdgeIds:new Set()
  });
  project.releases.push(release);
  project.cards[0].displayFormat='markdown';
  const restored=unpackBackupZip(packBackupZip({project})).project;
  expect(restored.cards[0].displayFormat).toBe('markdown');
  expect(restored.cards[0].rev).toEqual(original.cards[0].rev);
  expect(restored.cards[0].current).toBe(original.cards[0].current);
  expect(restored.relations).toEqual(original.relations);
  expect(restored.releases[0].html).toBe(release.html);
  expect(restored.releases[0].json).toEqual(release.json);
});
