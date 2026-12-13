import { ActionRegistry, isModifier, type ActionContext, type ActionDefinition } from '../../engines/actions';
import { useCatenaStore, type CatenaStoreState } from '../../store/useCatenaStore';
import { getCurrentRevision, getLiveCard, type BlockKind, type CanvasSettings, type CardKind, type RelationType } from '../../types/schema';
import { createLocalProject, downloadProjectFile, downloadRelease, exportPrivateBackup, restorePrivateBackup } from '../../engines/projectFiles';
import { exportPublicationPdf } from '../../engines/exportPdf';
import { loadProjectRecord } from '../../db/dexie';

export const CARD_KIND_MIME = 'application/x-catena-card-kind';
export const CARD_REF_MIME = 'application/x-catena-card-ref';

export type WorkspaceCommand = ActionContext & {
  cardId?: string;
  beforeId?: string | null;
  html?: string;
  filename?: string;
  ids?:string[];
  blockIds?: string[];
  cardIds?: string[];
  cardKind?: CardKind;
  blockId?: string;
  sectionId?: string;
  groupId?: string;
  kind?: BlockKind;
  body?: string;
  title?: string;
  excerpt?: string;
  source?: string;
  value?: string;
  choice?: string | null;
  step?: -1 | 1;
  relationType?: RelationType;
  canvasSettings?: Partial<CanvasSettings>;
  reportField?: 'title' | 'subtitle' | 'author' | 'intro';
  blockField?: 'heading' | 'caption' | 'criterion' | 'reason';
  file?: File;
  onUpload?: (error: string | null) => void;
  onFileResult?: (message: string, error?: boolean) => void;
  format?: 'html' | 'json';
  releaseId?: string;
  projectKind?: 'blank' | 'demo';
  projectId?: string;
  homeAction?:()=>void;
};
export type WorkspaceDispatch = (id: string, details?: WorkspaceCommand) => boolean;

const paletteActions = new Set([
  'mode.canvas', 'mode.report', 'publish.preview', 'files.open', 'system.backup', 'review.open', 'view.lowPerf',
  'view.zen', 'view.readerPreview',
  'sidebar.outline', 'sidebar.library', 'sidebar.archive', 'card.archive', 'card.togglePrivate',
  'report.selectDocument', 'report.addSection', 'selection.delete', 'history.undo', 'history.redo', 'ui.shortcuts'
]);
const shortcuts: Record<string, string> = {
  'mode.canvas': '1', 'mode.report': '2', 'publish.preview': 'Ctrl/⌘ Shift P', 'review.open': 'Shift R',
  'card.togglePrivate': 'Shift P', 'selection.delete': 'Delete / Backspace',
  'history.undo': 'Ctrl/⌘ Z', 'history.redo': 'Ctrl/⌘ Shift Z / Ctrl Y',
  'ui.commandPalette': 'Ctrl/⌘ / 或 Ctrl/⌘ K', 'ui.shortcuts': '?', 'ui.escape': 'Esc'
};

