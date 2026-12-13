import {thumbnail,tagsFrom} from '../engines/thumbnail';
import Dexie, { Table } from 'dexie';
import { Project, Release, uid, validateProject } from '../types/schema';

export interface StoredProjectRecord {
  id: string;
  updatedAt: string;
  writeToken?: string;
  /**
   * `data.releases` is always empty on disk. Frozen releases live in their own
   * table so routine autosaves no longer rewrite every historical HTML/JSON blob.
   */
  data: Project;
}

export interface StoredReleaseRecord extends Release {
  projectId: string;
}

export interface StoredAssetRecord {
  id: string;
  projectId: string;
  name: string;
  mime: string;
  size: number;
  blob: Blob;
  createdAt: string;
}

export interface ProjectSummary {
  id:string; title:string; updatedAt:string; createdAt:string; lastOpenedAt:string;
  preview?:ReturnType<typeof thumbnail>; favorite:boolean; archived:boolean; tags:string[]; cover:number; cards:number; drawings:number;
}
export function summary(row:StoredProjectRecord,old?:ProjectSummary):ProjectSummary {
  const {id,data,updatedAt}=row;
  return {createdAt:updatedAt,lastOpenedAt:'',favorite:false,archived:false,tags:[],cover:id.charCodeAt(0)%3,
    ...old,id,preview:thumbnail(data),title:typeof data?.title==='string'?data.title:'无法读取的项目',updatedAt,
    cards:Array.isArray(data?.cards)?data.cards.filter(c=>c&&!c.archived).length:0,
    drawings:Array.isArray(data?.drawings)?data.drawings.length:0};
}
class CatenaDatabase extends Dexie {
  summaries!: Table<ProjectSummary,string>;
  projects!: Table<StoredProjectRecord, string>;
  assets!: Table<StoredAssetRecord, string>;
  /**
   * A Release is unique per project, not globally: duplicating a project (for
   * example "save the conflicting draft as an independent project") copies the
   * frozen releases with their original ids, so the key must include projectId
   * or the copy would evict the source project's row.
   */
  releases!: Table<StoredReleaseRecord, [string, string]>;

  constructor() {
    super('CatenaLocalDB');
    this.version(1).stores({
      projects: 'id, updatedAt',
      assets: 'id, projectId, createdAt'
    });
    this.version(2)
      .stores({ releases: '[projectId+id], projectId, version, [projectId+version]' })
      .upgrade(async (transaction) => {
        const projects = transaction.table('projects');
        const releases = transaction.table('releases');
        const rows = (await projects.toArray()) as StoredProjectRecord[];
        for (const row of rows) {
          const embedded = Array.isArray(row.data?.releases) ? row.data.releases : [];
          if (embedded.length) {
            await releases.bulkPut(embedded.map((release) => ({ ...release, projectId: row.id })));
          }
          await projects.put({ ...row, data: { ...row.data, releases: [] } });
        }
      });
    this.version(3).stores({summaries:'id, updatedAt, lastOpenedAt'});
    this.version(4).stores({}).upgrade(async tx=>{
      const projects=tx.table('projects');
      for(const id of await projects.toCollection().primaryKeys()){
        const row=await projects.get(id);
        if(row)await tx.table('summaries').put(summary(row,await tx.table('summaries').get(id)));
      }
    });
  }
}

export const db = new CatenaDatabase();

export type LocalProjectSummary = { id: string; title: string; updatedAt: string };

export class ProjectWriteConflict extends Error {
  constructor() {
    super('此项目已在其他标签页更新。当前草稿保留在内存中，请另存为独立项目，或导出备份后打开已保存版本。');
    this.name = 'ProjectWriteConflict';
  }
}

export function projectWriteToken(record?: StoredProjectRecord): string | null {
  return record?.writeToken ?? record?.updatedAt ?? null;
}

function nextRecord(data: Project): StoredProjectRecord {
  return { id: data.id, data, updatedAt: new Date().toISOString(), writeToken: uid() };
}

/** `stored` wins on id collisions: a frozen release is never rewritten. */
function mergeReleases(stored: Release[], incoming: Release[]) {
  const releases = new Map(incoming.map((release) => [release.id, release]));
  for (const release of stored) releases.set(release.id, release);
  return [...releases.values()].sort((a, b) => a.version - b.version);
}

function attached(record: StoredProjectRecord, releases: Release[]): StoredProjectRecord {
  return { ...record, data: { ...record.data, releases } };
}

/**
 * Table rows are authoritative; `embedded` only covers records written by builds
 * that still stored releases inside `data`, which the v2 upgrade has migrated.
 */
async function releasesFor(projectId: string, embedded: Release[] = []): Promise<Release[]> {
  const rows = await db.releases.where('projectId').equals(projectId).toArray();
  return mergeReleases(rows, embedded);
}

export function saveProjectToDb(project: Project, expectedToken: string | null) {
  return writeProject(project, expectedToken, (data) => data);
}

export function saveFrozenRelease(project: Project, expectedToken: string | null, compile: (snapshot: Project) => Release) {
  return writeProject(project, expectedToken, (data) => ({ ...data, releases: [...data.releases, compile(data)] }));
}

