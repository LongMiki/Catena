import {Practice} from './Practice';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Keyboard, Search } from 'lucide-react';
import { isCompositionKey, isTextEditingElement } from './engines/actions';
import { CatenaCanvas } from './components/canvas/CatenaCanvas';
import { ACTION_REGISTRY, runWorkspaceAction } from './components/workspace/workspaceActions';
import { CommandPalette } from './components/overlays/CommandPalette';
import { ShortcutModal } from './components/overlays/ShortcutModal';
import './components/overlays/overlays.css';
import './components/workspace/workspace.css';
import { useCatenaStore } from './store/useCatenaStore';
import { applyUpdate } from './pwa/register';
import { friendlyStorageMessage } from './engines/messages';
import { ProjectFilesModal } from './components/modals/ProjectFilesModal';
import { ArchiveCardsModal } from './components/modals/ArchiveCardsModal';
import { ReviewPanel } from './components/review/ReviewPanel';
import { UndoToast } from './components/workspace/UndoToast';
import { BootScreen } from './components/workspace/BootScreen';
import './components/publish/publish.css';

const ReportWorkspace = lazy(() => import('./components/report/ReportWorkspace').then((module) => ({ default: module.ReportWorkspace })));
const PublishPreview = lazy(() => import('./components/publish/PublishPreview').then((module) => ({ default: module.PublishPreview })));

import {liveQuery} from 'dexie';
import {listLocalProjects,type LocalProjectSummary} from './db/dexie';
import {Home} from './Home';
import {parseProjectRoute,projectPath as pathFor} from './engines/routes';
import {loadProjectRecord} from './db/dexie';

