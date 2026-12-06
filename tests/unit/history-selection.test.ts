import { describe, it, expect } from 'vitest';
import demoSeed from '../../fixtures/demo-project.json';
import { Project, deepClone } from '../../src/types/schema';
import { HistoryStack } from '../../src/engines/history';
import { selectCards, selectEdge, reconcileSelection } from '../../src/engines/selection';

describe('HistoryStack & SelectionEngine', () => {
  it('enforces mutual exclusion between cards and edges in SelectionEngine', () => {
    const project = deepClone(demoSeed) as unknown as Project;
    const s1 = selectCards(project, ['C01', 'U07']);
    expect(s1.kind).toBe('cards');
    expect(s1.edgeId).toBeNull();

    const s2 = selectEdge(project, 'rel-1');
    expect(s2.kind).toBe('edge');
    expect(s2.cardIds).toEqual([]);

    project.cards.find((c) => c.id === 'C01')!.archived = true;
    const s3 = reconcileSelection(project, s1);
    expect(s3.cardIds).toEqual(['U07']);
  });

  it('preserves immutable releases across undo and redo', () => {
    const history = new HistoryStack(20);
    const p0 = deepClone(demoSeed) as unknown as Project;
    history.push(p0, '修改标题');

    const p1 = deepClone(p0);
    p1.title = '新标题';
    p1.releases.push({
      id: 'rel-snap-1',
      version: 1,
      at: new Date().toISOString(),
      html: '<html>V1</html>',
      json: {
        schemaVersion: 3,
        version: 1,
        at: new Date().toISOString(),
        title: 'V1',
        report: p1.report,
        cards: [],
        relations: []
      }
    });
    const undone = history.undo(p1);
    expect(undone).not.toBeNull();
    expect(undone!.project.title).toBe('从思考到表达');
    expect(undone!.project.releases.length).toBe(1);
    expect(undone!.project.releases).toBe(p1.releases);
    expect(history.redo(undone!.project)?.project.releases).toBe(p1.releases);
  });
});
