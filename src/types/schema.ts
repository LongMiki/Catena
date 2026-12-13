export type CardKind =
  | 'fragment'
  | 'source'
  | 'image'
  | 'link'
  | 'file'
  | 'insight'
  | 'question'
  | 'option'
  | 'decision'
  | 'heading';

export type RelationType =
  | 'derived_from'
  | 'supports'
  | 'challenges'
  | 'addresses'
  | 'related_to';

export type BlockKind = 'reading' | 'image' | 'evidence' | 'compare';

export type WorkspaceMode = 'canvas' | 'report' | 'preview';

export interface AssetMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
  /** Optional inline DataURL used for demo seed or compiled static snapshot */
  inlineDataUrl?: string;
}

export interface CardRevision {
  id: string;
  body: string;
  source: string;
  asset: AssetMeta | null;
  at: string;
  previousRevisionId?: string | null;
}

export interface Card {
  aiDraft?: boolean;
  aiReviewedRevision?: string;
  displayFormat?: import('../engines/content').Format;
  locked?: boolean;
  layer?: number;
  id: string;
  kind: CardKind;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  group: string | null;
  private: boolean;
  archived: boolean;
  /** Canvas visibility only: hidden cards stay in the report and releases. */
  hidden?: boolean;
  rev: CardRevision[];
  current: string;
  at: string;
}

export interface Relation {
  id: string;
  from: string;
  to: string;
  type: RelationType;
  note: string;
  /** Revision ID of `to` card anchored when `derived_from` was created */
  based: string | null;
}

export interface Group {
  parentId?: string;
  id: string;
  title: string;
}

export interface ReportBlock {
  drawingRefs?:string[];
  figureImage?:string;
  figureNotes?:string[];
  id: string;
  kind: BlockKind;
  refs: string[];
  heading?: string;
  caption: string;
  criterion?: string;
  choice?: string | null;
  optionNotes?: Record<string, string>;
  reason?: string;
  /**
   * When the author last confirmed this block's expression text against its
   * sources. Missing means "never reviewed"; the review panel flags the block
   * until it is written or explicitly confirmed.
   */
  reviewedAt?: string;
}

export interface ReportSection {
  id: string;
  title: string;
  blocks: ReportBlock[];
}

export interface Report {
  title: string;
  subtitle?: string;
  author?: string;
  intro: string;
  sections: ReportSection[];
}

export interface FrozenCardSnapshot {
  id: string;
  kind: CardKind;
  title: string;
  revision: {
    id: string;
    body: string;
    source: string;
    asset: { name: string; mime: string; data: string } | null;
  };
  historical: Array<{
    id: string;
    body: string;
    source: string;
    asset: { name: string; mime: string; data: string } | null;
  }>;
}

export interface FrozenRelationSnapshot {
  id: string;
  from: string;
  to: string;
  type: RelationType;
  based: string | null;
}

export interface ReleaseJsonManifest {
  schemaVersion: 3;
  generator?: string;
  seal?: string;
  version: number;
  at: string;
  title: string;
  report: Report;
  cards: FrozenCardSnapshot[];
  relations: FrozenRelationSnapshot[];
}

export interface Release {
  id: string;
  version: number;
  at: string;
  html: string;
  /**
   * CRC32 of `html`, written at freeze time. Releases stored by older builds
   * may omit it; the structural whitelist in `assertStaticRelease` still applies.
   */
  integrity?: string;
  json: ReleaseJsonManifest;
}

export type CanvasBackground = 'paper' | 'warm' | 'cool' | 'blueprint' | 'custom';
export type CanvasGrid = 'dots' | 'grid' | 'none';
export interface CanvasSettings {
  background: CanvasBackground;
  custom: string;
  grid: CanvasGrid;
  density: 16 | 24 | 32;
}
export const DEFAULT_CANVAS_SETTINGS: CanvasSettings = {
  background: 'paper', custom: '#F7F7F3', grid: 'dots', density: 24
};
export const CANVAS_PRESETS: Record<Exclude<CanvasBackground, 'custom'>, { label: string; color: string }> = {
  paper: { label: '纸白', color: '#F7F7F3' },
  warm: { label: '暖灰', color: '#FAF6EC' },
  cool: { label: '冷灰', color: '#F4F5F6' },
  blueprint: { label: '蓝图', color: '#EDF1F5' }
};