function projectPath(){
  const {project,mode}=useCatenaStore.getState();
  return pathFor(project.id,mode);
}
export function App(){
  const [screen,show]=useState<'loading'|'home'|'work'>('loading');
  const [error,notice]=useState('');
  useEffect(()=>{
    let alive=true,working=false,again=false,inWorkspace=false;
    const unsubscribe=useCatenaStore.subscribe((state,previous)=>{
      if(working||!inWorkspace)return;
      if(location.hash==='#/resume'&&state.project.id===previous.project.id)return;
      if(location.hash!=='#/resume'&&!location.hash.startsWith('#/p/'))return;
      if(state.project.id!==previous.project.id||state.mode!==previous.mode){
        history.replaceState(null,'',projectPath());
      }
    });
    const route=async()=>{
      if(working){again=true;return;}
      working=true;
      const hash=location.hash;
      const state=useCatenaStore.getState;
      try{
        await state().initializeProject();
        if(!alive)return;
        notice('');
        if(hash==='#/resume'){
          if(inWorkspace||document.querySelector('.home')){location.reload();return;}
          inWorkspace=true;
          if(state().project.id!=='demo-catena-01')history.replaceState(null,'',projectPath());
          show('work');return;
        }
        await state().waitForSave();
        if(hash!==location.hash){again=true;return;}
        if(!alive)return;
        const match=parseProjectRoute(hash);
        if(!match){
          if(hash&&hash!=='#/')notice('链接无效，请从本地项目中选择。');
          inWorkspace=false;
          runWorkspaceAction('files.close');
          runWorkspaceAction('ui.closeOverlay');
          history.replaceState(null,'','#/');
          show('home');return;
        }
        const {id,mode}=match;
        if(!inWorkspace||state().project.id!==id){
          show('loading');
          await state().switchProject(()=>loadProjectRecord(id));
          if(!alive)return;
          if(location.hash!==hash){again=true;return;}
        }
        inWorkspace=true;
        runWorkspaceAction(mode==='preview'?'publish.preview':'mode.'+mode);
        show('work');
      }catch(e){
        if(!alive)return;
        notice(e instanceof Error?e.message:'读取本地项目失败');
        if(state().storageStatus==='error'||state().publishing||state().switchingProject){
          history.replaceState(null,'',projectPath());show('work');
        }else{inWorkspace=false;history.replaceState(null,'','#/');show('home');}
      }finally{working=false;if(again&&alive){again=false;void route();}}
    };
    window.addEventListener('hashchange',route);void route();
    return ()=>{alive=false;unsubscribe();window.removeEventListener('hashchange',route);};
  },[]);
  if(screen==='loading')return <BootScreen label="正在读取本地项目…"/>;
  if(screen==='home')return <Home error={error}/>;
  return <>{error&&<div role="alert">{error}</div>}<Workspace/></>;
}
function Workspace() {
  const [projects,cache]=useState<LocalProjectSummary[]>([]);
  useEffect(()=>{
    const subscription=liveQuery(listLocalProjects).subscribe({next:cache,error:()=>cache([])});
    return ()=>subscription.unsubscribe();
  },[]);
  const { project, mode, storageStatus, storageError, storageConflict, projectLoading, initializeProject, projectFilesOpen, overlay, archiveRequest, reviewOpen, focusMode } = useCatenaStore();
  const [emergency, setEmergency] = useState('');
  const [commandNotice, setCommandNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const switchMode = runWorkspaceAction;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      ACTION_REGISTRY.dispatchKeyDown(event, useCatenaStore.getState());
    };
    const onPriorityKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isCompositionKey(event) || document.querySelector('dialog[open]')) return;
      const state = useCatenaStore.getState();
      const target = event.target instanceof Element ? event.target : null;
      const chord = ACTION_REGISTRY.get('ui.commandPalette')?.match?.(event, state);
      const escape = event.key === 'Escape' && !isTextEditingElement(target) && !isTextEditingElement(document.activeElement);
      const pan = Boolean(target?.closest('.react-flow__node, .react-flow__edge')) &&
        ACTION_REGISTRY.get('tool.spacePan')?.match?.(event, state) && !target?.closest('button, a[href]') &&
        !isTextEditingElement(target) && !isTextEditingElement(document.activeElement);
      if (!chord && !escape && !pan) return;
      if (ACTION_REGISTRY.execute(chord ? 'ui.commandPalette' : escape ? 'ui.escape' : 'tool.spacePan', state, { event })) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const stopPan = () => runWorkspaceAction('tool.endSpacePan');
    const onKeyUp = (event: KeyboardEvent) => { if (event.code === 'Space') stopPan(); };
    window.addEventListener('keydown', onPriorityKey, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stopPan);
    return () => {
      window.removeEventListener('keydown', onPriorityKey, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stopPan);
    };
  }, []);

  useEffect(() => {
    void initializeProject();
  }, [initializeProject]);

  useEffect(() => {
    const onUpdate = () => setUpdateReady(true);
    window.addEventListener('catena:update-ready', onUpdate);
    return () => window.removeEventListener('catena:update-ready', onUpdate);
  }, []);

  return (
    <div className="catena-app" data-focus={focusMode ? 'true' : undefined}>
      <header className="catena-header">
        <div className="catena-brand" data-testid="app-brand">
          <button type="button" aria-label="返回首页" title="返回首页" className="catena-mark" onClick={()=>switchMode("home.return")}>纂</button>
          <span>
            Catena<span style={{ color: 'var(--accent)' }}>.</span>
          </span>
          <small style={{ color: 'var(--muted)', fontWeight: 400 }}>· {project.title}</small>
        </div>

        <nav className="catena-nav" aria-label="主视图切换">
          <button
            data-testid="mode-canvas"
            className={mode === 'canvas' ? 'active' : ''}
            onClick={() => switchMode('mode.canvas')}
          >
            画布
          </button>
          <button
            data-testid="mode-report"
            className={mode === 'report' ? 'active' : ''}
            onClick={() => switchMode('mode.report')}
          >
            Aurea 成果
          </button>
          <button
            data-testid="mode-publish"
            className={mode === 'preview' ? 'active' : ''}
            onClick={() => switchMode('publish.preview')}
          >
            预览与发布
          </button>
        </nav>

        <div className="catena-header-files">
          <small className={storageStatus === 'error' ? 'catena-error-text' : 'canvas-muted'} aria-live="polite" title={storageError ?? undefined}>
            {projectLoading ? '读取项目中…' : storageConflict ? '保存冲突' :
              storageStatus === 'saved' ? '已保存' : storageStatus === 'saving' ? '保存中…' : '存储异常'}
          </small>
          <small className="catena-build" title="当前运行的构建">{__APP_BUILD__}</small>
          {storageStatus === 'error' && <button onClick={() => switchMode('system.emergencyExport', {
            onFileResult: setEmergency
          })}>应急导出私有数据</button>}
          <button data-testid="review-open" title="作者复核 · Shift R"
            onClick={() => switchMode('review.open')}>复核</button>
          <button data-testid="project-files-open" onClick={() => switchMode('files.open')}>项目文件</button>
          <button className="catena-help-button" aria-label="打开命令面板" title="命令面板 · Ctrl/⌘ K"
            onMouseDown={(event) => { if (isTextEditingElement(document.activeElement)) event.preventDefault(); }}
            onClick={() => switchMode('ui.commandPalette')}><Search size={16} /></button>
          <button className="catena-help-button" aria-label="打开快捷键表" title="快捷键表 · ?"
            onMouseDown={(event) => { if (isTextEditingElement(document.activeElement)) event.preventDefault(); }}
            onClick={() => switchMode('ui.shortcuts')}><Keyboard size={16} /></button>
        </div>
      </header>

      {storageStatus === 'error' && <div className="catena-storage-banner" role="alert" data-testid="storage-banner">
        <strong>本地保存失败</strong>
        <span>{friendlyStorageMessage(storageError)}{storageConflict ? ' 另一标签页已更新此项目。' : ''} 当前草稿仍在内存中。</span>
        <button onClick={() => switchMode('files.retrySave', { onFileResult: setEmergency })}>重试保存</button>
        <button onClick={() => switchMode('system.emergencyExport', { onFileResult: setEmergency })}>导出私有备份</button>
      </div>}
      {emergency && storageStatus === 'error' && <div className="catena-storage-notice" role="alert">{emergency}</div>}
      {updateReady && <div className="catena-update-banner" role="status">
        <span>有新版本可用</span>
        <button onClick={() => { setUpdateReady(false); applyUpdate(); }}>立即刷新</button>
        <button className="catena-update-dismiss" aria-label="稍后更新" onClick={() => setUpdateReady(false)}>×</button>
      </div>}
      {commandNotice && <div className="catena-storage-notice" role={commandNotice.error ? 'alert' : 'status'}>{commandNotice.text}</div>}
      <Practice key={project.id}/>
      <Suspense fallback={<BootScreen />}>
        {projectLoading ? <BootScreen label="正在读取本地项目…" />
          : mode === 'canvas' ? <CatenaCanvas key={project.id} /> : mode === 'report' ? <ReportWorkspace /> : <PublishPreview />}
      </Suspense>
      {projectFilesOpen && <ProjectFilesModal initial={projects} />}
      {archiveRequest && <ArchiveCardsModal />}
      {reviewOpen && <ReviewPanel />}
      {overlay === 'commands' && <CommandPalette onFileResult={(text, error) => setCommandNotice({ text, error })} />}
      {overlay === 'shortcuts' && <ShortcutModal />}

      <UndoToast />
    </div>
  );
}
