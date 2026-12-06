import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Project, validateProject } from '../types/schema';
import { crc32 } from './integrity';

export interface BackupPayload {
  project: Project;
  assets?: Record<string, Uint8Array>;
}

export const MAX_BACKUP_BYTES = 256 * 1024 * 1024;
const INTEGRITY_FILE = 'integrity.json';
const ASSET_PATH = /^assets\/[a-zA-Z0-9_-]+$/;

export function packBackupZip(payload: BackupPayload): Uint8Array {
  const files: Record<string, Uint8Array> = {
    'project.json': strToU8(JSON.stringify(payload.project, null, 2))
  };
  if (payload.assets) {
    for (const [assetId, bytes] of Object.entries(payload.assets)) {
      const path = `assets/${assetId}`;
      if (!ASSET_PATH.test(path)) throw new Error('备份包含不兼容的附件标识');
      files[path] = bytes;
    }
  }
  const entries = Object.entries(files);
  if (entries.reduce((size, [, bytes]) => size + bytes.length, 0) > MAX_BACKUP_BYTES) {
    throw new Error('备份超过 256 MB，无法生成 ZIP');
  }
  files[INTEGRITY_FILE] = strToU8(JSON.stringify(Object.fromEntries(entries.map(([path, bytes]) => [path, crc32(bytes)]))));
  return zipSync(files, { level: 6 });
}

export function unpackBackupZip(zipBytes: Uint8Array): BackupPayload {
  let entries: Record<string, Uint8Array>;
  if (zipBytes.length > MAX_BACKUP_BYTES) throw new Error('备份 ZIP 超过 256 MB');
  try {
    const paths = new Set<string>();
    let size = 0;
    entries = unzipSync(zipBytes, { filter: (file) => {
      if (file.name !== 'project.json' && file.name !== INTEGRITY_FILE && !ASSET_PATH.test(file.name)) return false;
      if (paths.has(file.name)) throw new Error('重复条目');
      paths.add(file.name);
      size += file.originalSize;
      if (size > MAX_BACKUP_BYTES || paths.size > 10000) throw new Error('备份过大');
      return true;
    } });
  } catch {
    throw new Error('备份文件损坏或不是有效的 ZIP 归档');
  }
  if (entries[INTEGRITY_FILE]) {
    try {
      const expected = JSON.parse(strFromU8(entries[INTEGRITY_FILE])) as Record<string, unknown>;
      const files = Object.entries(entries).filter(([path]) => path !== INTEGRITY_FILE);
      if (Object.keys(expected).length !== files.length || files.some(([path, bytes]) => expected[path] !== crc32(bytes))) {
        throw new Error('校验不一致');
      }
    } catch {
      throw new Error('备份完整性校验失败，已取消恢复');
    }
  }
  const projectEntry = entries['project.json'];
  if (!projectEntry) {
    throw new Error('备份缺少 project.json，结构不兼容');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(strFromU8(projectEntry));
  } catch {
    throw new Error('project.json 解析失败');
  }
  if (!validateProject(parsed)) {
    throw new Error('项目版本或数据结构不兼容，已取消恢复');
  }

  const assets: Record<string, Uint8Array> = Object.create(null);
  for (const [path, bytes] of Object.entries(entries)) {
    if (path.startsWith('assets/') && path.length > 7) {
      assets[path.slice(7)] = bytes;
    }
  }

  return { project: parsed, assets };
}
