import { describe, expect, it } from 'vitest';
import demoSeed from '../../fixtures/demo-project.json';
import { deepClone, getCard, getCurrentRevision, uid, type Project, type Release } from '../../src/types/schema';
import {
  affectedBlocks,
  changedCardsSince,
  diffPublication,
  diffTotal,
  notesToReview,
  staleAnchors
} from '../../src/engines/review';
import { canPublishCard, getPublishCandidates } from '../../src/engines/references';

const base = () => deepClone(demoSeed) as unknown as Project;

/**
 * Snapshots the current draft as if it had been frozen: the same card set the
 * compiler would approve (direct refs + evidence sources), with the current
 * revision ids.
 */
function frozen(project: Project, version = 1): Release {
  const at = '2026-12-05T00:00:00.000Z';
  const candidates = getPublishCandidates(project);
  const ids = [...candidates.direct, ...candidates.sources].filter((id) => canPublishCard(project, id));
  const idSet = new Set(ids);
  return {
    id: `release-${version}`,
    version,
    at,
    html: '<!doctype html><html lang="zh-CN"><head></head><body></body></html>',
    integrity: '00000000',
    json: {
      schemaVersion: 3,
      version,
      at,
      title: project.report.title,
      report: deepClone(project.report),
      cards: ids.map((id) => {
        const card = getCard(project, id)!;
        const revision = getCurrentRevision(card)!;
        return {
          id: card.id,
          kind: card.kind,
          title: card.title,
          revision: { id: revision.id, body: revision.body, source: revision.source, asset: null },
          historical: []
        };
      }),
      relations: project.relations
        .filter((edge) => idSet.has(edge.from) && idSet.has(edge.to))
        .map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, type: edge.type, based: edge.based }))
    }
  };
}

function revise(project: Project, cardId: string, body: string, at = '2026-12-06T00:00:00.000Z') {
  const card = getCard(project, cardId)!;
  const previous = getCurrentRevision(card)!;
  const revisionId = uid();
  card.rev.push({ ...previous, id: revisionId, body, at, previousRevisionId: previous.id });
  card.current = revisionId;
  return card;
}

describe('AuthorReview', () => {
  it('reports which sections and blocks a changed source reaches', () => {
    const project = base();
    expect(changedCardsSince(project, null)).toEqual([]);
    const release = frozen(project);
    expect(changedCardsSince(project, release)).toEqual([]);

    revise(project, 'U07', '更新后的汇报字段');
    const changed = changedCardsSince(project, release);
    expect(changed.map((card) => card.id)).toEqual(['U07']);
    // U07 is only reachable through C01's derived_from edge, which B2 renders.
    const blocks = affectedBlocks(project, ['U07']);
    expect(blocks.map((block) => block.blockId)).toEqual(['B2']);
    expect(blocks[0].reasons).toEqual(['evidence']);
  });

  it('lists direct references separately and ignores unreferenced edits', () => {
    const project = base();
    const release = frozen(project);
    revise(project, 'C01', '新的判断');
    revise(project, 'Q01', '这段文字没有进入任何表达块');
    const changed = changedCardsSince(project, release);
    expect(changed.map((card) => card.id)).toEqual(['C01']);
    const blocks = affectedBlocks(project, ['C01']);
    expect(blocks.map((block) => block.blockId)).toEqual(['B1', 'B2']);
    expect(blocks[0].reasons).toContain('direct');
  });

  it('keeps stale anchors pinned to the revision a judgement was derived from', () => {
    const project = base();
    expect(staleAnchors(project)).toEqual([]);
    revise(project, 'U07', '来源已经改写的正文');
    const stale = staleAnchors(project);
    expect(stale).toHaveLength(1);
    expect(stale[0]).toMatchObject({ id: 'rel-1', from: 'C01', to: 'U07', blockIds: ['B2'] });
    expect(stale[0].basedBody).toContain('详细报告太长');
    expect(stale[0].currentBody).toContain('来源已经改写');

    // Re-anchoring to the current revision clears the review item.
    project.relations.find((edge) => edge.id === 'rel-1')!.based = getCurrentRevision(getCard(project, 'U07'))!.id;
    expect(staleAnchors(project)).toEqual([]);
  });

  it('flags author notes until they are confirmed against the newest source revision', () => {
    const project = base();
    expect(notesToReview(project).map((note) => note.blockId)).toEqual(['B1', 'B3']);
    expect(notesToReview(project)[0].fields[0].field).toBe('caption');

    project.report.sections[0].blocks[0].reviewedAt = '2099-01-01T00:00:00.000Z';
    expect(notesToReview(project).map((note) => note.blockId)).toEqual(['B3']);

    // A source revision newer than the confirmation makes the note stale again.
    const block = project.report.sections[1].blocks[0];
    block.reviewedAt = '2026-12-01T00:00:00.000Z';
    revise(project, 'A01', '方案 A 的新描述', '2026-12-09T00:00:00.000Z');
    expect(notesToReview(project).map((note) => note.blockId)).toContain('B3');
  });

  it('diffs the draft against the frozen release', () => {
    const project = base();
    const release = frozen(project);
    const clean = diffPublication(project, release);
    expect(diffTotal(clean)).toBe(0);
    expect(clean.cardsRevised).toEqual([]);

    revise(project, 'C01', '修改后的核心判断');
    project.report.sections[0].blocks[0].caption = '新的读者说明';
    const diff = diffPublication(project, release);
    expect(diff.cardsRevised).toEqual(['减少机械重复，不替代思考']);
    expect(diff.fieldsChanged).toEqual([
      expect.objectContaining({ field: '读者说明', after: '新的读者说明' })
    ]);
    expect(diff.cardsAdded).toEqual([]);
    expect(diffTotal(diff)).toBe(2);
  });

  it('reports materials that enter or leave the public scope', () => {
    const project = base();
    const release = frozen(project);
    project.report.sections[1].blocks[0].refs = ['A01'];
    project.report.sections.push({
      id: 'S3',
      title: '03 / 新增章节',
      blocks: [{ id: 'B4', kind: 'reading', refs: ['C01'], caption: '' }]
    });
    const diff = diffPublication(project, release);
    expect(diff.cardsRemoved).toEqual(['B / 同源投影']);
    expect(diff.sectionsAdded).toEqual(['03 / 新增章节']);
    expect(diff.blocksAdded).toEqual(['03 / 新增章节 · 阅读块']);
    // The compare block lost one option, which the publication scope must block.
    expect(diff.fieldsChanged.some((change) => change.field === '引用对象')).toBe(true);
  });
});
