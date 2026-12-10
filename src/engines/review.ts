import {
  BLOCK_LABELS,
  Project,
  Release,
  ReportBlock,
  getCard,
  getCardDisplayTitle,
  getCurrentRevision,
  getLiveCard
} from '../types/schema';
import { getEvidenceRelations } from './relations';
import { canPublishCard, getPublishCandidates, type PublishCandidates } from './references';

/**
 * Author review (stage 5). Answers the four questions a revision raises:
 *   1. which sections and blocks does a changed source card reach?
 *   2. which judgements still point at the revision they were derived from?
 *   3. which author-written notes were never confirmed after the sources moved?
 *   4. what changes between the frozen V1 and the draft that is about to become V2?
 *
 * Everything here is read-only and derives from the project plus the last
 * frozen release. No new state: the panel only writes `reviewedAt` and can
 * re-anchor a `derived_from` edge, both through the normal store transactions.
 */

export type ImpactReason = 'direct' | 'evidence' | 'drawing';

export const IMPACT_LABELS: Record<ImpactReason, string> = {
  direct: '直接引用',
  evidence: '依据关系',
  drawing: '研究图绑定'
};

export interface ChangedCard {
  id: string;
  title: string;
  /** Current revision of the draft card. */
  at: string;
  /** The revision that was frozen in the last release, if the card was public. */
  frozenRevisionId: string | null;
}

export interface AffectedBlock {
  blockId: string;
  sectionId: string;
  sectionTitle: string;
  kind: ReportBlock['kind'];
  label: string;
  reasons: ImpactReason[];
  /** Changed cards that reached this block. */
  cardIds: string[];
}

export interface StaleAnchor {
  id: string;
  from: string;
  to: string;
  fromTitle: string;
  toTitle: string;
  /** Revision id the judgement is anchored to. */
  based: string;
  /** Current revision of the source card. */
  current: string;
  basedBody: string;
  currentBody: string;
  /** Evidence blocks that render this judgement. */
  blockIds: string[];
}

export interface ReviewNoteField {
  field: string;
  label: string;
  text: string;
}

export interface ReviewNote {
  blockId: string;
  sectionTitle: string;
  blockLabel: string;
  fields: ReviewNoteField[];
  /** Newest revision timestamp among the block's sources. */
  latestAt: string;
  /** Last confirmation, or null when the note was never reviewed. */
  reviewedAt: string | null;
}

export interface FieldChange {
  where: string;
  field: string;
  before: string;
  after: string;
}

export interface PublicationDiff {
  version: number;
  at: string;
  /** Required material that enters the public scope. */
  cardsAdded: string[];
  /** Optional evidence that could join the public scope once approved. */
  cardsOptional: string[];
  cardsRemoved: string[];
  cardsRevised: string[];
  relationsAdded: number;
  relationsRemoved: number;
  relationsRetyped: number;
  relationsReanchored: number;
  sectionsAdded: string[];
  sectionsRemoved: string[];
  blocksAdded: string[];
  blocksRemoved: string[];
  blocksMoved: string[];
  fieldsChanged: FieldChange[];
  reportTextChanged: string[];
}

export interface ReviewReport {
  release: Release | null;  changedCards: ChangedCard[];
  affectedBlocks: AffectedBlock[];
  staleAnchors: StaleAnchor[];
  notes: ReviewNote[];
  diff: PublicationDiff | null;
  /** Blocks that reference a card which is now archived or private. */
  brokenRefs: Array<{ blockId: string; sectionTitle: string; label: string; cardId: string; reason: string }>;
}

function lastRelease(project: Project): Release | null {
  return project.releases.reduce<Release | null>(
    (latest, item) => (!latest || latest.version < item.version ? item : latest), null);
}

/** Author-written expression text on a block, in a stable display order. */
export function authoredFields(project: Project, block: ReportBlock): ReviewNoteField[] {
  const fields: ReviewNoteField[] = [];
  const push = (field: string, label: string, value: string | undefined) => {
    if (typeof value === 'string' && value.trim()) fields.push({ field, label, text: value.trim() });
  };
  push('heading', '块标题', block.heading);
  push('caption', '读者说明', block.caption);
  push('criterion', '共同评价准则', block.criterion);
  push('reason', '决定与理由', block.reason);
  for (const [cardId, text] of Object.entries(block.optionNotes ?? {})) {
    if (!text.trim()) continue;
    const card = getCard(project, cardId);
    fields.push({ field: `option:${cardId}`, label: `方案评价 · ${getCardDisplayTitle(card)}`, text: text.trim() });
  }
  return fields;
}

