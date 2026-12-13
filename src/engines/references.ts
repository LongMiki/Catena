import {
  Card,
  CardRevision,
  Project,
  Relation,
  ReportBlock,
  getAllBlocks,
  getCurrentRevision,
  getLiveCard
} from '../types/schema';
import { getEvidenceRelations, isRevisionDrifted } from './relations';

export interface ResolvedCardRef {
  status: 'ok' | 'missing' | 'unapproved';
  card: Card | null;
  revision: CardRevision | null;
}

export interface PublishCandidates {
  direct: string[];
  sources: string[];
  drifted: Relation[];
  blockers: string[];
  evidence: Relation[];
}

export function canPublishCard(project: Project, id: string): boolean {
  const card = getLiveCard(project, id);
  return Boolean(card && !card.private && (!card.aiDraft||card.aiReviewedRevision===card.current) && card.kind !== 'heading' && getCurrentRevision(card));
}

export function getReferencingBlocks(project: Project, cardId: string): ReportBlock[] {
  return getAllBlocks(project).filter((b) => b.refs.includes(cardId));
}

export function resolveCardReference(
  project: Project,
  cardId: string,
  allowedIds: Set<string> | null = null
): ResolvedCardRef {
  const c = getLiveCard(project, cardId);
  if (!c) return { status: 'missing', card: null, revision: null };
  if (allowedIds && !allowedIds.has(cardId)) {
    return { status: 'unapproved', card: c, revision: null };
  }
  return { status: 'ok', card: c, revision: getCurrentRevision(c) ?? null };
}

export function getPublishCandidates(project: Project): PublishCandidates {
  const allBlocks = getAllBlocks(project);
  const direct = [...new Set(allBlocks.flatMap((b) => b.refs))];
  const directSet = new Set(direct);

  const evidenceBlocks = allBlocks.filter((b) => b.kind === 'evidence');
  const sourcesSet = new Set<string>();
  const driftedMap = new Map<string, Relation>();
  const evidence = new Map<string, Relation>();

  for (const b of evidenceBlocks) {
    for (const rel of getEvidenceRelations(project, b.refs)) {
      evidence.set(rel.id, rel);
      const targetId = rel.type === 'derived_from' ? rel.to : rel.from;
      if (!directSet.has(targetId)) {
        sourcesSet.add(targetId);
      }
      if (isRevisionDrifted(project, rel) && getLiveCard(project, rel.to) && !driftedMap.has(rel.id)) {
        driftedMap.set(rel.id, rel);
      }
    }
  }

  const blockers = direct.filter((id) => !canPublishCard(project, id));

  return {
    direct,
    sources: [...sourcesSet],
    drifted: [...driftedMap.values()],
    blockers,
    evidence: [...evidence.values()]
  };
}

export function getPublicationScope(project: Project, approvedIds: Set<string>, approvedHistoryEdgeIds: Set<string>) {
  const candidates = getPublishCandidates(project);
  const allowed = new Set([...candidates.direct, ...candidates.sources]
    .filter((id) => approvedIds.has(id) && canPublishCard(project, id)));
  const historical = new Set(candidates.drifted.filter((edge) => allowed.has(edge.from) && allowed.has(edge.to) &&
    approvedHistoryEdgeIds.has(edge.id) && !getLiveCard(project,edge.to)?.aiDraft && getLiveCard(project, edge.to)?.rev.some((revision) => revision.id === edge.based))
    .map((edge) => edge.id));
  return { candidates, allowed, historical };
}

export function getPublicationRevisions(project: Project, scope: ReturnType<typeof getPublicationScope>): CardRevision[] {
  const { candidates, allowed, historical } = scope;
  return [
    ...[...allowed].map((id) => getCurrentRevision(getLiveCard(project, id))!),
    ...candidates.drifted.filter((edge) => historical.has(edge.id))
      .map((edge) => getLiveCard(project, edge.to)!.rev.find((revision) => revision.id === edge.based)!)
  ];
}
