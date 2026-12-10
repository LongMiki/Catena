import { Project, getAllBlocks, getLiveCard } from '../types/schema';

export type SelectionKind = 'none' | 'cards' | 'edge' | 'block' | 'drawings' | 'mixed';

export interface SelectionState {
  drawingIds?: string[];
  kind: SelectionKind;
  cardIds: string[];
  edgeId: string | null;
  blockId: string | null;
}

export const EMPTY_SELECTION: SelectionState = {
  kind: 'none',
  cardIds: [],
  edgeId: null,
  blockId: null
};

export function selectCards(project: Project, ids: string[]): SelectionState {
  const validIds = [...new Set(ids)].filter((id) => Boolean(getLiveCard(project, id)));
  return validIds.length
    ? { kind: 'cards', cardIds: validIds, edgeId: null, blockId: null }
    : { ...EMPTY_SELECTION };
}

export function toggleCardSelection(
  project: Project,
  current: SelectionState,
  id: string
): SelectionState {
  if (!getLiveCard(project, id)) return current;
  const nextIds = current.cardIds.includes(id)
    ? current.cardIds.filter((x) => x !== id)
    : [...current.cardIds, id];
  return current.drawingIds?.length
    ? reconcileSelection(project,{...current,kind:'mixed',cardIds:nextIds})
    : selectCards(project,nextIds);
}

export function selectEdge(project: Project, edgeId: string): SelectionState {
  const exists = project.relations.some((r) => r.id === edgeId);
  return exists
    ? { kind: 'edge', cardIds: [], edgeId, blockId: null }
    : { ...EMPTY_SELECTION };
}

export function selectBlock(project: Project, blockId: string): SelectionState {
  const exists = getAllBlocks(project).some((b) => b.id === blockId);
  return exists
    ? { kind: 'block', cardIds: [], edgeId: null, blockId }
    : { ...EMPTY_SELECTION };
}

export function reconcileSelection(project: Project, sel: SelectionState): SelectionState {
  if (sel.kind==='drawings'||sel.kind==='mixed') {
    const drawingIds=sel.drawingIds?.filter(id=>project.drawings?.some(d=>d.id===id));
    const cards=selectCards(project,sel.cardIds);
    return drawingIds?.length ? {...cards,kind:cards.cardIds.length?'mixed':'drawings',drawingIds} : cards;
  }
  const cardIds = sel.cardIds.filter((id) => Boolean(getLiveCard(project, id)));
  const edgeId = sel.edgeId && project.relations.some((r) => r.id === sel.edgeId) ? sel.edgeId : null;
  const blockId =
    sel.blockId && getAllBlocks(project).some((b) => b.id === sel.blockId) ? sel.blockId : null;

  if (cardIds.length) return { kind: 'cards', cardIds, edgeId: null, blockId: null };
  if (edgeId) return { kind: 'edge', cardIds: [], edgeId, blockId: null };
  if (blockId) return { kind: 'block', cardIds: [], edgeId: null, blockId };
  return { ...EMPTY_SELECTION };
}

export function getProjectableCardIds(project: Project, sel: SelectionState): string[] {
  return sel.cardIds.filter((id) => {
    const c = getLiveCard(project, id);
    return Boolean(c && c.kind !== 'heading');
  });
}