/** Every card a block reads from, including evidence endpoints and bound drawings. */
export function blockSourceCards(project: Project, block: ReportBlock): string[] {
  const ids = new Set(block.refs);
  for (const edge of getEvidenceRelations(project, block.refs)) {
    ids.add(edge.from);
    ids.add(edge.to);
  }
  if (block.drawingRefs?.length) {
    for (const drawing of project.drawings ?? []) {
      if (!block.drawingRefs.includes(drawing.id)) continue;
      for (const point of drawing.points) if (point.binding) ids.add(point.binding.id);
      if (drawing.source) ids.add(drawing.source);
    }
  }
  return [...ids];
}

function revisionTime(project: Project, cardId: string): string {
  const card = getLiveCard(project, cardId);
  const revision = getCurrentRevision(card);
  return revision?.at ?? '';
}

function blockReason(project: Project, block: ReportBlock, changed: Set<string>): ImpactReason[] {
  const reasons = new Set<ImpactReason>();
  for (const ref of block.refs) if (changed.has(ref)) reasons.add('direct');
  if (block.kind === 'evidence') {
    for (const edge of getEvidenceRelations(project, block.refs)) {
      if (changed.has(edge.from) || changed.has(edge.to)) reasons.add('evidence');
    }
  }
  if (block.drawingRefs?.length) {
    for (const drawing of project.drawings ?? []) {
      if (!block.drawingRefs.includes(drawing.id)) continue;
      if (drawing.source && changed.has(drawing.source)) reasons.add('drawing');
      for (const point of drawing.points) {
        if (point.binding && changed.has(point.binding.id)) reasons.add('drawing');
      }
    }
  }
  return [...reasons];
}

/**
 * Cards that were public in the frozen release and have moved since. Cards that
 * were never published are not "changes to review": they enter the report as an
 * addition and are reported by the V1 comparison instead.
 */
export function changedCardsSince(project: Project, release: Release | null): ChangedCard[] {
  if (!release) return [];
  const frozen = new Map(release.json.cards.map((card) => [card.id, card]));
  const changed: ChangedCard[] = [];
  for (const card of project.cards) {
    const before = frozen.get(card.id);
    if (!before) continue;
    if (!canPublishCard(project, card.id)) continue;
    const revision = getCurrentRevision(card);
    if (!revision) continue;
    if (before.revision.id === revision.id && before.title === card.title) continue;
    changed.push({
      id: card.id,
      title: getCardDisplayTitle(card),
      at: revision.at,
      frozenRevisionId: before.revision.id
    });
  }
  return changed;
}

export function affectedBlocks(project: Project, changedIds: string[]): AffectedBlock[] {
  const changed = new Set(changedIds);
  if (!changed.size) return [];
  const affected: AffectedBlock[] = [];
  for (const section of project.report.sections) {
    for (const block of section.blocks) {
      const reasons = blockReason(project, block, changed);
      if (!reasons.length) continue;
      affected.push({
        blockId: block.id,
        sectionId: section.id,
        sectionTitle: section.title || '未命名章节',
        kind: block.kind,
        label: BLOCK_LABELS[block.kind],
        reasons,
        cardIds: blockSourceCards(project, block).filter((id) => changed.has(id))
      });
    }
  }
  return affected;
}

/** Judgements (`derived_from`) still anchored to a revision the source has moved past. */
export function staleAnchors(project: Project): StaleAnchor[] {
  const anchors: StaleAnchor[] = [];
  for (const edge of project.relations) {
    if (edge.type !== 'derived_from' || !edge.based) continue;
    const source = getCard(project, edge.to);
    const judgment = getCard(project, edge.from);
    if (!source || !judgment) continue;
    if (source.current === edge.based) continue;
    const anchored = source.rev.find((revision) => revision.id === edge.based);
    const current = getCurrentRevision(source);
    if (!anchored || !current) continue;
    anchors.push({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      fromTitle: getCardDisplayTitle(judgment),
      toTitle: getCardDisplayTitle(source),
      based: edge.based,
      current: current.id,
      basedBody: anchored.body,
      currentBody: current.body,
      blockIds: project.report.sections.flatMap((section) => section.blocks
        .filter((block) => block.kind === 'evidence' && block.refs.includes(edge.from))
        .map((block) => block.id))
    });
  }
  return anchors;
}

/**
 * Notes that deserve another look: any authored text whose block was never
 * confirmed, or was confirmed before the newest source revision landed.
 */