export function workspaceActions(reveal?: (id: string) => void): ActionDefinition<CatenaStoreState>[] {
  const action = (
    id: string, label: string, run: (state: CatenaStoreState, details: WorkspaceCommand) => void,
    available: ActionDefinition<CatenaStoreState>['available'] = () => true,
    match?: ActionDefinition<CatenaStoreState>['match']
  ): ActionDefinition<CatenaStoreState> => ({
    id, label, group: id.startsWith('ui.') || id.startsWith('system.') || id.startsWith('files.') ? '帮助与系统'
      : id.startsWith('history.') || id.startsWith('mode.') || id === 'publish.preview' ? '历史与视图'
        : id.startsWith('card.') ? '捕获与组织' : '工作区',
    palette: paletteActions.has(id), shortcut: shortcuts[id] ?? '', available, match,
    run: (state, details) => run(state, details ?? {})
  });
  return [
    action('view.chrome','切换工作台明暗',()=>{
      const root=document.documentElement;
      root.dataset.chrome=root.dataset.chrome==='night'?'day':'night';
      try{localStorage.setItem('catena.chrome',root.dataset.chrome);}catch{/* optional */}
    }),
    action('home.open','打开项目',(_s,{projectId})=>{if(projectId)location.hash='/p/'+encodeURIComponent(projectId)+'/canvas';}),
    action('home.import','选择备份',(_s,p)=>p.homeAction?.()),
    action('home.return','返回首页',()=>{location.hash='/';}),
    action('ai.review','已核对本次 AI 修订',(s,p)=>{if(p.cardId)s.reviewSuggestion(p.cardId);}),
    action('ai.open','研究助手',(_s,p)=>p.homeAction?.()),
    action('ai.profileSave','保存模型配置',(_s,p)=>p.homeAction?.()),
    action('ai.profileDelete','删除模型配置',(_s,p)=>p.homeAction?.()),
    action('ai.configure','切换助手模式',(_s,p)=>p.homeAction?.()),
    action('ai.extract','离线摘录',(_s,p)=>p.homeAction?.()),
    action('ai.source','核对建议来源',(_s,p)=>p.homeAction?.()),
    action('ai.test','测试模型连接',(_s,p)=>p.homeAction?.()),
    action('ai.send','发送所选材料',(_s,p)=>p.homeAction?.()),
    action('ai.close','关闭研究助手',(_s,p)=>p.homeAction?.()),
    action('ai.accept','保存为私人洞察',(s,p)=>{if(p.body?.trim())s.deriveFromSelection(p.body.trim(),p.value==='local');}),
    action('home.tour','新手教程',(_s,p)=>p.homeAction?.()),
    action('home.filter','筛选项目',(_s,p)=>p.homeAction?.()),
    ...['favorite','archive','duplicate','delete','rename','export','tags','cover'].map((op,i)=>action('home.'+op,['收藏','归档','复制','删除','重命名','导出','编辑标签','切换封面色'][i],(_s,p)=>p.homeAction?.())),
    action('ui.commandPalette', '命令面板', (state) => state.setOverlay('commands'),
      (state) => !state.projectFilesOpen && !state.overlay,
      (event) => isModifier(event) && !event.altKey && !event.shiftKey && ['k', '/'].includes(event.key.toLowerCase())),
    action('ui.shortcuts', '快捷键表', (state) => state.setOverlay('shortcuts'),
      (state) => !state.projectFilesOpen && state.overlay !== 'shortcuts',
      (event) => !isModifier(event) && !event.altKey && event.key === '?'),
    action('ui.closeOverlay', '关闭浮层', (state) => state.setOverlay(null)),
    action('ui.escape', '逐层退出', (state) => state.clearSelection(), undefined, (event) => event.key === 'Escape'),
    action('mode.canvas', '切换画布', (state) => state.setMode('canvas'), (state) => state.mode !== 'canvas',
      (event) => event.key === '1' && !event.altKey && !isModifier(event)),
    action('mode.report', '切换 Aurea 成果', (state) => state.setMode('report'), (state) => state.mode !== 'report',
      (event) => event.key === '2' && !event.altKey && !isModifier(event)),
    action('publish.preview', '预览与发布', (state) => state.setMode('preview'), (state) => state.mode !== 'preview',
      (event) => isModifier(event) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'p'),
    action('view.lowPerf', '切换低性能模式', (state) => state.setLowPerf(!state.lowPerf)),
    action('view.zen', '切换专注模式', (state) => state.setFocusMode(!state.focusMode), undefined,
      (event) => isModifier(event) && !event.shiftKey && event.key === '.'),
    action('view.readerPreview', '切换读者预览', (state) => state.setReaderPreview(!state.readerPreview)),
    action('publish.filter','筛选审批项',(_s,p)=>p.homeAction?.()),
    action('publish.jump','定位发布区域',(_s,p)=>p.homeAction?.()),
    action('publish.approve', '批准公开卡片', (state, { cardId }) => {
      if (cardId) state.toggleApproval(cardId);
    }),
    action('publish.approveHistory', '批准公开历史修订', (state, { edgeId }) => {
      if (edgeId) state.toggleHistoryApproval(edgeId);
    }),
    action('publish.freeze', '冻结发布', (state) => { void state.freezeRelease(); }, (state) => !state.publishing),
    action('publish.cancelFreeze', '取消冻结', (state) => state.cancelFreeze(), (state) => state.publishing),
    action('review.open', '作者复核', (state) => state.setReviewOpen(true),
      (state) => !state.reviewOpen && !state.projectFilesOpen && !state.overlay,
      (event) => !isModifier(event) && !event.altKey && event.shiftKey && event.key.toLowerCase() === 'r'),
    action('review.close', '关闭复核', (state) => state.setReviewOpen(false)),
    action('review.markNotes', '标记作者说明已复核', (state, { blockIds }) => {
      if (blockIds?.length) state.markBlocksReviewed(blockIds);
    }),
    action('review.reanchor', '以当前修订重新锚定', (state, { edgeId }) => {
      if (edgeId) state.reanchorRelation(edgeId);
    }),
    action('files.open', '项目文件', (state) => state.setProjectFilesOpen(true)),
    action('files.close', '关闭项目文件', (state) => state.setProjectFilesOpen(false)),
    action('files.release', '下载发布', (state, { releaseId, format, onFileResult }) => {
      const release = state.project.releases.find((item) => item.id === releaseId);
      if (!release || !format) return;
      try {
        downloadRelease(release, format);
        onFileResult?.(`已开始下载 V${release.version} ${format.toUpperCase()}`);
      } catch (error) {
        onFileResult?.(error instanceof Error ? error.message : '发布文件无法下载', true);
      }
    }),
    action('files.releasePdf', '下载发布 PDF', (state, { releaseId, onFileResult }) => {
    const release = state.project.releases.find((item) => item.id === releaseId);
    if (!release) return;
    onFileResult?.('正在排版 PDF…');
    void exportPublicationPdf(release.html, `Aurea-V${release.version}.pdf`, (message) => onFileResult?.(message))
      .then(() => onFileResult?.('PDF 已开始下载'))
      .catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : 'PDF 导出失败', true));
  }),
  action('files.previewPdf', '导出预览 PDF', (_state, { html, filename, onFileResult }) => {
    if (!html) return;
    onFileResult?.('正在排版 PDF…');
    void exportPublicationPdf(html, filename ?? 'Aurea-预览.pdf', (message) => onFileResult?.(message))
      .then(() => onFileResult?.('PDF 已开始下载'))
      .catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : 'PDF 导出失败', true));
  }),
  action('desktop.save','另存为 Catena 文件',(state,{onFileResult})=>{
    void (async()=>{
      const bytes=await exportPrivateBackup(state.project);
      const {invoke}=await import('@tauri-apps/api/core');
      const saved=await invoke<boolean>('save_project',new Uint8Array(bytes));
      onFileResult?.(saved?'已保存独立项目文件，后续修改继续保存在本机。':'已取消保存');
    })().catch(e=>onFileResult?.(String(e),true));
  },()=>import.meta.env.MODE==='desktop'),
  action('system.backup', '下载完整私有备份 ZIP', (state, { onFileResult }) => {
      void exportPrivateBackup(state.project).then((bytes) => {
        downloadProjectFile(`${state.project.title}-私有备份.zip`, new Blob([new Uint8Array(bytes)], { type: 'application/zip' }));
        onFileResult?.('已开始下载完整私有备份');
      }).catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : '无法导出完整备份', true));
    }),
    action('system.emergencyExport', '应急导出私有数据', (state, { onFileResult }) => {
      void exportPrivateBackup(state.project).then((bytes) => {
        downloadProjectFile('Catena-应急私有备份.zip', new Blob([new Uint8Array(bytes)], { type: 'application/zip' }));
        onFileResult?.('已开始下载应急私有 ZIP');
      }).catch(() => {
        downloadProjectFile('Catena-应急私有草稿.json', new Blob([JSON.stringify(state.project, null, 2)], { type: 'application/json' }));
        onFileResult?.('已导出内存中的私有草稿 JSON。当前无法读取全部附件，JSON 不含附件二进制。', true);
      });
    }),
    action('files.restore', '导入私有备份', (state, { file, onFileResult }) => {
      if (!file) return;
      void state.switchProject(() => restorePrivateBackup(file)).then(() => {
        onFileResult?.('备份已恢复为独立的本地项目');
      }).catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : '无法恢复备份', true));
    }, (state) => !state.publishing),
    action('files.create', '打开新项目', (state, { projectKind, onFileResult }) => {
      if (!projectKind) return;
      void state.switchProject(() => createLocalProject(projectKind)).then(() => {
        onFileResult?.(projectKind === 'blank' ? '空白本地项目已创建' : '已打开新的示例项目');
      }).catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : '无法创建项目', true));
    }, (state) => !state.publishing),
    action('files.openProject', '打开本地项目', (state, { projectId, onFileResult }) => {
      if (!projectId) return;
      void state.switchProject(() => loadProjectRecord(projectId))
        .then(() => onFileResult?.('已打开本地项目'))
        .catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : '无法打开项目', true));
    }),
    action('files.renameProject', '重命名项目', (state, { title, onFileResult }) => {
      if (title === undefined) return;
      void state.renameProject(title).then(() => onFileResult?.('项目名称已保存'))
        .catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : '项目名称未保存', true));
    }),
    action('files.retrySave', '重试保存项目', (state, { onFileResult }) => {
      void state.retrySave().then(() => onFileResult?.('项目已保存'))
        .catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : '重试保存失败', true));
    }),
    action('files.copyConflict', '另存冲突草稿', (state, { onFileResult }) => {
      void state.switchProject(async () => {
        const project = useCatenaStore.getState().project;
        const bytes = await exportPrivateBackup(project);
        return restorePrivateBackup(new File([new Uint8Array(bytes)], '项目副本.zip'), project.title + '（本地副本）');
      }, 'copy').then(() => onFileResult?.('当前草稿已另存为独立项目'))
        .catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : '无法另存草稿', true));
    }),
    action('files.reloadConflict', '读取已保存版本', (state, { onFileResult }) => {
      void state.switchProject(() => loadProjectRecord(state.project.id), 'discard')
        .then(() => onFileResult?.('已读取其他标签页保存的版本'))
        .catch((error: unknown) => onFileResult?.(error instanceof Error ? error.message : '无法读取已保存版本', true));
    }),
    action('sidebar.outline', '显示大纲', (state) => state.setSidebarLibrary(false)),
    action('sidebar.library', '显示材料库', (state) => state.setSidebarLibrary(true)),
    action('sidebar.archive', '切换归档图层', (state) => state.toggleSidebarArchive(), (state) => state.mode === 'canvas'),
    action('sidebar.group', '折叠或展开分组', (state, { groupId }) => {
      if (groupId) state.toggleSidebarGroup(groupId);
    }),
    action('card.reveal', '定位卡片', (state, { cardId, cardIds }) => {
      const ids = (cardIds ?? (cardId ? [cardId] : [])).filter((id) => getLiveCard(state.project, id));
      if (!ids.length) return;
      state.layoutCards(ids, { hidden: false });
      if (state.mode === 'report') useCatenaStore.setState({returnBlockId:state.selection.blockId});
      state.setMode('canvas');
      state.setSelectionCards(ids);
      reveal?.(ids[0]);
    }),
    action('selection.toggleCard', '增减选中卡片', (state, { cardId }) => {
      if (cardId) state.toggleSelectionCard(cardId);
    }, (state) => state.mode === 'canvas'),
    action('card.archive', '归档卡片', (state, { cardIds }) => state.requestArchive(cardIds ?? state.selection.cardIds),
      (state) => state.mode === 'canvas' && state.selection.kind === 'cards'),
    action('card.archiveConfirm', '确认归档', (state) => state.finishArchive(true), (state) => Boolean(state.archiveRequest)),
    action('card.archiveCancel', '取消归档', (state) => state.finishArchive(false), (state) => Boolean(state.archiveRequest)),
    action('card.restore', '恢复', (state, { cardId }) => {
      if (cardId) { state.setCardsArchived([cardId], false); state.setSelectionCards([cardId]); reveal?.(cardId); }
    }),
    action('card.togglePrivate', '切换私人状态', (state, { cardIds }) => {
      const ids = cardIds ?? state.selection.cardIds;
      state.setCardsPrivate(ids, ids.some((id) => !getLiveCard(state.project, id)?.private));
    }, (state) => state.mode === 'canvas' && state.selection.kind === 'cards',
    (event) => event.key.toLowerCase() === 'p' && event.shiftKey && !isModifier(event) && !event.altKey),
    action('card.format','切换显示方式',(state,{cardId,cardIds,value})=>{
      const ids = cardIds ?? (cardId ? [cardId] : []);
      if (ids.length && value) state.setDisplayFormat(ids, value);
    }),
    action('card.update', '修改卡片属性', (state, { cardId, body, source, title }) => {
      if (!cardId) return;
      const revision = getCurrentRevision(getLiveCard(state.project, cardId));
      if (revision) state.updateCardBody(cardId, body ?? revision.body, source, title);
    }),
    action('asset.attach', '添加附件', (state, { cardId, file, onUpload }) => {
      if (cardId && file) void state.attachFile(cardId, file).then((error) => onUpload?.(error));
    }),
    action('figure.reveal','定位研究图来源',(state,{blockId})=>{
      const b=state.project.report.sections.flatMap(s=>s.blocks).find(b=>b.id===blockId);
      if(!b?.drawingRefs?.length)return;
      useCatenaStore.setState({returnBlockId:b.id});state.setMode('canvas');state.selectDrawings(b.drawingRefs,b.refs);
    }),
    action('report.openBlock', '定位表达块', (state, { blockId }) => {
      if (!blockId) return;
      useCatenaStore.setState({returnBlockId:null});
      state.setMode('report');
      state.setSelectionBlock(blockId);
    }),
    action('report.openSection', '定位章节', (state, { sectionId }) => {
      state.clearSelection();
      if (sectionId) document.getElementById('section-' + sectionId)?.scrollIntoView({ block: 'start' });
    }),
    action('canvas.settings', '调整画布外观', (state, details) => {
      if (details.canvasSettings) state.setCanvasSettings(details.canvasSettings);
    }),
    action('report.selectDocument', '文档属性', (state) => state.clearSelection(), (state) => state.mode === 'report'),
    action('report.addSection', '新建章节', (state) => {
      const id = state.addReportSection();
      state.clearSelection();
      requestAnimationFrame(() => {
        const title = document.getElementById('section-' + id)?.querySelector<HTMLInputElement>('h2 input');
        title?.focus();
        title?.select();
      });
    }, (state) => state.mode === 'report'),
    action('report.moveSection', '调整章节顺序', (state, details) => {
      if (details.sectionId) state.moveSection(details.sectionId, details.beforeId ?? null);
    }, (state) => state.mode === 'report'),
    action('report.print', '打印或导出 PDF', () => window.print(), (state) => state.mode === 'report'),
    action('projection.add', '加入章节', (state, { cardIds, sectionId, kind }) => {
      const id = state.projectToReport(cardIds ?? state.selection.cardIds, sectionId, kind);
      if (!id) return;
      state.setMode('report');
      state.setSelectionBlock(id);
    }),
    action('report.field', '编辑文档', (state, { reportField, value }) => {
      if (reportField && value !== undefined) state.updateReportField(reportField, value);
    }),
    action('report.sectionTitle', '编辑章节标题', (state, { sectionId, value }) => {
      if (sectionId && value !== undefined) state.updateSectionTitle(sectionId, value);
    }),
    action('report.blockField', '编辑表达块', (state, { blockId, blockField, value }) => {
      if (blockId && blockField && value !== undefined) state.updateBlockField(blockId, blockField, value);
    }),
    action('report.blockRefs', '更改引用对象', (state, { blockId, cardIds }) => {
      if (blockId && cardIds) state.updateBlockRefs(blockId, cardIds);
    }),
    action('report.blockChoice', '选择暂定方案', (state, { blockId, choice }) => {
      if (blockId && choice !== undefined) state.updateBlockChoice(blockId, choice);
    }),
    action('report.optionNote', '编辑方案评价', (state, { blockId, cardId, value }) => {
      if (blockId && cardId && value !== undefined) state.updateOptionNote(blockId, cardId, value);
    }),
    action('report.moveBlock', '移动表达块', (state, { blockId, step, sectionId }) => {
      if (!blockId) return;
      if (step) state.moveReportBlock(blockId, { step });
      else if (sectionId) state.moveReportBlock(blockId, { sectionId });
    }),
    action('selection.delete', '移除表达块', (state, { blockId }) => {
      const id = blockId ?? state.selection.blockId;
      if (id) state.removeReportBlock(id);
    }, (state) => state.mode === 'report' && state.selection.kind === 'block',
    (event) => event.key === 'Delete' || event.key === 'Backspace'),
    action('history.undo', '撤销', (state) => state.undo(), (state) => state.canUndo(),
      (event) => isModifier(event) && !event.shiftKey && event.key.toLowerCase() === 'z'),
    action('history.redo', '重做', (state) => state.redo(), (state) => state.canRedo(),
      (event) => isModifier(event) && ((event.shiftKey && event.key.toLowerCase() === 'z') || event.key.toLowerCase() === 'y'))
  ];
}

export const ACTION_REGISTRY = new ActionRegistry(workspaceActions());
export const runWorkspaceAction: WorkspaceDispatch = (id, details) =>
  ACTION_REGISTRY.execute(id, useCatenaStore.getState(), details);
