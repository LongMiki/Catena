import { create } from 'zustand';
import { resolvedDrawing, type Drawing, type DrawingTemplate } from '../engines/drawings';
import { freeze, produce } from 'immer';
import {
  BlockKind,
  AssetMeta,
  CardKind,
  Project,
  RelationType,
  ReportBlock,
  Release,
  WorkspaceMode,
  CanvasSettings,
  DEFAULT_CANVAS_SETTINGS,
  getCard,
  getAllBlocks,
  getCurrentRevision,
  getCardDisplayTitle,
  getLiveCard,
  nowIso,
  uid
} from '../types/schema';
import {
  EMPTY_SELECTION,
  SelectionState,
  reconcileSelection,
  selectBlock,
  selectCards,
  selectEdge,
  toggleCardSelection
} from '../engines/selection';
import { HistoryStack } from '../engines/history';
import { changeRelationTypeInPlace, createRelationInPlace, flipRelationInPlace } from '../engines/relations';
import {rules,standaloneUrl,type Format} from '../engines/content';
import { compileFrozenRelease, isPublishableImage } from '../engines/compiler';
import { canPublishCard, getPublicationScope, getPublishCandidates } from '../engines/references';
import { resolvePublicationImages } from '../engines/publicationAssets';
import {
  db, manageProject, type FileOp, loadLatestProjectFromDb, loadProjectRecord, ProjectWriteConflict, projectWriteToken,
  saveAssetBlob, saveAssetBlobs, saveFrozenRelease, saveProjectToDb, type StoredProjectRecord
} from '../db/dexie';
import demoSeed from '../../fixtures/demo-project.json';

const history = new HistoryStack(50);
let freezeCancelRequested = false;
class FreezeCancelled extends Error {}
const ACTIVE_PROJECT_KEY = 'catena.active-project';
const ATTACHMENT_LIMIT = 3 * 1024 * 1024;

function makeAttachment(file: File): AssetMeta {
  const mime = file.type || 'application/octet-stream';
  return {
    id: uid(), name: file.name || (isPublishableImage(mime) ? '剪贴板图片' : '剪贴板附件'), mime, size: file.size
  };
}

function rememberedProject() {
  try {
    return sessionStorage.getItem(ACTIVE_PROJECT_KEY) ?? localStorage.getItem(ACTIVE_PROJECT_KEY);
  } catch {
    return null;
  }
}

function rememberProject(id: string) {
  try {
    sessionStorage.setItem(ACTIVE_PROJECT_KEY, id);
    localStorage.setItem(ACTIVE_PROJECT_KEY, id);
  } catch {
    // IndexedDB's most recently saved project remains the startup fallback.
  }
}

export interface CatenaStoreState {
  selectDrawings:(ids:string[],cards?:string[])=>void;
  editDrawings:(label:string, changes:Drawing[], remove?:string[], template?:DrawingTemplate)=>void;
  project: Project;
  mode: WorkspaceMode;
  selection: SelectionState;
  approvedIds: string[];
  approvedHistoryEdgeIds: string[];
  publishing: boolean;
  publicationError: string | null;
  projectFilesOpen: boolean;
  overlay: 'commands' | 'shortcuts' | null;
  storageStatus: 'saved' | 'saving' | 'error';
  storageError: string | null;
  returnBlockId: string | null;
  storageConflict: boolean;
  projectLoading: boolean;
  switchingProject: boolean;
  archiveRequest: { projectId: string; cardIds: string[] } | null;
  toastMessage: string | null;
  sidebarLibrary: boolean;
  sidebarArchive: boolean;
  collapsedGroupIds: string[];
  reviewOpen: boolean;
  lowPerf: boolean;
  readerPreview: boolean;
  focusMode: boolean;
  undoToast: { label: string; count: number; at: number } | null;

  setMode: (mode: WorkspaceMode) => void;
  setSelectionCards: (ids: string[]) => void;
  toggleSelectionCard: (id: string) => void;
  setSelectionEdge: (id: string) => void;
  setSelectionBlock: (id: string) => void;
  clearSelection: () => void;
  setSidebarLibrary: (value: boolean) => void;
  toggleSidebarArchive: () => void;
  toggleSidebarGroup: (id: string) => void;

  addCard: (kind: CardKind, body?: string, pos?: { x: number; y: number }) => string;
  setDisplayFormat:(ids:string[],value:string)=>void;
  updateCardBody: (cardId: string, body: string, source?: string, title?: string) => void;
  setCardsArchived: (ids: string[], archived: boolean) => void;
  requestArchive: (ids: string[]) => void;
  finishArchive: (confirmed: boolean) => void;
  setCardsPrivate: (ids: string[], value: boolean) => void;
  attachFile: (cardId: string, file: File) => Promise<string | null>;
  captureClipboard: (input: { text: string; files: File[] }, position: { x: number; y: number }) => Promise<string[]>;
  updateReportField: (field: 'title' | 'subtitle' | 'author' | 'intro', value: string) => void;
  setCanvasSettings: (patch: Partial<CanvasSettings>) => void;
  updateSectionTitle: (id: string, value: string) => void;
  addReportSection: () => string;
  updateBlockField: (id: string, field: 'heading' | 'caption' | 'criterion' | 'reason', value: string) => void;
  updateBlockRefs: (id: string, refs: string[]) => void;
  updateBlockChoice: (id: string, choice: string | null) => void;
  updateOptionNote: (id: string, cardId: string, value: string) => void;
  moveReportBlock: (id: string, destination: { step: -1 | 1 } | { sectionId: string }) => void;
  removeReportBlock: (id: string) => void;
  excerptCard: (cardId: string, body: string, excerpt: string, title?: string) => string | null;
  layoutCards: (ids: string[], patch: { w?: number; locked?: boolean; group?: string | null; hidden?: boolean }) => void;
  orderCards: (ids: string[], order: 'front' | 'back' | 'up' | 'down') => void;
  reorderCards: (ids: string[], beforeId: string | null) => void;
  moveSection: (sectionId: string, beforeId: string | null) => void;
  renameGroup: (id: string, title: string) => void;
  moveCards: (positions: Record<string, { x: number; y: number }>, groupId?: string) => void;
  groupCards: (ids: string[], ungroup?: boolean) => void;
  reconnectRelation: (id: string, from: string, to: string) => void;
  updateRelation: (id: string, change: { type?: RelationType; note?: string; flip?: boolean }) => void;
  reviewSuggestion:(id:string)=>void;
  deriveFromSelection: (suggestion?:string,local?:boolean) => string | null;
  addRelatedCard: (id: string) => string | null;
  scaleSelection:(boxes:Record<string,{x:number;y:number;w:number;h:number}>)=>void;
  duplicateCards: (ids: string[], pos?: {x:number;y:number}, source?: Project, drawings?:string[]) => string[];
  removeRelation: (id: string) => void;
  connectCards: (from: string, to: string, type?: RelationType, note?: string) => string | null;
  projectToReport: (cardIds: string[], sectionId?: string, kind?: BlockKind) => string | null;
  toggleApproval: (cardId: string) => void;
  toggleHistoryApproval: (edgeId: string) => void;
  freezeRelease: () => Promise<Release | null>;
  cancelFreeze: () => void;
  setProjectFilesOpen: (open: boolean) => void;
  setOverlay: (overlay: CatenaStoreState['overlay']) => void;
  setReviewOpen: (open: boolean) => void;
  setLowPerf: (value: boolean) => void;
  setReaderPreview: (value: boolean) => void;
  setFocusMode: (value: boolean) => void;
  setUndoToast: (toast: { label: string; count: number; at: number } | null) => void;
  markBlocksReviewed: (ids: string[]) => void;
  reanchorRelation: (id: string) => void;

  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  fileOperation:(id:string,op:FileOp,title?:string,expected?:string)=>Promise<void>;
  waitForSave:()=>Promise<void>;
  initializeProject: () => Promise<void>;
  switchProject: (load: () => Promise<StoredProjectRecord | undefined>, recover?: 'copy' | 'discard') => Promise<void>;
  renameProject: (title: string) => Promise<void>;
  retrySave: () => Promise<void>;
}

