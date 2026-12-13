import {compareReleases} from '../../engines/compareReleases';
import { useEffect, useRef, useState } from 'react';
import { liveQuery } from 'dexie';
import { MAX_BACKUP_BYTES, unpackBackupZip } from '../../engines/backup';
import { listLocalProjects, type LocalProjectSummary } from '../../db/dexie';
import { useModalFocus } from '../overlays/useModalFocus';
import { useCatenaStore } from '../../store/useCatenaStore';
import { runWorkspaceAction as run, type WorkspaceCommand } from '../workspace/workspaceActions';
import { FileButton } from '../workspace/FileButton';

export function ProjectFilesModal({initial=[]}:{initial?:LocalProjectSummary[]}) {
  const { project, publishing, projectLoading, switchingProject, storageStatus, storageError, storageConflict } = useCatenaStore();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [summary,setSummary] = useState('');
  useEffect(()=>{
    let current = true;
    setSummary('');
    if (file) void (async()=>{
      try {
        if (file.size > MAX_BACKUP_BYTES) throw new Error('备份 ZIP 超过 256 MB');
        const data = unpackBackupZip(new Uint8Array(await file.arrayBuffer()));
        if (current) setSummary(data.project.title+' · '+data.project.cards.length+' 张卡 · '+Object.keys(data.assets ?? {}).length+' 个附件 · '+data.project.releases.length+' 个冻结版本');
      } catch (error) { if (current) setNotice({message:error instanceof Error ? error.message : '备份文件损坏',error:true}); }
    })();
    return ()=>{current=false;};
  },[file]);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [projects, setProjects] = useState<LocalProjectSummary[]>(initial);
  const [listError, setListError] = useState(false);
  const [discard, setDiscard] = useState(false);
  useModalFocus(dialog, closeButton);
  useEffect(() => {
    const subscription = liveQuery(listLocalProjects).subscribe({
      next: setProjects,
      error: () => setListError(true)
    });
    return () => subscription.unsubscribe();
  }, []);
  const disabled = busy || publishing || switchingProject || projectLoading;
  const [from,changeFrom]=useState('');
  const [to,changeTo]=useState('');
  const versions=[...project.releases].sort((a,b)=>b.version-a.version);
  const left=versions.find(v=>v.id===from)??versions[1];
  const right=versions.find(v=>v.id===to)??versions[0];
  const comparison=left&&right&&left!==right?compareReleases(left,right):null;
  const activeProject = projects.find((item) => item.id === project.id);
  const rows = [{ id: project.id, title: project.title, updatedAt: activeProject?.updatedAt },
    ...projects.filter((item) => item.id !== project.id)];

  function execute(id: string, details: WorkspaceCommand = {}, label?: string) {
    setNotice(null);
    setBusy(true);
    setBusyLabel(label ?? null);
    const accepted = run(id, { ...details, onFileResult: (message, error) => {
      setNotice({ message, error });
      setBusy(false);
      setBusyLabel(null);
      if (!error && id === 'files.restore') setFile(null);
    } });
    if (!accepted) { setBusy(false); setBusyLabel(null); }
  }

  return <dialog ref={dialog} data-testid="project-files" className="catena-project-dialog" aria-labelledby="catena-project-files-title"
    onCancel={(event) => { event.preventDefault(); if (!busy) run('files.close'); }}>
    <div className="catena-dialog-header">
      <h2 id="catena-project-files-title">项目文件</h2>
      <button ref={closeButton} data-testid="project-files-close" aria-label="关闭项目文件" disabled={busy} onClick={() => run('files.close')}>×</button>
    </div>
    <section aria-label="本地项目">
      <h3>本地项目</h3>
      {listError && <p className="catena-error-text">无法读取本地项目列表。</p>}
      <ul className="catena-project-list">
        {rows.map((item) => <li key={item.id} aria-current={item.id === project.id ? 'true' : undefined}>
          <div><strong>{item.title}</strong>{item.updatedAt && <small>{new Date(item.updatedAt).toLocaleString()}</small>}</div>
          {item.id === project.id ? <span className="canvas-muted">当前项目</span> :
            <button disabled={disabled} aria-label={`打开 ${item.title}`}
              data-testid={`project-open-${item.id}`} onClick={() => execute('files.openProject', { projectId: item.id })}>打开</button>}
        </li>)}
      </ul>
      <form className="catena-project-rename" onSubmit={(event) => {
        event.preventDefault();
        const title = new FormData(event.currentTarget).get('title');
        if (typeof title === 'string') execute('files.renameProject', { title });
      }}>
        <label>当前项目名称<input key={JSON.stringify([project.id, project.title])}
          name="title" defaultValue={project.title} disabled={disabled || storageConflict} required /></label>
        <button disabled={disabled || storageConflict} type="submit">重命名</button>
      </form>
      {storageStatus === 'error' && <div className="catena-project-recovery">
        <p className="catena-error-text">{storageError}</p>
        {storageConflict ? <>
          <button disabled={disabled} onClick={() => execute('files.copyConflict')}>另存为独立项目</button>
          <label><input type="checkbox" checked={discard} disabled={disabled}
            onChange={(event) => setDiscard(event.target.checked)} /> 我确认放弃当前未保存的修改</label>
          <button disabled={disabled || !discard} onClick={() => {
            setDiscard(false);
            execute('files.reloadConflict');
          }}>读取已保存版本</button>
        </> : <button disabled={disabled} onClick={() => execute('files.retrySave')}>重试保存</button>}
      </div>}
    </section>
    <section aria-label="私有备份">
      <h3>私有备份与恢复</h3>
      <p className="catena-private-warning">私有备份包含完整项目、私人卡片和附件。请勿公开分享。</p>
      {import.meta.env.MODE==='desktop'&&<button disabled={disabled} onClick={()=>execute('desktop.save')}>另存为 .catena 私有项目</button>}
      <button data-testid="backup-download" disabled={busy} onClick={() => execute('system.backup', {}, '正在打包私有备份…')}>下载完整私有备份 ZIP</button>
      <FileButton label="选择备份 ZIP" testId="backup-file" accept=".catena,.zip,application/zip" disabled={disabled}
        fileName={file?.name} onFile={setFile} />
      {summary && <p role="status">{summary}</p>}
      <button data-testid="backup-restore" disabled={!file || (!summary && !notice?.error) || disabled}
        onClick={() => { if (file) execute('files.restore', { file }, '正在校验并恢复备份…'); }}>校验并恢复备份</button>
      <p className="canvas-muted">恢复会打开一个独立项目，保留当前项目的本地记录。</p>
    </section>
    <section aria-label="发布历史">
      <h3>发布历史</h3>
      {versions.length>1&&<details className="version-compare">
        <summary>对比冻结版本</summary>
        <select aria-label="基准版本" value={left.id} onChange={e=>changeFrom(e.target.value)}>
          {versions.map(v=><option key={v.id} value={v.id}>V{v.version}</option>)}
        </select> → <select aria-label="对比版本" value={right.id} onChange={e=>changeTo(e.target.value)}>
          {versions.map(v=><option key={v.id} value={v.id}>V{v.version}</option>)}
        </select>
        {comparison?<><p>{comparison.changes.length} 张公开材料变化 · {comparison.report?'正文结构或文案有变化':'成果结构和文案相同'} · {comparison.relations?'关系有变化':'关系相同'}</p>
          {comparison.changes.map(c=><details key={c.id}><summary>{c.label}</summary>
            {c.old===c.next?<p>正文相同，请检查标题、资源或修订记录。</p>:<div className="version-pair">
              <p><b>V{left.version}</b>{c.old??'未公开'}</p><p><b>V{right.version}</b>{c.next??'未公开'}</p>
            </div>}
          </details>)}</>:<p>请选择两个不同版本。</p>}
      </details>}
      {!project.releases.length && <p className="canvas-muted">暂无冻结版本。</p>}
      {[...project.releases].sort((a, b) => b.version - a.version).map((release) => <div key={release.id} className="catena-release-row">
        <div><strong>V{release.version} · {release.json.title}</strong><br /><small>{release.at}</small></div>
        <button data-testid={`release-${release.version}-download-html`} disabled={busy} aria-label={`下载 V${release.version} HTML`}
          onClick={() => execute('files.release', { releaseId: release.id, format: 'html' })}>HTML</button>
        <button disabled={busy} aria-label={`下载 V${release.version} 精选 JSON`} onClick={() => execute('files.release', { releaseId: release.id, format: 'json' })}>精选 JSON</button>
      </div>)}
    </section>
    <section aria-label="新建项目">
      <h3>打开新项目</h3>
      <div className="catena-file-actions">
        <button data-testid="project-new" disabled={disabled} onClick={() => execute('files.create', { projectKind: 'blank' })}>新建空白项目</button>
        <button disabled={disabled} onClick={() => execute('files.create', { projectKind: 'demo' })}>恢复示例项目</button>
      </div>
    </section>
    {busy && <p role="status" aria-live="polite">{busyLabel ?? '正在处理项目文件…'}</p>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'catena-error-text' : undefined}>{notice.message}</p>}
  </dialog>;
}
