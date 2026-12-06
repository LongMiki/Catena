import {
  Project,
  Relation,
  RelationType,
  CardRevision,
  getCard,
  getCurrentRevision,
  getLiveCard,
  uid
} from '../types/schema';

export interface RelationResult {
  ok: boolean;
  edgeId?: string;
  error?: string;
  duplicate?: boolean;
}

export function getRelatedCardIds(project: Project, cardIds: string[]): string[] {
  const idSet = new Set(cardIds);
  const out = new Set<string>();
  for (const r of project.relations) {
    if (idSet.has(r.from) || idSet.has(r.to)) {
      out.add(r.from);
      out.add(r.to);
    }
  }
  return [...out];
}

export function getEvidenceRelations(project: Project, cardIds: string[]): Relation[] {
  const idSet = new Set(cardIds);
  return project.relations.filter(
    (r) =>
      (idSet.has(r.from) && r.type === 'derived_from') ||
      (idSet.has(r.to) && (r.type === 'supports' || r.type === 'challenges'))
  );
}

export function wouldCreateDerivedCycle(
  project: Project,
  from: string,
  to: string,
  ignoreEdgeId: string | null = null
): boolean {
  if (from === to) return true;
  const stack = [to];
  const seen = new Set<string>();
  while (stack.length) {
    const node = stack.pop()!;
    if (node === from) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    for (const r of project.relations) {
      if (r.id !== ignoreEdgeId && r.type === 'derived_from' && r.from === node) {
        stack.push(r.to);
      }
    }
  }
  return false;
}

export function findDuplicateRelation(
  project: Project,
  from: string,
  to: string,
  type: RelationType,
  ignoreEdgeId: string | null = null
): Relation | undefined {
  return project.relations.find(
    (r) =>
      r.id !== ignoreEdgeId &&
      r.type === type &&
      ((r.from === from && r.to === to) ||
        (type === 'related_to' && r.from === to && r.to === from))
  );
}

const assetKey = (asset: CardRevision['asset']) =>
  asset ? [asset.id, asset.mime, asset.size, asset.name].join('|') : '';

/**
 * "Drifted" means the anchored revision no longer carries the same content as
 * the current one. Comparing only ids made every pointer move look like drift —
 * for example attaching an image to a source card spawned a new revision with an
 * identical body and lit up "出处已更新" on every derived card.
 */
export function isRevisionDrifted(project: Project, rel: Relation): boolean {
  if (rel.type !== 'derived_from' || !rel.based) return false;
  const sourceCard = getCard(project, rel.to);
  if (!sourceCard || sourceCard.current === rel.based) return false;
  const anchored = sourceCard.rev.find((revision) => revision.id === rel.based);
  const current = getCurrentRevision(sourceCard);
  if (!anchored || !current) return true;
  return anchored.body !== current.body ||
    anchored.source !== current.source ||
    assetKey(anchored.asset) !== assetKey(current.asset);
}

export function hasDriftedOrigins(project: Project, cardId: string): boolean {
  return project.relations.some((r) => r.from === cardId && isRevisionDrifted(project, r));
}

export function createRelationInPlace(
  project: Project,
  from: string,
  to: string,
  type: RelationType = 'related_to',
  note = ''
): RelationResult {
  if (!from || !to || from === to) {
    return { ok: false, error: '请选择两个不同对象' };
  }
  const src = getLiveCard(project, from);
  const dst = getLiveCard(project, to);
  if (!src || !dst) {
    return { ok: false, error: '关系端点不可用或已归档' };
  }
  const dup = findDuplicateRelation(project, from, to, type);
  if (dup) {
    return { ok: true, edgeId: dup.id, duplicate: true };
  }
  if (type === 'derived_from' && wouldCreateDerivedCycle(project, from, to)) {
    return { ok: false, error: '不能形成循环来源' };
  }
  const id = uid();
  project.relations.push({
    id,
    from,
    to,
    type,
    note,
    based: type === 'derived_from' ? getCurrentRevision(dst)?.id ?? null : null
  });
  return { ok: true, edgeId: id };
}

export function changeRelationTypeInPlace(
  project: Project,
  edgeId: string,
  nextType: RelationType
): RelationResult {
  const edge = project.relations.find((r) => r.id === edgeId);
  if (!edge) return { ok: false, error: '关系不存在' };
  if (edge.type === nextType) return { ok: true, edgeId };
  if (nextType === 'derived_from' && wouldCreateDerivedCycle(project, edge.from, edge.to, edge.id)) {
    return { ok: false, error: '不能形成来源循环' };
  }
  if (findDuplicateRelation(project, edge.from, edge.to, nextType, edge.id)) {
    return { ok: false, error: '已存在相同语义关系' };
  }
  edge.type = nextType;
  edge.based =
    nextType === 'derived_from' ? getCurrentRevision(getCard(project, edge.to))?.id ?? null : null;
  return { ok: true, edgeId };
}

export function flipRelationInPlace(project: Project, edgeId: string): RelationResult {
  const edge = project.relations.find((r) => r.id === edgeId);
  if (!edge) return { ok: false, error: '关系不存在' };
  if (findDuplicateRelation(project, edge.to, edge.from, edge.type, edge.id)) {
    return { ok: false, error: '反向已存在相同关系' };
  }
  if (edge.type === 'derived_from' && wouldCreateDerivedCycle(project, edge.to, edge.from, edge.id)) {
    return { ok: false, error: '交换方向后将形成来源循环' };
  }
  [edge.from, edge.to] = [edge.to, edge.from];
  edge.based =
    edge.type === 'derived_from' ? getCurrentRevision(getCard(project, edge.to))?.id ?? null : null;
  return { ok: true, edgeId };
}
