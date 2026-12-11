import { getProjectBackupData, saveRestoredProject, type StoredAssetRecord } from '../db/dexie';
import demoSeed from '../../fixtures/demo-project.json';
import { deepClone, nowIso, uid, type AssetMeta, type Project, type Release } from '../types/schema';
import { MAX_BACKUP_BYTES, packBackupZip, unpackBackupZip } from './backup';
import { isSafeReleaseCss, releaseIntegrity, sanitizeHttpUrl, sanitizeInlineImage } from './compiler';

function getAssets(project: Project) {
  const assets = new Map<string, AssetMeta>();
  for (const card of project.cards) {
    for (const { asset } of card.rev) {
      if (!asset || asset.inlineDataUrl) continue;
      const previous = assets.get(asset.id);
      if (previous && (previous.size !== asset.size || previous.mime !== asset.mime)) {
        throw new Error('附件元数据冲突，无法处理此项目');
      }
      assets.set(asset.id, asset);
    }
  }
  return assets;
}

export async function exportPrivateBackup(project: Project) {
  const metadata = getAssets(project);
  const ids = [...metadata.keys()];
  const stored = await getProjectBackupData(project, ids);
  const assets: Record<string, Uint8Array> = Object.create(null);
  let total = 0;
  for (const [index, id] of ids.entries()) {
    const record = stored.assets[index];
    const asset = metadata.get(id)!;
    if (!record || record.projectId !== project.id || !(record.blob instanceof Blob) || record.blob.size !== asset.size) {
      throw new Error(`找不到完整附件：${asset.name}`);
    }
    total += record.blob.size;
    if (total > MAX_BACKUP_BYTES) throw new Error('备份附件超过 256 MB');
    assets[id] = new Uint8Array(await record.blob.arrayBuffer());
  }
  return packBackupZip({ project: stored.project, assets });
}

const staticTags = new Set('meta title style main div h1 h2 h3 section p img a small details summary span b footer nav ol li header i figure figcaption'.split(' '));
const globalAttrs = new Set(['class', 'style', 'id', 'aria-hidden', 'aria-label']);
const tagAttrs: Record<string, string[]> = {
  meta: ['charset', 'name', 'content', 'http-equiv'], img: ['src', 'alt'], a: ['href', 'target', 'rel'],
  nav: ['aria-label']
};
const SAFE_HTML_TAG = /^<html(?:\s+lang="[A-Za-z-]{2,12}")?>$/i;
const SAFE_HEAD_BODY = /^<(?:head|body)>$/i;
const SAFE_ANCHOR = /^#[A-Za-z0-9_-]+$/;
const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const SAFE_STYLE_VALUES = new Set(['font-size:11px', 'margin:8px 0']);

/**
 * Validates a frozen release without comparing it to the current build's CSS or
 * document wrapper strings. Releases are immutable artefacts: validating an old
 * one against today's constants made every styling change silently invalidate
 * the user's whole backup.
 */
function assertStaticRelease(release: Release) {
  if (release.integrity && release.integrity !== releaseIntegrity(release.html)) {
    throw new Error(`发布 V${release.version} 内容与校验签名不一致`);
  }
  const wrappers = release.html.match(/<(?:html|head|body)\b[^>]*>/gi) ?? [];
  if (wrappers.length !== 3 || !SAFE_HTML_TAG.test(wrappers[0]) ||
    !SAFE_HEAD_BODY.test(wrappers[1]) || !SAFE_HEAD_BODY.test(wrappers[2])) {
    throw new Error(`发布 V${release.version} 包含不支持的文档结构`);
  }
  // The template keeps imported markup inert while the original bytes are checked.
  const template = document.createElement('template');
  template.innerHTML = release.html;
  for (const element of template.content.querySelectorAll('*')) {
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml' || !staticTags.has(element.localName)) {
      throw new Error(`发布 V${release.version} 包含不支持的 HTML`);
    }
    if (element.localName === 'style' && !isSafeReleaseCss(element.textContent ?? '')) {
      throw new Error(`发布 V${release.version} 包含不安全的样式`);
    }
    for (const { name, value } of element.attributes) {
      const valid = globalAttrs.has(name) || tagAttrs[element.localName]?.includes(name);
      if (!valid ||
        (name === 'href' && !(sanitizeHttpUrl(value) || SAFE_ANCHOR.test(value))) ||
        (name === 'src' && !sanitizeInlineImage(value)) ||
        (name === 'id' && !SAFE_ID.test(value)) ||
        (name === 'style' && !SAFE_STYLE_VALUES.has(value)) ||
        (name === 'http-equiv' && value.toLowerCase() !== 'content-security-policy')) {
        throw new Error(`发布 V${release.version} 包含不安全的 HTML 属性`);
      }
    }
  }
}

export async function restorePrivateBackup(file: File, title?: string) {
  if (file.size > MAX_BACKUP_BYTES) throw new Error('备份 ZIP 超过 256 MB');
  const { project, assets = {} } = unpackBackupZip(new Uint8Array(await file.arrayBuffer()));
  for (const release of project.releases) assertStaticRelease(release);
  const records: StoredAssetRecord[] = [];
  const metadata = getAssets(project);
  const idMap = new Map<string, string>();
  const projectId = uid();
  const at = nowIso();
  if (Object.keys(assets).some((id) => !metadata.has(id))) throw new Error('备份包含无对应记录的附件');
  for (const [oldId, asset] of metadata) {
    const bytes = assets[oldId];
    if (!bytes || bytes.length !== asset.size) throw new Error(`备份附件缺失或损坏：${asset.name}`);
    const id = uid();
    idMap.set(oldId, id);
    records.push({ ...asset, id, projectId, blob: new Blob([new Uint8Array(bytes)], { type: asset.mime }), createdAt: at });
  }
  project.id = projectId;
  if (title !== undefined) project.title = title;
  for (const card of project.cards) {
    for (const { asset } of card.rev) {
      if (asset && !asset.inlineDataUrl) asset.id = idMap.get(asset.id)!;
    }
  }
  return saveRestoredProject(project, records);
}

export function createLocalProject(kind: 'blank' | 'demo') {
  const project: Project = kind === 'demo' ? deepClone(demoSeed) as unknown as Project : {
    schemaVersion: 3, id: '', title: '未命名项目', cards: [], groups: [], relations: [], releases: [],
    report: { title: '未命名成果', intro: '', sections: [{ id: uid(), title: '第一章', blocks: [] }] }
  };
  project.id = uid();
  return saveRestoredProject(project, []);
}

export function downloadProjectFile(filename: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function downloadRelease(release: Release, format: 'html' | 'json') {
  if (format === 'html') assertStaticRelease(release);
  const content = format === 'html' ? release.html : JSON.stringify(release.json, null, 2);
  downloadProjectFile(`Aurea-V${release.version}.${format}`,
    new Blob([content], { type: format === 'html' ? 'text/html;charset=utf-8' : 'application/json' }));
}