function writeProject(project: Project, expectedToken: string | null, update: (project: Project) => Project) {
  return db.transaction('rw', db.projects, db.releases, db.summaries, async () => {
    const stored = await db.projects.get(project.id);
    if (projectWriteToken(stored) !== expectedToken) throw new ProjectWriteConflict();
    const rows = await db.releases.where('projectId').equals(project.id).toArray();
    const next = update({ ...project, releases: mergeReleases(rows, project.releases) });
    const known = new Set(rows.map((release) => release.id));
    const fresh = next.releases.filter((release) => !known.has(release.id));
    if (fresh.length) {
      await db.releases.bulkPut(fresh.map((release) => ({ ...release, projectId: project.id })));
    }
    const record = nextRecord({ ...next, releases: [] });
    await db.projects.put(record);
    await db.summaries.put(summary(record,await db.summaries.get(record.id)));
    return attached(record, next.releases);
  });
}

export function saveRestoredProject(project: Project, assets: StoredAssetRecord[]) {
  return db.transaction('rw', db.projects, db.assets, db.releases, db.summaries, async () => {
    if (assets.length) await db.assets.bulkAdd(assets);
    const record = nextRecord({ ...project, releases: [] });
    await db.projects.add(record);
    await db.summaries.add(summary(record));
    if (project.releases.length) {
      await db.releases.bulkPut(project.releases.map((release) => ({ ...release, projectId: project.id })));
    }
    return attached(record, project.releases);
  });
}

export async function getProjectBackupData(project: Project, ids: string[]) {
  return db.transaction('r', db.projects, db.assets, db.releases, db.summaries, async () => {
    const rows = await db.releases.where('projectId').equals(project.id).toArray();
    return {
      project: { ...project, releases: mergeReleases(rows, project.releases) },
      assets: await db.assets.bulkGet(ids)
    };
  });
}

export async function loadProjectRecord(id: string) {
  const record = await db.projects.get(id);
  if (!record) return undefined;
  if(!validateProject(record.data))throw Error('项目数据损坏或版本不兼容，请尝试导入备份。');
  const embedded = Array.isArray(record.data.releases) ? record.data.releases : [];
  return attached(record, await releasesFor(id, embedded));
}

export async function loadLatestProjectFromDb() {
  const record = await db.projects.orderBy('updatedAt').reverse().first();
  if (!record) return undefined;
  if(!validateProject(record.data))throw Error('项目数据损坏或版本不兼容，请尝试导入备份。');
  const embedded = Array.isArray(record.data.releases) ? record.data.releases : [];
  return attached(record, await releasesFor(record.id, embedded));
}

export async function listLocalProjects(): Promise<LocalProjectSummary[]> {
  return db.summaries.orderBy('updatedAt').reverse().filter(p=>!p.archived).toArray();
}

export async function saveAssetBlob(record: StoredAssetRecord): Promise<void> {
  await db.assets.put(record);
}

export function saveAssetBlobs(records: StoredAssetRecord[]) {
  return db.transaction('rw', db.assets, () => db.assets.bulkAdd(records));
}

export async function getAssetBlob(assetId: string): Promise<Blob | null> {
  const rec = await db.assets.get(assetId);
  return rec?.blob ?? null;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Blob 读取失败'));
    reader.readAsDataURL(blob);
  });
}

export type FileOp='cover'|'tags'|'favorite'|'archive'|'delete'|'duplicate'|'rename'|'touch';
export function manageProject(id:string,op:FileOp,title?:string,expected?:string){
  return db.transaction('rw',db.projects,db.assets,db.releases,db.summaries,async()=>{
    const info=await db.summaries.get(id);
    if(!info)throw Error('项目不存在或已被删除。');
    if(expected&&info.updatedAt!==expected)throw new ProjectWriteConflict();
    if(op==='cover'){await db.summaries.update(id,{cover:(info.cover+1)%3});return;}
    if(op==='tags'){
      const tags=tagsFrom(title??'');
      if(tags.length>12||tags.some(t=>t.length>24))throw Error('最多 12 个标签，每个不超过 24 字。');
      await db.summaries.update(id,{tags});return;
    }
    if(op==='touch'){await db.summaries.update(id,{lastOpenedAt:new Date().toISOString()});return;}
    if(op==='favorite'){await db.summaries.update(id,{favorite:!info.favorite});return;}
    if(op==='archive'){await db.summaries.update(id,{archived:!info.archived});return;}
    if(op==='delete'){
      await db.assets.where('projectId').equals(id).delete();
      await db.releases.where('projectId').equals(id).delete();
      await db.projects.delete(id);
      await db.summaries.delete(id);
      return;
    }
    const row=await db.projects.get(id);
    if(!row)throw Error('项目不存在。');
    const data=row.data;
    if(op==='rename'){
      if(!title?.trim())throw Error('请输入项目名称。');
      data.title=title.trim();
      const record=nextRecord(data);
      await db.projects.put(record);
      await db.summaries.put(summary(record,info));
      return;
    }
    const projectId=uid(),ids=new Map<string,string>();
    data.id=projectId;
    data.title+=' · 副本';
    for(const card of data.cards)for(const rev of card.rev){
      const asset=rev.asset;
      if(!asset||asset.inlineDataUrl)continue;
      const old=asset.id;
      if(!ids.has(old)){
        const original=await db.assets.get(old);
        if(!original||original.projectId!==id)throw Error('附件缺失，已取消复制。');
        const key=uid();
        await db.assets.add({...original,id:key,projectId});
        ids.set(old,key);
      }
      rev.asset={...asset,id:ids.get(old)!};
    }
    const releases=await db.releases.where('projectId').equals(id).toArray();
    await db.releases.bulkAdd(releases.map(r=>({...r,projectId})));
    const copy=nextRecord(data);
    await db.projects.add(copy);
    await db.summaries.add({...summary(copy),tags:info.tags,cover:info.cover});
  });
}
