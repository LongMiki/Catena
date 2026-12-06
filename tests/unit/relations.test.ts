import { describe, it, expect } from 'vitest';
import demoSeed from '../../fixtures/demo-project.json';
import { Project, deepClone } from '../../src/types/schema';
import {
  createRelationInPlace,
  flipRelationInPlace,
  isRevisionDrifted,
  wouldCreateDerivedCycle
} from '../../src/engines/relations';

describe('SemanticRelationEngine', () => {
  it('blocks derived_from provenance cycles (DAG invariant)', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    expect(wouldCreateDerivedCycle(project, 'U07', 'C01')).toBe(true);
    const res = createRelationInPlace(project, 'U07', 'C01', 'derived_from');
    expect(res.ok).toBe(false);
  });

  it('rejects self-loops and deduplicates identical relations', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    expect(createRelationInPlace(project, 'C01', 'C01', 'related_to').ok).toBe(false);
    const dup = createRelationInPlace(project, 'C01', 'U07', 'derived_from');
    expect(dup.ok).toBe(true);
    expect(dup.duplicate).toBe(true);
  });

  it('detects revision drift when source card gets a newer revision', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    const rel = project.relations.find((r) => r.id === 'rel-1')!;
    expect(isRevisionDrifted(project, rel)).toBe(false);

    const u07 = project.cards.find((c) => c.id === 'U07')!;
    u07.rev.push({
      id: 'rev-u07-v2',
      body: '更新后的原文',
      source: u07.rev[0].source,
      asset: null,
      at: new Date().toISOString()
    });
    u07.current = 'rev-u07-v2';

    expect(isRevisionDrifted(project, rel)).toBe(true);
  });

  it('flips relation direction safely when no cycle is introduced', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    const flipped = flipRelationInPlace(project, 'rel-4');
    expect(flipped.ok).toBe(true);
    const rel = project.relations.find((r) => r.id === 'rel-4')!;
    expect(rel.from).toBe('Q01');
    expect(rel.to).toBe('C01');
  });
});