export function notesToReview(project: Project): ReviewNote[] {
  const notes: ReviewNote[] = [];
  for (const section of project.report.sections) {
    for (const block of section.blocks) {
      const fields = authoredFields(project, block);
      if (!fields.length) continue;
      const latestAt = blockSourceCards(project, block)
        .map((id) => revisionTime(project, id))
        .reduce((latest, value) => (value > latest ? value : latest), '');
      const reviewedAt = block.reviewedAt ?? null;
      if (reviewedAt && (!latestAt || reviewedAt >= latestAt)) continue;
      notes.push({
        blockId: block.id,
        sectionTitle: section.title || '未命名章节',
        blockLabel: BLOCK_LABELS[block.kind],
        fields,
        latestAt,
        reviewedAt
      });
    }
  }
  return notes;
}

const BLOCK_FIELD_LABELS = {
  heading: '块标题',
  caption: '读者说明',
  criterion: '共同评价准则',
  reason: '决定与理由'
} as const;

/**
 * V1 -> draft comparison. Uses the candidate scope (what would be public if the
 * author approves everything eligible), so the answer does not depend on which
 * checkboxes happen to be ticked in this session.
 */
export function diffPublication(
  project: Project,
  release: Release,
  candidates: PublishCandidates = getPublishCandidates(project)
): PublicationDiff {
  const publicIds = new Set([...candidates.direct, ...candidates.sources].filter((id) => canPublishCard(project, id)));
  const directIds = candidates.direct.filter((id) => canPublishCard(project, id));
  const sourceIds = candidates.sources.filter((id) => canPublishCard(project, id));
  const frozen = release.json.cards;
  const frozenIds = new Set(frozen.map((card) => card.id));

  const cardsAdded = directIds.filter((id) => !frozenIds.has(id)).map((id) => getCardDisplayTitle(getLiveCard(project, id)));
  const cardsOptional = sourceIds.filter((id) => !frozenIds.has(id)).map((id) => getCardDisplayTitle(getLiveCard(project, id)));
  const cardsRemoved = frozen.filter((card) => !publicIds.has(card.id)).map((card) => card.title || '未命名材料');
  const cardsRevised: string[] = [];
  for (const card of frozen) {
    if (!publicIds.has(card.id)) continue;
    const live = getLiveCard(project, card.id);
    if (!live) continue;
    const revision = getCurrentRevision(live);
    if (!revision) continue;
    if (revision.id !== card.revision.id || live.title !== card.title) cardsRevised.push(getCardDisplayTitle(live));
  }

  // Relations are compared only where both endpoints were public in V1 and remain
  // public now. Edges that only exist because an optional source was approved in
  // one version and skipped in the other are not a change to the deliverable.
  const bothPublic = new Set([...frozenIds].filter((id) => publicIds.has(id)));
  const beforeRelations = new Map(release.json.relations
    .filter((edge) => bothPublic.has(edge.from) && bothPublic.has(edge.to))
    .map((edge) => [edge.id, edge]));
  const afterRelations = new Map(project.relations
    .filter((edge) => bothPublic.has(edge.from) && bothPublic.has(edge.to))
    .map((edge) => [edge.id, edge]));
  let relationsAdded = 0;
  let relationsRemoved = 0;
  let relationsRetyped = 0;
  let relationsReanchored = 0;
  for (const id of afterRelations.keys()) if (!beforeRelations.has(id)) relationsAdded += 1;
  for (const id of beforeRelations.keys()) if (!afterRelations.has(id)) relationsRemoved += 1;
  for (const [id, edge] of afterRelations) {
    const before = beforeRelations.get(id);
    if (!before) continue;
    if (before.type !== edge.type) relationsRetyped += 1;
    else if ((before.based ?? null) !== (edge.based ?? null)) relationsReanchored += 1;
  }
  const beforeSections = new Map(release.json.report.sections.map((section) => [section.id, section]));
  const afterSections = new Map(project.report.sections.map((section) => [section.id, section]));
  const sectionsAdded = project.report.sections.filter((section) => !beforeSections.has(section.id))
    .map((section) => section.title || '未命名章节');
  const sectionsRemoved = release.json.report.sections.filter((section) => !afterSections.has(section.id))
    .map((section) => section.title || '未命名章节');

  const beforeBlocks = new Map(release.json.report.sections.flatMap((section) =>
    section.blocks.map((block) => [block.id, { block, section }] as const)));
  const afterBlocks = new Map(project.report.sections.flatMap((section) =>
    section.blocks.map((block) => [block.id, { block, section }] as const)));
  const describe = (block: ReportBlock, sectionTitle: string) =>
    `${sectionTitle || '未命名章节'} · ${BLOCK_LABELS[block.kind]}`;
  const blocksAdded = [...afterBlocks].filter(([id]) => !beforeBlocks.has(id))
    .map(([, value]) => describe(value.block, value.section.title));
  const blocksRemoved = [...beforeBlocks].filter(([id]) => !afterBlocks.has(id))
    .map(([, value]) => describe(value.block, value.section.title));
  const describeChoice = (id: string | null) => id ? getCardDisplayTitle(getLiveCard(project, id)) : '无';
  const blocksMoved: string[] = [];
  const fieldsChanged: FieldChange[] = [];
  for (const [id, value] of afterBlocks) {
    const before = beforeBlocks.get(id);
    if (!before) continue;
    const where = describe(value.block, value.section.title);
    if (before.section.id !== value.section.id) blocksMoved.push(`${where} · 从「${before.section.title}」移入`);
    for (const field of ['heading', 'caption', 'criterion', 'reason'] as const) {
      const beforeValue = (before.block[field] ?? '') as string;
      const afterValue = (value.block[field] ?? '') as string;
      if (beforeValue !== afterValue) {
        fieldsChanged.push({ where, field: BLOCK_FIELD_LABELS[field], before: beforeValue, after: afterValue });
      }
    }
    if ((before.block.choice ?? null) !== (value.block.choice ?? null)) {
      fieldsChanged.push({
        where, field: '暂定选择',
        before: describeChoice(before.block.choice ?? null),
        after: describeChoice(value.block.choice ?? null)
      });
    }
    if (before.block.refs.join('|') !== value.block.refs.join('|')) {
      fieldsChanged.push({
        where, field: '引用对象',
        before: before.block.refs.map((ref) => getCardDisplayTitle(getLiveCard(project, ref))).join('、'),
        after: value.block.refs.map((ref) => getCardDisplayTitle(getLiveCard(project, ref))).join('、')
      });
    }
  }

  const reportTextChanged: string[] = [];
  if (release.json.report.title !== project.report.title) reportTextChanged.push('文档标题已修改');
  if (release.json.report.intro !== project.report.intro) reportTextChanged.push('导语已修改');

  return {
    version: release.version,
    at: release.at,
    cardsAdded,
    cardsOptional,
    cardsRemoved,
    cardsRevised,
    relationsAdded,
    relationsRemoved,
    relationsRetyped,
    relationsReanchored,
    sectionsAdded,
    sectionsRemoved,
    blocksAdded,
    blocksRemoved,
    blocksMoved,
    fieldsChanged,
    reportTextChanged
  };
}