export const useCatenaStore = create<CatenaStoreState>((set, get) => {
  let saveAttempt = 0;
  let writeToken: string | null = null;
  let dirty = false;
  let pendingSave: Promise<void> = Promise.resolve();
  let initialization: Promise<void> | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  const pendingAttachments = new Set<Promise<unknown>>();

  async function trackAttachment<T>(work: () => Promise<T>): Promise<T> {
    const operation = work();
    pendingAttachments.add(operation);
    try { return await operation; }
    finally { pendingAttachments.delete(operation); }
  }

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const operation = pendingSave.then(work);
    pendingSave = operation.then(() => {}, () => {});
    return operation;
  }

  const showSaveError = (error: unknown) => set({
    storageStatus: 'error',
    storageError: error instanceof Error ? error.message : 'IndexedDB 写入失败',
    storageConflict: error instanceof ProjectWriteConflict
  });

  const clearToast = () => {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
  };

  /** Transient status line; previously it stayed on screen until the next action. */
  const flash = (toastMessage: string | null) => {
    clearToast();
    set({ toastMessage });
    if (!toastMessage) return;
    toastTimer = setTimeout(() => {
      toastTimer = null;
      set((state) => (state.toastMessage === toastMessage ? { toastMessage: null } : {}));
    }, 4000);
  };

  const hydrate = (record: StoredProjectRecord) => {
    ++saveAttempt;
    writeToken = projectWriteToken(record);
    dirty = false;
    history.reset();
    clearToast();
    rememberProject(record.id);
    set({
      project: { ...record.data, releases: freeze(record.data.releases, true) },
      selection: { ...EMPTY_SELECTION },
      approvedIds: [], approvedHistoryEdgeIds: [],
      sidebarLibrary: false, sidebarArchive: false, collapsedGroupIds: [],
      storageStatus: 'saved', storageError: null, storageConflict: false, returnBlockId:null,
      archiveRequest: null,
      publicationError: null, toastMessage: null, mode: 'canvas', reviewOpen: false
    });
  };

  const persist = (project: Project) => {
    const attempt = ++saveAttempt;
    dirty = true;
    if (get().storageConflict) return Promise.resolve();
    set({ storageStatus: 'saving' });
    return enqueue(async () => {
      if (get().storageConflict) return;
      try {
        const firstSave = writeToken === null;
        const record = await saveProjectToDb(project, writeToken);
        writeToken = projectWriteToken(record);
        if (firstSave) rememberProject(project.id);
        if (attempt !== saveAttempt) return;
        dirty = false;
        set({ storageStatus: 'saved', storageError: null, storageConflict: false });
      } catch (error) {
        if (attempt === saveAttempt || error instanceof ProjectWriteConflict) showSaveError(error);
      }
    });
  };

  const commit = (label: string, recipe: (draft: Project) => void, nextSelection?: SelectionState, completingUpload = false) => {
    if (get().projectLoading || (get().switchingProject && !completingUpload)) return;
    // Opt-in measurement (scripts/bench-hardware.mjs sets __catenaProfile), so a
    // normal session pays nothing but a profiler can count real transactions.
    const profiling = typeof window !== 'undefined' && Boolean((window as Window & { __catenaProfile?: boolean }).__catenaProfile);
    if (profiling) performance.mark('catena-commit-start');
    const prev = get().project;
    const next = produce(prev, recipe);
    if (next === prev) return;
    history.push(prev, label);
    set((s) => ({
      project: next,
      selection: nextSelection ? reconcileSelection(next, nextSelection) : reconcileSelection(next, s.selection),
      approvedIds: [],
      approvedHistoryEdgeIds: []
    }));
    persist(next);
    if (/(归档|删除|移动|分组)/.test(label)) {
      const before = new Map(prev.cards.map((card) => [card.id, card]));
      let count = 0;
      for (const card of next.cards) {
        const old = before.get(card.id);
        if (!old || old.archived !== card.archived || old.x !== card.x || old.y !== card.y || old.group !== card.group) count += 1;
      }
      set({ undoToast: { label, count, at: Date.now() } });
    }
    if (profiling) {
      performance.mark('catena-commit-end');
      performance.measure('catena-commit', 'catena-commit-start', 'catena-commit-end');
    }
  };

  return {
    project: demoSeed as unknown as Project,
    mode: 'canvas',
    selection: { ...EMPTY_SELECTION },
    approvedIds: [],
    approvedHistoryEdgeIds: [],
    publishing: false,
    publicationError: null,
    projectFilesOpen: false,
    overlay: null,
    storageStatus: 'saved',
    storageError: null,
    returnBlockId: null,
    storageConflict: false,
    projectLoading: true,
    switchingProject: false,
    archiveRequest: null,
    toastMessage: null,
    sidebarLibrary: false,
    sidebarArchive: false,
    collapsedGroupIds: [],
    reviewOpen: false,
    lowPerf: (() => { try { return localStorage.getItem('catena.low-perf') === '1'; } catch { return false; } })(),
    readerPreview: false,
    focusMode: false,
    undoToast: null,

    setMode: (mode) =>
      set((s) => ({
        mode,
        selection: mode === s.mode ? s.selection : { ...EMPTY_SELECTION },
        sidebarLibrary: mode === s.mode ? s.sidebarLibrary : false
      })),

    selectDrawings: (ids,cards=[]) => set(s=>({selection:reconcileSelection(s.project,{...EMPTY_SELECTION,kind:'mixed',drawingIds:ids,cardIds:cards})})),
    editDrawings: (label,changes,remove=[],template) => commit(label,draft=>{
      const original=draft.drawings ?? [];
      draft.drawings=original.filter(d=>!remove.includes(d.id)).map(d=>{
        if (d.source && remove.includes(d.source)) return {...resolvedDrawing(d,original),source:undefined,instanceSet:undefined};
        const changed=changes.find(c=>c.id===d.id);
        if(changed)return changed;
        if(d.instanceSet){
          const sibling=changes.find(c=>c.instanceSet===d.instanceSet);
          const before=sibling && original.find(c=>c.id===sibling.id);
          if(sibling && before && (before.x!==sibling.x || before.y!==sibling.y))
            return {...d,x:d.x+sibling.x-before.x,y:d.y+sibling.y-before.y};
          const source=original.find(c=>c.id===d.source);
          if(source?.assembly){
            const origin=original.find(c=>c.assembly===source.assembly)!;
            const nextSource=changes.find(c=>c.id===source.id)??source;
            const nextOrigin=changes.find(c=>c.id===origin.id)??origin;
            const dx=nextSource.x-source.x-nextOrigin.x+origin.x,dy=nextSource.y-source.y-nextOrigin.y+origin.y;
            if(dx||dy)return {...d,x:d.x+dx,y:d.y+dy};
          }
        }
        return d;
      });
      draft.drawings.push(...changes.filter(d=>!original.some(old=>old.id===d.id)));
      if(template) (draft.drawingTemplates ??= []).push(template);
    },changes.length ? {...EMPTY_SELECTION,kind:'drawings',drawingIds:changes.map(d=>d.id)} : undefined),
    setSelectionCards: (ids) => set((s) => ({ selection: selectCards(s.project, ids) })),
    toggleSelectionCard: (id) =>
      set((s) => ({ selection: toggleCardSelection(s.project, s.selection, id) })),
    setSelectionEdge: (id) => set((s) => ({ selection: selectEdge(s.project, id) })),
    setSelectionBlock: (id) => set((s) => ({ selection: selectBlock(s.project, id) })),
    clearSelection: () => set({ selection: { ...EMPTY_SELECTION } }),
    setSidebarLibrary: (sidebarLibrary) => set({ sidebarLibrary }),
    toggleSidebarArchive: () => set((state) => ({ sidebarArchive: !state.sidebarArchive })),
    toggleSidebarGroup: (id) => set((state) => ({
      collapsedGroupIds: state.collapsedGroupIds.includes(id)
        ? state.collapsedGroupIds.filter((groupId) => groupId !== id)
        : [...state.collapsedGroupIds, id]
    })),

    addCard: (kind, body = '', pos = { x: 180, y: 180 }) => {
      const id = uid();
      const revId = uid();
      const at = nowIso();
      commit(
        '新建卡片',
        (draft) => {
          draft.cards.push({
            id,
            kind,
            title: kind === 'heading' ? '新空间标题' : '',
            x: pos.x,
            y: pos.y,
            w: kind === 'heading' ? 400 : 250,
            h: kind === 'heading' ? 76 : 160,
            group: null,
            private: false,
            archived: false,
            rev: [{ id: revId, body, source: '', asset: null, at, previousRevisionId: null }],
            current: revId,
            at
          });
        },
        { kind: 'cards', cardIds: [id], edgeId: null, blockId: null }
      );
      return id;
    },

    setDisplayFormat:(ids,value)=>commit('切换显示方式',draft=>{
      const targets = new Set(ids);
      for (const card of draft.cards) {
        if (!targets.has(card.id) || card.archived) continue;
        if(value==='auto')delete card.displayFormat;
        else if(Object.hasOwn(rules,value))card.displayFormat=value as Format;
      }
    }),
    updateCardBody: (cardId, body, source, title) => {
      const card = getLiveCard(get().project, cardId);
      const previous = getCurrentRevision(card);
      if (!card || !previous) return;
      const bodyChanged = previous.body !== body || (source !== undefined && previous.source !== source);
      if (!bodyChanged && (title === undefined || title === card.title)) return;
      commit('修订卡片正文', (draft) => {
        const c = getLiveCard(draft, cardId);
        if (!c) return;
        if (title !== undefined) c.title = title;
        if (!bodyChanged) return;
        const cur = getCurrentRevision(c);
        const newRevId = uid();
        c.rev.push({
          id: newRevId,
          body,
          source: source ?? cur?.source ?? '',
          asset: cur?.asset ?? null,
          at: nowIso(),
          previousRevisionId: cur?.id ?? null
        });
        c.current = newRevId;
      });
    },

    setCardsArchived: (ids, archived) => commit(archived ? '归档卡片' : '恢复卡片', (draft) => {
      for (const card of draft.cards) if (ids.includes(card.id)) card.archived = archived;
    }),

    requestArchive: (ids) => {
      const { project, switchingProject } = get();
      const cardIds = [...new Set(ids)].filter((id) => getLiveCard(project, id));
      if (!switchingProject && cardIds.length) set({ archiveRequest: { projectId: project.id, cardIds } });
    },

    finishArchive: (confirmed) => {
      const { archiveRequest, project, setCardsArchived } = get();
      set({ archiveRequest: null });
      if (confirmed && archiveRequest?.projectId === project.id) setCardsArchived(archiveRequest.cardIds, true);
    },

    setCardsPrivate: (ids, value) => commit('修改私人状态', (draft) => {
      for (const card of draft.cards) if (ids.includes(card.id) && !card.archived) card.private = value;
    }),

    attachFile: async (cardId, file) => {
      if (get().switchingProject || get().projectLoading) return '请等待项目打开。';
      if (file.size > ATTACHMENT_LIMIT) return '单文件不能超过 3 MB。';
      const projectId = get().project.id;
      if (!getLiveCard(get().project, cardId)) return '卡片已归档或缺失。';
      const at = nowIso();
      const asset = makeAttachment(file);
      return trackAttachment(async () => {
        try {
          await saveAssetBlob({ ...asset, projectId, blob: file, createdAt: at });
          const project = get().project;
          if (project.id !== projectId || !getCurrentRevision(getLiveCard(project, cardId))) {
            await db.assets.delete(asset.id);
            return '卡片不可用，未添加附件。';
          }
          commit('添加附件', (draft) => {
            const card = getLiveCard(draft, cardId)!;
            const previous = getCurrentRevision(card)!;
            const revisionId = uid();
            card.rev.push({ ...previous, id: revisionId, previousRevisionId: previous.id, at, asset });
            card.current = revisionId;
          }, undefined, true);
          return null;
        } catch {
          return '附件无法保存到 IndexedDB，请重试。';
        }
      });
    },

    captureClipboard: async ({ files, text }, position) => {
      if (get().switchingProject || get().projectLoading) throw new Error('请等待项目打开。');
      const oversized = files.find((file) => file.size > ATTACHMENT_LIMIT);
      if (oversized) throw new Error(`「${oversized.name || '剪贴板附件'}」超过 3 MB，无法粘贴。`);
      if (!files.length && !text.trim()) return [];
      const projectId = get().project.id;
      const at = nowIso();
      const records = files.map((file) => ({
        ...makeAttachment(file), projectId, blob: file, createdAt: at
      }));
      const url = standaloneUrl(text);
      const inputs: { kind: CardKind; title: string; body: string; source: string; asset: AssetMeta | null }[] =
        records.length ? records.map(({ id, name, mime, size }) => ({
          kind: isPublishableImage(mime) ? 'image' : 'file', title: name, body: '', source: '',
          asset: { id, name, mime, size }
        })) : [{ kind: url ? 'link' : 'fragment', title: '', body: text, source: url, asset: null }];
      return trackAttachment(async () => {
        if (records.length) {
          try { await saveAssetBlobs(records); }
          catch { throw new Error('剪贴板附件未能保存到 IndexedDB，请重试粘贴。'); }
        }
        const cards = inputs.map(({ kind, title, body, source, asset }, index) => {
          const current = uid();
          return {
            id: uid(), kind, title, x: position.x + (index % 2) * 274, y: position.y + Math.floor(index / 2) * 196,
            w: 250, h: 172, group: null, private: false, archived: false, current, at,
            rev: [{ id: current, body, source, asset, at, previousRevisionId: null }]
          };
        });
        const cardIds = cards.map((card) => card.id);
        commit('粘贴捕获', (draft) => { draft.cards.push(...cards); },
          { kind: 'cards', cardIds, edgeId: null, blockId: null }, true);
        return cardIds;
      });
    },

    updateReportField: (field, value) => commit('编辑成果文档', (draft) => {
      draft.report[field] = value;
    }),

    setCanvasSettings: (patch) => commit('调整画布外观', (draft) => {
      const next = { ...DEFAULT_CANVAS_SETTINGS, ...draft.canvas, ...patch };
      if (!/^#[0-9a-f]{6}$/i.test(next.custom)) next.custom = DEFAULT_CANVAS_SETTINGS.custom;
      if (![16, 24, 32].includes(next.density)) next.density = DEFAULT_CANVAS_SETTINGS.density;
      if (!['paper', 'warm', 'cool', 'blueprint', 'custom'].includes(next.background)) {
        next.background = DEFAULT_CANVAS_SETTINGS.background;
      }
      if (!['dots', 'grid', 'none'].includes(next.grid)) next.grid = DEFAULT_CANVAS_SETTINGS.grid;
      draft.canvas = next;
    }),

    updateSectionTitle: (id, value) => commit('编辑章节标题', (draft) => {
      const section = draft.report.sections.find((item) => item.id === id);
      if (section) section.title = value;
    }),

    addReportSection: () => {
      const id = uid();
      commit('新建章节', (draft) => {
        draft.report.sections.push({ id, title: '未命名章节', blocks: [] });
      });
      return id;
    },

    updateBlockField: (id, field, value) => commit('编辑表达块', (draft) => {
      const block: ReportBlock | undefined = draft.report.sections.flatMap((section) => section.blocks).find((item) => item.id === id);
      if (block && (block[field] ?? '') !== value) {
        block[field] = value;
        // Writing the note is itself a review of it.
        block.reviewedAt = nowIso();
      }
    }),

    updateBlockRefs: (id, refs) => commit('调整表达引用', (draft) => {
      const block = getAllBlocks(draft).find((item) => item.id === id);
      const unique = [...new Set(refs)];
      if (!block || !unique.length || (block.kind === 'compare' && unique.length !== 2) ||
        unique.some((ref) => {
          const card = getLiveCard(draft, ref);
          return card?.kind === 'heading' || (!card && !block.refs.includes(ref));
        }) || (unique.length === block.refs.length && unique.every((ref, index) => ref === block.refs[index]))) return;
      block.refs = unique;
      if (block.choice && !unique.includes(block.choice)) block.choice = null;
      if (block.optionNotes) {
        for (const key of Object.keys(block.optionNotes)) {
          if (!unique.includes(key)) delete block.optionNotes[key];
        }
      }
    }),

    updateBlockChoice: (id, choice) => commit('更新方案选择', (draft) => {
      const block = getAllBlocks(draft).find((item) => item.id === id);
      if (block?.kind === 'compare' && (choice === null || (block.refs.includes(choice) && getLiveCard(draft, choice))) &&
        (block.choice ?? null) !== choice) block.choice = choice;
    }),

    updateOptionNote: (id, cardId, value) => commit('编辑方案评价', (draft) => {
      const block = getAllBlocks(draft).find((item) => item.id === id);
      if (block?.kind !== 'compare' || !block.refs.includes(cardId) || (block.optionNotes?.[cardId] ?? '') === value) return;
      block.optionNotes = { ...block.optionNotes, [cardId]: value };
      block.reviewedAt = nowIso();
    }),

    moveReportBlock: (id, destination) => commit('移动表达块', (draft) => {
      const current = draft.report.sections.find((section) => section.blocks.some((block) => block.id === id));
      if (!current) return;
      const index = current.blocks.findIndex((block) => block.id === id);
      if ('step' in destination) {
        const next = index + destination.step;
        if (next < 0 || next >= current.blocks.length) return;
        [current.blocks[index], current.blocks[next]] = [current.blocks[next], current.blocks[index]];
      } else {
        const target = draft.report.sections.find((section) => section.id === destination.sectionId);
        if (!target || target === current) return;
        const [block] = current.blocks.splice(index, 1);
        target.blocks.push(block);
      }
    }),

    removeReportBlock: (id) => commit('移除表达块', (draft) => {
      const section = draft.report.sections.find((item) => item.blocks.some((block) => block.id === id));
      if (section) section.blocks = section.blocks.filter((block) => block.id !== id);
    }),

    excerptCard: (id, body, excerpt, title) => {
      const source = getLiveCard(get().project, id);
      const revision = getCurrentRevision(source);
      if (!source || !revision || source.kind === 'heading' || !excerpt.trim() || !body.includes(excerpt)) return null;
      const newId = uid();
      const excerptRevisionId = uid();
      const at = nowIso();
      commit('摘取原文选段', (draft) => {
        const card = getLiveCard(draft, id)!;
        if (title !== undefined) card.title = title;
        if (revision.body !== body) {
          card.current = uid();
          card.rev.push({ ...revision, id: card.current, body, at, previousRevisionId: revision.id });
        }
        draft.cards.push({
          id: newId, kind: 'source', title: '摘录 · ' + getCardDisplayTitle(card),
          x: card.x + card.w + 48, y: card.y + 25, w: 260, h: 165,
          group: null, private: card.private, archived: false, at,
          current: excerptRevisionId,
          rev: [{ id: excerptRevisionId, body: excerpt, source: revision.source, asset: null, at }]
        });
        createRelationInPlace(draft, newId, id, 'derived_from', '原文选段');
      }, { kind: 'cards', cardIds: [newId], edgeId: null, blockId: null });
      return newId;
    },

    layoutCards: (ids, patch) => commit('调整卡片布局', (draft) => {
      for (const card of draft.cards) {
        if (!ids.includes(card.id) || card.archived) continue;
        if (patch.hidden !== undefined) card.hidden = patch.hidden;
        if (patch.locked !== undefined) card.locked = patch.locked;
        if (card.locked) continue;
        if (patch.w !== undefined && Number.isFinite(patch.w)) card.w = Math.max(180, Math.min(1600, patch.w));
        if (patch.group === null || draft.groups.some(g => g.id === patch.group)) card.group = patch.group ?? null;
      }
    }),
    renameGroup: (id, title) => commit('重命名分组', draft => {
      const group = draft.groups.find(item => item.id === id);
      if (group && title.trim()) group.title = title.trim();
    }),
    orderCards: (ids, order) => commit('调整叠放顺序', draft => {
      const sorted = [...draft.cards,...(draft.drawings??[])].sort((a,b) => (a.layer ?? 0) - (b.layer ?? 0));
      const selected = new Set([...ids,...(get().selection.drawingIds??[])]);
      if (order === 'front' || order === 'back') {
        const sign = order === 'front' ? 1 : -1;
        sorted.sort((a,b) => sign * (Number(selected.has(a.id)) - Number(selected.has(b.id))));
      } else {
        if (order === 'up') sorted.reverse();
        for (let i = 1; i < sorted.length; i++) {
          if (selected.has(sorted[i].id) && !selected.has(sorted[i-1].id)) [sorted[i-1], sorted[i]] = [sorted[i], sorted[i-1]];
        }
        if (order === 'up') sorted.reverse();
      }
      sorted.forEach((card, index) => { card.layer = index + 3; });
    }),
    reorderCards: (ids, beforeId) => {
      if (!ids.length) return;
      commit('调整图层顺序', (draft) => {
        const key=(obj:{id:string})=>('rev' in obj?'':'drawing:')+obj.id;
        const sorted = [...draft.cards,...(draft.drawings??[])].sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
        const moving = sorted.filter((card) => ids.includes(key(card)));
        const rest = sorted.filter((card) => !ids.includes(key(card)));
        const index = beforeId ? rest.findIndex((card) => key(card) === beforeId) : -1;
        if(!moving.length||(beforeId&&index<0))return;
        // The sidebar lists top-most first, so "before target" is one step above
        // it in the ascending layer array.
        const at = index < 0 ? rest.length : index + 1;
        [...rest.slice(0, at), ...moving, ...rest.slice(at)].forEach((card, position) => {
          card.layer = position + 3;
        });
      });
    },
    moveSection: (sectionId, beforeId) => {
      commit('调整章节顺序', (draft) => {
        const sections = draft.report.sections;
        const from = sections.findIndex((section) => section.id === sectionId);
        if (from < 0) return;
        const [moved] = sections.splice(from, 1);
        const to = beforeId ? sections.findIndex((section) => section.id === beforeId) : sections.length;
        sections.splice(to < 0 ? sections.length : to, 0, moved);
      });
    },
    moveCards: (positions, groupId) => {
      if (!get().project.drawings?.some(d=>positions['drawing:'+d.id]) && !get().project.cards.some((card) => {
        const position = positions[card.id];
        return position && !card.locked && !card.archived && (card.x !== position.x || card.y !== position.y || (groupId && card.group !== groupId));
      })) return;
      commit('移动卡片', (draft) => {
        for(const d of draft.drawings??[]) {
          const position=positions['drawing:'+d.id];
          if(position){d.x=position.x;d.y=position.y;}
        }
        for (const card of draft.cards) {
          const position = positions[card.id];
          if (position && !card.locked && !card.archived) {
            card.x = position.x;
            card.y = position.y;
            if (groupId && draft.groups.some(group => group.id === groupId)) card.group = groupId;
          }
        }
      });
    },

    groupCards: (ids, ungroup = false) => {
      if (!ids.length&&!get().selection.drawingIds?.length) return;
      const groupId = ungroup ? null : uid();
      commit(ungroup ? '解除分组' : '创建分组', (draft) => {
        if (groupId) draft.groups.push({ id: groupId, title: '未命名分组' });
        for (const card of draft.cards) {
          if (ids.includes(card.id) && !card.archived) card.group = groupId;
        }
        for(const d of draft.drawings??[]) if(get().selection.drawingIds?.includes(d.id))d.group=groupId;
        draft.groups = draft.groups.filter((group) => draft.cards.some((card) => card.group === group.id)||draft.drawings?.some(d=>d.group===group.id));
      });
    },

    reconnectRelation: (id, from, to) => {
      const project = get().project, old = project.relations.find(r=>r.id===id);
      if (!old || (from===old.from && to===old.to)) return;
      const candidate = {...project, relations:project.relations.filter(r=>r.id!==id)};
      const result = createRelationInPlace(candidate,from,to,old.type,old.note);
      if (!result.ok || result.duplicate) { flash(result.error || '已存在相同关系'); return; }
      const replacement = candidate.relations[candidate.relations.length-1];
      commit('调整关系端点', draft => {
        const edge = draft.relations.find(r=>r.id===id)!;
        Object.assign(edge,{from,to,based:old.to===to ? old.based : replacement.based});
      });
    },
    updateRelation: (id, change) => {
      const project = get().project;
      const edge = project.relations.find((relation) => relation.id === id);
      if (!edge || (!change.flip && (!change.type || change.type === edge.type)
        && (change.note === undefined || change.note === edge.note))) return;
      const candidate = produce(project, (draft) => {
        if (change.flip) flipRelationInPlace(draft, id);
        if (change.type) changeRelationTypeInPlace(draft, id, change.type);
        if (change.note !== undefined) draft.relations.find((relation) => relation.id === id)!.note = change.note;
      });
      if (candidate === project) {
        flash('关系变更无效：请检查重复边或循环来源');
        return;
      }
      history.push(project, '修改语义关系');
      clearToast();
      set({ project: candidate, approvedIds: [], approvedHistoryEdgeIds: [], toastMessage: null });
      persist(candidate);
    },

    reviewSuggestion:id=>commit('核对 AI 洞察',draft=>{
      const card=draft.cards.find(c=>c.id===id&&!c.archived&&c.aiDraft);
      if(card)card.aiReviewedRevision=card.current;
    }),
    deriveFromSelection: (suggestion='',local=false) => {
      const { project, selection } = get();
      const validIds = selection.cardIds.filter((id) => {
        const c = getLiveCard(project, id);
        return Boolean(c && c.kind !== 'heading');
      });
      if (!validIds.length) return null;
      const anchor = getLiveCard(project, validIds[0])!;
      const newId = uid();
      const revId = uid();
      const at = nowIso();
      commit(
        '派生洞察',
        (draft) => {
          draft.cards.push({
            id: newId,
            kind: 'insight',
            title: suggestion?(local?'原文摘录':'AI 洞察'):'',
            ...(suggestion&&!local?{aiDraft:true}:{}),
            x: anchor.x + anchor.w + 48,
            y: anchor.y + 24,
            w: 280,
            h: 170,
            group: null,
            private: Boolean(suggestion)||validIds.some((id) => Boolean(getCard(draft, id)?.private)),
            archived: false,
            rev: [{ id: revId, body: suggestion, source: '', asset: null, at, previousRevisionId: null }],
            current: revId,
            at
          });
          for (const to of validIds) {
            const target = getLiveCard(draft, to);
            draft.relations.push({
              id: uid(),
              from: newId,
              to,
              type: 'derived_from',
              note: '',
              based: target?.current ?? null
            });
          }
        },
        { kind: 'cards', cardIds: [newId], edgeId: null, blockId: null }
      );
      return newId;
    },

    addRelatedCard: (id) => {
      const source = getLiveCard(get().project, id);
      if (!source) return null;
      const cardId = uid();
      const revisionId = uid();
      const at = nowIso();
      commit('新建关联便签', (draft) => {
        draft.cards.push({
          id: cardId, kind: 'fragment', title: '', x: source.x + source.w + 42, y: source.y + 24,
          w: 250, h: 160, group: null, private: source.private, archived: false, current: revisionId, at,
          rev: [{ id: revisionId, body: '', source: '', asset: null, at }]
        });
        createRelationInPlace(draft, cardId, source.id);
      }, { kind: 'cards', cardIds: [cardId], edgeId: null, blockId: null });
      return cardId;
    },

    scaleSelection: boxes=>{
      const {project,selection}=get();
      if(Object.values(boxes).some(b=>!Object.values(b).every(Number.isFinite)||b.w<=0||b.h<=0))return;
      if(project.cards.some(c=>boxes[c.id]&&c.locked)||project.drawings?.some(d=>boxes['drawing:'+d.id]&&d.source))return;
      commit('等比缩放选区',draft=>{
        for(const c of draft.cards)if(boxes[c.id]&&selection.cardIds.includes(c.id))Object.assign(c,boxes[c.id]);
        for(const d of draft.drawings??[]){
          const box=boxes['drawing:'+d.id];
          if(!box||!selection.drawingIds?.includes(d.id))continue;
          const factor=box.w/d.w;
          if(d.kind==='text')d.fontSize*=factor;
          Object.assign(d,box);
        }
      },selection);
    },
    duplicateCards: (ids, pos, source, drawingIds=[]) => {
      const project = source ?? get().project;
      if (project.id !== get().project.id) return [];
      const originals = project.cards.filter(c => ids.includes(c.id) && !c.archived);
      const shapes=(project.drawings??[]).filter(d=>drawingIds.includes(d.id));
      const objects=[...originals,...shapes];
      if(!objects.length)return [];
      const dx = pos ? pos.x - Math.min(...objects.map(c=>c.x)) : 24;
      const dy = pos ? pos.y - Math.min(...objects.map(c=>c.y)) : 24;
      const groups=project.groups.filter(g=>objects.filter(o=>o.group===g.id).length>1);
      const groupMap=new Map(groups.map(g=>[g.id,uid()]));
      const cardMap = new Map<string,string>(), revisions = new Map<string,string>();
      const copies = [...new Set(ids)].flatMap((id) => {
        const card = getLiveCard(project, id);
        const revision = getCurrentRevision(card);
        if (!card || !revision) return [];
        const copyId = uid();
        cardMap.set(card.id,copyId);
        card.rev.forEach(r=>revisions.set(r.id,uid()));
        return [{ ...card, group: groupMap.get(card.group??'')??null, id: copyId, x: card.x + dx, y: card.y + dy, current: revisions.get(card.current)!,
          rev: card.rev.map(r => ({...r,id:revisions.get(r.id)!,previousRevisionId:r.previousRevisionId ? revisions.get(r.previousRevisionId) ?? null : null})) }];
      });
      const cardIds = copies.map((card) => card.id);
      const shapeMap=new Map(shapes.map(d=>[d.id,uid()]));
      const sets=new Map<string,string>();
      const remap=(id?:string)=>{
        if(!id)return undefined;
        if(!sets.has(id))sets.set(id,uid());
        return sets.get(id);
      };
      const clones=shapes.map(d=>({...d,id:shapeMap.get(d.id)!,x:d.x+dx,y:d.y+dy,
        group:groupMap.get(d.group??'')??null,assembly:remap(d.assembly),instanceSet:remap(d.instanceSet),
        source:d.source?(shapeMap.get(d.source)??d.source):undefined,
        points:d.points.map(p=>{
          if(!p.binding)return {...p};
          const id=p.binding.id,shape=shapeMap.get(id.slice(8));
          const target=id.startsWith('drawing:')&&shape?'drawing:'+shape:cardMap.get(id)??id;
          return {...p,binding:{...p.binding,id:target}};
        })}));
      if (cardIds.length||clones.length) commit('创建独立副本', (draft) => {
        draft.groups.push(...groups.map(g=>({...g,id:groupMap.get(g.id)!})));
        if(clones.length)(draft.drawings??=[]).push(...clones);
        draft.cards.push(...copies);
        for (const r of project.relations) if (cardMap.has(r.from) && cardMap.has(r.to)) {
          draft.relations.push({...r,id:uid(),from:cardMap.get(r.from)!,to:cardMap.get(r.to)!,based:r.based ? revisions.get(r.based)! : null});
        }
      },
        {...EMPTY_SELECTION,kind:'mixed',cardIds,drawingIds:clones.map(d=>d.id)});
      return cardIds;
    },

    removeRelation: (id) => commit('移除语义关系', (draft) => {
      const index = draft.relations.findIndex((relation) => relation.id === id);
      if (index !== -1) draft.relations.splice(index, 1);
    }),

    connectCards: (from, to, type = 'related_to', note = '') => {
      let createdId: string | null = null;
      let duplicate = false;
      let errMsg: string | null = null;
      const prev = get().project;
      const draft = produce(prev, (d) => {
        const res = createRelationInPlace(d, from, to, type, note);
        if (res.ok && res.edgeId) {
          createdId = res.edgeId;
          duplicate = Boolean(res.duplicate);
        } else {
          errMsg = res.error ?? '无法建立关系';
        }
      });
      if (!createdId) {
        flash(errMsg ?? '无法建立关系');
        return null;
      }
      if (duplicate) {
        set({ selection: selectEdge(prev, createdId) });
        flash('该关系已存在，已选中现有关系');
        return createdId;
      }
      history.push(prev, '建立语义关系');
      set({ project: draft, selection: selectEdge(draft, createdId), approvedIds: [], approvedHistoryEdgeIds: [] });
      flash('关系已建立');
      persist(draft);
      return createdId;
    },

    projectToReport: (cardIds, sectionId, kind = 'reading') => {
      const { project } = get();
      const clean = [...new Set(cardIds)].filter((id) => {
        const c = getLiveCard(project, id);
        return Boolean(c && c.kind !== 'heading');
      });
      if (!clean.length) return null;
      if (kind === 'compare' && clean.length !== 2) return null;
      const target = sectionId ?? project.report.sections[0]?.id;
      if (!project.report.sections.some((section) => section.id === target)) return null;
      const bid = uid();
      commit('加入 Aurea 表达', (draft) => {
        const sec =
          draft.report.sections.find((s) => s.id === target);
        if (sec) {
          const drawings=get().selection.kind==='mixed'&&kind==='image'?get().selection.drawingIds:undefined;
          sec.blocks.push({ id: bid, kind, refs: clean, caption: '',...(drawings?.length?{drawingRefs:[...drawings]}:{}) });
        }
      });
      return bid;
    },

    setProjectFilesOpen: (projectFilesOpen) => set(projectFilesOpen ? { projectFilesOpen, overlay: null } : { projectFilesOpen }),
    setOverlay: (overlay) => set({ overlay }),
    setReviewOpen: (reviewOpen) => set(reviewOpen ? { reviewOpen, overlay: null } : { reviewOpen }),
    setLowPerf: (value) => {
      try { localStorage.setItem('catena.low-perf', value ? '1' : '0'); } catch { /* private mode */ }
      set({ lowPerf: value });
    },
    setReaderPreview: (readerPreview) => set({ readerPreview }),
    setFocusMode: (focusMode) => set({ focusMode }),
    setUndoToast: (undoToast) => set({ undoToast }),

    markBlocksReviewed: (ids) => {
      const targets = new Set(ids);
      if (!targets.size) return;
      commit('复核作者说明', (draft) => {
        for (const block of getAllBlocks(draft)) {
          if (targets.has(block.id)) block.reviewedAt = nowIso();
        }
      });
    },

    reanchorRelation: (id) => {
      const edge = get().project.relations.find((relation) => relation.id === id);
      if (!edge || edge.type !== 'derived_from') return;
      commit('重新锚定来源修订', (draft) => {
        const target = draft.relations.find((relation) => relation.id === id);
        const revision = getCurrentRevision(getLiveCard(draft, target?.to ?? ''));
        if (target && revision && target.based !== revision.id) target.based = revision.id;
      });
    },

    toggleApproval: (cardId) =>
      set((s) => {
        const scope = getPublishCandidates(s.project);
        const drawing=s.project.drawings?.some(d=>'drawing:'+d.id===cardId && getAllBlocks(s.project).some(b=>b.drawingRefs?.includes(d.id)));
        if (s.publishing || (!drawing && (!canPublishCard(s.project, cardId) ||
          (!scope.direct.includes(cardId) && !scope.sources.includes(cardId))))) return s;
        const exists = s.approvedIds.includes(cardId);
        return {
          approvedIds: exists
            ? s.approvedIds.filter((id) => id !== cardId)
            : [...s.approvedIds, cardId],
          approvedHistoryEdgeIds: exists ? s.approvedHistoryEdgeIds.filter((id) =>
            !scope.drifted.some((edge) => edge.id === id && (edge.from === cardId || edge.to === cardId)))
            : s.approvedHistoryEdgeIds,
          publicationError: null
        };
      }),

    toggleHistoryApproval: (edgeId) => set((state) => {
      const ids = new Set(state.approvedIds);
      if (state.publishing || !getPublicationScope(state.project, ids, new Set([edgeId])).historical.has(edgeId)) return state;
      return {
        approvedHistoryEdgeIds: state.approvedHistoryEdgeIds.includes(edgeId)
          ? state.approvedHistoryEdgeIds.filter((id) => id !== edgeId)
          : [...state.approvedHistoryEdgeIds, edgeId],
        publicationError: null
      };
    }),

    freezeRelease: async () => {
      const { project, approvedIds, approvedHistoryEdgeIds, publishing, switchingProject } = get();
      if (publishing || switchingProject) return null;
      if (get().storageConflict) {
        set({ publicationError: '请先处理此项目的保存冲突。' });
        return null;
      }
      set({ publishing: true, publicationError: null });
      freezeCancelRequested = false;
      try {
        const ids = new Set(approvedIds);
        const historical = new Set(approvedHistoryEdgeIds);
        const { candidates, allowed } = getPublicationScope(project, ids, historical);
        if (!candidates.direct.length || candidates.direct.some((id) => !allowed.has(id))) throw new Error('请先批准全部有效正文。');
        const resolvedImageMap = await resolvePublicationImages(project, ids, historical);
        if (freezeCancelRequested) return null;
        await pendingSave;
        if (freezeCancelRequested) return null;
        if (get().project !== project) throw new Error('草稿已更新，请重新核对公开范围。');
        if (dirty) throw new Error(get().storageError ?? '请先保存草稿。');
        const attempt = ++saveAttempt;
        set({ storageStatus: 'saving' });
        try {
          const releases = await enqueue(async () => {
            if (freezeCancelRequested) throw new FreezeCancelled();
            const firstSave = writeToken === null;
            const record = await saveFrozenRelease(project, writeToken, (snapshot) =>
              compileFrozenRelease(snapshot, { approvedIds: ids, approvedHistoryEdgeIds: historical, resolvedImageMap }));
            writeToken = projectWriteToken(record);
            if (firstSave) rememberProject(project.id);
            const releases = freeze(record.data.releases, true);
            set((state) => ({
              project: { ...state.project, releases }, approvedIds: [], approvedHistoryEdgeIds: [],
              ...(attempt === saveAttempt ? { storageStatus: 'saved', storageError: null } as const : {})
            }));
            return releases;
          });
          return releases.at(-1)!;
        } catch (error) {
          if (attempt === saveAttempt || error instanceof ProjectWriteConflict) showSaveError(error);
          throw error;
        }
      } catch (err) {
        if (err instanceof FreezeCancelled) return null;
        set({ publicationError: err instanceof Error ? err.message : '发布失败' });
        return null;
      } finally {
        set({ publishing: false });
      }
    },

    cancelFreeze: () => { freezeCancelRequested = true; },

    undo: () => {
      if (get().switchingProject || get().projectLoading) return;
      const result = history.undo(get().project);
      if (!result) return;
      set((s) => ({
        project: result.project,
        selection: reconcileSelection(result.project, s.selection),
        approvedIds: [],
        approvedHistoryEdgeIds: []
      }));
      flash(result.label ? `已撤销：${result.label}` : '已撤销');
      persist(result.project);
    },

    redo: () => {
      if (get().switchingProject || get().projectLoading) return;
      const result = history.redo(get().project);
      if (!result) return;
      set((s) => ({
        project: result.project,
        selection: reconcileSelection(result.project, s.selection),
        approvedIds: [],
        approvedHistoryEdgeIds: []
      }));
      flash(result.label ? `已重做：${result.label}` : '已重做');
      persist(result.project);
    },

    canUndo: () => history.canUndo(),
    canRedo: () => history.canRedo(),

    fileOperation:async(id,op,title,expected)=>{
      if(get().projectLoading||get().switchingProject||get().publishing)throw Error('请等待当前操作完成。');
      set({switchingProject:true});
      try{
        await Promise.all(pendingAttachments);
        await pendingSave;
        if(dirty)throw Error('当前项目尚未保存。');
        await manageProject(id,op,title,expected);
      }finally{set({switchingProject:false});}
    },
    waitForSave:async()=>{
      if(get().publishing||get().switchingProject)throw Error('请等待当前操作完成。');
      await Promise.all(pendingAttachments);
      await pendingSave;
      if(dirty)throw Error(get().storageError||'请先保存项目');
    },
    initializeProject: () => initialization ??= (async () => {
      try {
        if(location.hash!=='#/resume')return;
        const id = rememberedProject();
        const record = (id ? await loadProjectRecord(id) : undefined) ?? await loadLatestProjectFromDb();
        if (record) hydrate(record);
      } catch {
        set({ storageStatus: 'error', storageError: '无法读取 IndexedDB 本地项目' });
      } finally {
        set({ projectLoading: false });
      }
    })(),

    switchProject: async (load, recover) => {
      if (get().switchingProject || get().publishing || get().projectLoading) throw new Error('请等待当前操作完成。');
      set({ switchingProject: true });
      try {
        await Promise.all(pendingAttachments);
        await pendingSave;
        if (dirty && !recover) {
          throw new Error(get().storageError ?? '当前项目仍有未保存的修改。');
        }
        if (recover && !get().storageConflict) throw new Error('当前项目没有需要处理的保存冲突。');
        const record = await load();
        if (!record) throw new Error('该本地项目不存在。');
        await manageProject(record.id,'touch');
        hydrate(record);
        flash(`已打开项目：${record.data.title}`);
      } finally {
        set({ switchingProject: false });
      }
    },

    renameProject: async (title) => {
      if (get().switchingProject || get().projectLoading || get().publishing) throw new Error('请等待当前操作完成。');
      const nextTitle = title.trim();
      if (!nextTitle) throw new Error('请输入项目名称。');
      commit('重命名项目', (draft) => { draft.title = nextTitle; });
      await pendingSave;
      if (dirty) throw new Error(get().storageError ?? '项目名称未保存。');
    },

    retrySave: async () => {
      if (get().storageConflict || get().switchingProject || get().projectLoading) throw new Error('当前项目无法重试保存。');
      if (!dirty) throw new Error('当前没有待写入的草稿，请重新打开本地项目。');
      await persist(get().project);
      if (dirty) throw new Error(get().storageError ?? '重试保存失败。');
    }
  };
});