export interface Project {
  drawings?: Drawing[];
  drawingTemplates?: DrawingTemplate[];
  canvas?: CanvasSettings;
  schemaVersion: 3;
  id: string;
  title: string;
  cards: Card[];
  relations: Relation[];
  groups: Group[];
  report: Report;
  releases: Release[];
}

export const CARD_KINDS: Record<CardKind, { label: string; icon: string }> = {
  fragment: { label: '随手笔记', icon: 'note' },
  source: { label: '研究资料', icon: 'quote' },
  image: { label: '图片', icon: 'image' },
  link: { label: '网页链接', icon: 'link' },
  file: { label: '文件附件', icon: 'file' },
  insight: { label: '洞察', icon: 'spark' },
  question: { label: '设计议题', icon: 'question' },
  option: { label: '备选方案', icon: 'layers' },
  decision: { label: '设计决定', icon: 'check' },
  heading: { label: '空间标题', icon: 'text' }
};

export const RELATION_LABELS: Record<RelationType, string> = {
  derived_from: '来源于',
  supports: '支持',
  challenges: '反驳 / 限制',
  addresses: '回应',
  related_to: '一般关联'
};

export const BLOCK_LABELS: Record<BlockKind, string> = {
  reading: '阅读块',
  image: '图文块',
  evidence: '依据关系',
  compare: '双方案比较'
};

const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function getCard(project: Project, id: string): Card | undefined {
  return project.cards.find((c) => c.id === id);
}

export function getLiveCard(project: Project, id: string): Card | null {
  const c = getCard(project, id);
  return c && !c.archived ? c : null;
}

export function getCurrentRevision(card: Card | null | undefined): CardRevision | undefined {
  if (!card) return undefined;
  return card.rev.find((r) => r.id === card.current);
}

export function getCardDisplayTitle(card: Card | null | undefined): string {
  if (!card) return '缺失对象';
  return card.title || getCurrentRevision(card)?.body.slice(0, 26) || '未命名卡片';
}

export function getAllBlocks(project: Project): ReportBlock[] {
  return project.report.sections.flatMap((s) => s.blocks);
}