export function diffTotal(diff: PublicationDiff): number {
  // Optional evidence is informational: it only enters the public scope when the
  // author approves it, so it does not count as a change to the deliverable.
  return diff.cardsAdded.length + diff.cardsRemoved.length + diff.cardsRevised.length +
    diff.relationsAdded + diff.relationsRemoved + diff.relationsRetyped + diff.relationsReanchored +
    diff.sectionsAdded.length + diff.sectionsRemoved.length + diff.blocksAdded.length +
    diff.blocksRemoved.length + diff.blocksMoved.length + diff.fieldsChanged.length +
    diff.reportTextChanged.length;
}

export function buildReview(project: Project): ReviewReport {
  const release = lastRelease(project);
  const changed = changedCardsSince(project, release);
  const blocks = affectedBlocks(project, changed.map((card) => card.id));
  const brokenRefs = project.report.sections.flatMap((section) => section.blocks.flatMap((block) =>
    block.refs.flatMap((cardId) => {
      const card = getCard(project, cardId);
      if (!card) return [{ blockId: block.id, sectionTitle: section.title || '未命名章节', label: BLOCK_LABELS[block.kind], cardId, reason: '引用已删除' }];
      if (card.archived) return [{ blockId: block.id, sectionTitle: section.title || '未命名章节', label: BLOCK_LABELS[block.kind], cardId, reason: '引用已归档' }];
      if (card.private) return [{ blockId: block.id, sectionTitle: section.title || '未命名章节', label: BLOCK_LABELS[block.kind], cardId, reason: '引用为私人材料' }];
      return [];
    })));
  return {
    release,
    changedCards: changed,
    affectedBlocks: blocks,
    staleAnchors: staleAnchors(project),
    notes: notesToReview(project),
    diff: release ? diffPublication(project, release) : null,
    brokenRefs
  };
}