export function validateProject(raw: unknown): raw is Project {
  if (!raw || typeof raw !== 'object') return false;
  const d = raw as Partial<Project>;
  if (!validScene(d.drawings,d.drawingTemplates)) return false;
  if (d.schemaVersion !== 3 || typeof d.id !== 'string' || !SAFE_ID_RE.test(d.id) ||
    typeof d.title !== 'string') return false;
  if (
    !Array.isArray(d.cards) ||
    !Array.isArray(d.relations) ||
    !Array.isArray(d.groups) ||
    !Array.isArray(d.releases) ||
    !d.report || typeof d.report.title !== 'string' || typeof d.report.intro !== 'string' ||
    !Array.isArray(d.report.sections)
  ) {
    return false;
  }

  const groupIds = new Set<string>();
  for (const g of d.groups) {
    if (!g || typeof g.id !== 'string' || !SAFE_ID_RE.test(g.id) || groupIds.has(g.id) ||
      typeof g.title !== 'string') {
      return false;
    }
    groupIds.add(g.id);
  }
  const parents=new Map(d.groups.map(g=>[g.id,g.parentId]));
  for(const g of d.groups){
    const visited=new Set([g.id]);
    for(let parent=g.parentId;parent!==undefined;parent=parents.get(parent)){
      if(!groupIds.has(parent)||visited.has(parent))return false;
      visited.add(parent);
    }
  }

  const cardIds = new Set<string>();
  const revisions = new Map<string, Set<string>>();
  for (const c of d.cards) {
    if (
      !c ||
      typeof c.id !== 'string' ||
      !SAFE_ID_RE.test(c.id) ||
      cardIds.has(c.id) || typeof c.title !== 'string' ||
      typeof c.private !== 'boolean' || typeof c.archived !== 'boolean' ||
      !Object.hasOwn(CARD_KINDS, c.kind) ||
      !Array.isArray(c.rev) ||
      !c.rev.some((r) => r && r.id === c.current) ||
      ![c.x, c.y, c.w, c.h].every(Number.isFinite) ||
      c.w <= 0 || c.h <= 0 ||
      (c.group !== null && (typeof c.group !== 'string' || !groupIds.has(c.group)))
    ) {
      return false;
    }
    const revisionIds = new Set<string>();
    for (const revision of c.rev) {
      const asset = revision?.asset;
      if (!revision || typeof revision.id !== 'string' || !SAFE_ID_RE.test(revision.id) ||
        revisionIds.has(revision.id) || typeof revision.body !== 'string' || typeof revision.source !== 'string' ||
        typeof revision.at !== 'string' || (asset !== null && (!asset || typeof asset.id !== 'string' ||
          !SAFE_ID_RE.test(asset.id) || typeof asset.name !== 'string' || typeof asset.mime !== 'string' ||
          !Number.isSafeInteger(asset.size) || asset.size < 0 ||
          (asset.inlineDataUrl !== undefined && typeof asset.inlineDataUrl !== 'string')))) return false;
      revisionIds.add(revision.id);
    }
    cardIds.add(c.id);
    revisions.set(c.id, revisionIds);
  }

  const sectionIds = new Set<string>();
  const blockIds = new Set<string>();
  for (const s of d.report.sections) {
    if (!s || typeof s.id !== 'string' || !SAFE_ID_RE.test(s.id) || sectionIds.has(s.id) ||
      typeof s.title !== 'string' || !Array.isArray(s.blocks)) {
      return false;
    }
    sectionIds.add(s.id);
    for (const b of s.blocks) {
      if (
        !b ||
        typeof b.id !== 'string' ||
        !SAFE_ID_RE.test(b.id) ||
        blockIds.has(b.id) || !Object.hasOwn(BLOCK_LABELS, b.kind) ||
        typeof b.caption !== 'string' ||
        [b.heading, b.criterion, b.reason].some((value) => value !== undefined && typeof value !== 'string') ||
        (b.choice != null && typeof b.choice !== 'string') ||
        (b.optionNotes !== undefined && (!b.optionNotes || typeof b.optionNotes !== 'object' ||
          Array.isArray(b.optionNotes) || Object.values(b.optionNotes).some((value) => typeof value !== 'string'))) ||
        (b.reviewedAt !== undefined && (typeof b.reviewedAt !== 'string' || !Number.isFinite(Date.parse(b.reviewedAt)))) ||
        !Array.isArray(b.refs) ||
        !b.refs.length ||
        new Set(b.refs).size !== b.refs.length ||
        !b.refs.every((id) => typeof id === 'string' && cardIds.has(id)) ||
        (b.choice != null && !b.refs.includes(b.choice))
      ) {
        return false;
      }
      blockIds.add(b.id);
    }
  }

  const relationIds = new Set<string>();
  const graph = new Map<string, string[]>();
  const inbound = new Map([...cardIds].map((id) => [id, 0]));
  for (const r of d.relations) {
    if (
      !r ||
      typeof r.id !== 'string' ||
      !SAFE_ID_RE.test(r.id) ||
      relationIds.has(r.id) || r.from === r.to || typeof r.note !== 'string' ||
      !Object.hasOwn(RELATION_LABELS, r.type) ||
      !cardIds.has(r.from) ||
      !cardIds.has(r.to)
    ) {
      return false;
    }
    relationIds.add(r.id);
    if (r.type === 'derived_from') {
      if (!r.based || !revisions.get(r.to)?.has(r.based)) return false;
      const neighbors = graph.get(r.from) ?? [];
      neighbors.push(r.to);
      graph.set(r.from, neighbors);
      inbound.set(r.to, inbound.get(r.to)! + 1);
    }
  }

  const queue = [...cardIds].filter((id) => !inbound.get(id));
  for (let i = 0; i < queue.length; i++) {
    for (const target of graph.get(queue[i]) ?? []) {
      const count = inbound.get(target)! - 1;
      inbound.set(target, count);
      if (!count) queue.push(target);
    }
  }
  if (queue.length !== cardIds.size) return false;
  const releaseIds = new Set<string>();
  const versions = new Set<number>();
  for (const release of d.releases) {
    if (!release || typeof release.id !== 'string' || !SAFE_ID_RE.test(release.id) || releaseIds.has(release.id) ||
      !Number.isSafeInteger(release.version) || release.version < 1 || versions.has(release.version) ||
      typeof release.at !== 'string' || typeof release.html !== 'string' ||
      (release.integrity !== undefined && !/^[0-9a-f]{8}$/.test(release.integrity)) || !release.json ||
      release.json.schemaVersion !== 3 || release.json.version !== release.version || typeof release.json.title !== 'string' ||
      !release.json.report || !Array.isArray(release.json.cards) || !Array.isArray(release.json.relations)) return false;
    releaseIds.add(release.id);
    versions.add(release.version);
  }
  return true;
}
import { validScene, type Drawing, type DrawingTemplate } from '../engines/drawings';
