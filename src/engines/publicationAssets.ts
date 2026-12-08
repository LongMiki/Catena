import { blobToDataUrl, getAssetBlob } from '../db/dexie';
import { isPublishableImage, sanitizeInlineImage } from './compiler';
import { getPublicationRevisions, getPublicationScope } from './references';
import type { Project } from '../types/schema';
import { getAllBlocks } from '../types/schema';
import { figureKey,renderResearchFigure } from './researchFigure';

export async function resolvePublicationImages(
  project: Project,
  approvedIds: Set<string>,
  approvedHistoryEdgeIds: Set<string>,
  cache?: Map<string, string>
) {
  const map: Record<string, string> = Object.create(null);
  const revisions = getPublicationRevisions(project, getPublicationScope(project, approvedIds, approvedHistoryEdgeIds));
  const assets = new Map(revisions.flatMap(({ asset }) => asset && isPublishableImage(asset.mime) ? [[asset.id, asset] as const] : []));
  await Promise.all([...assets.values()].map(async (asset) => {
    const mime = asset.mime.toLowerCase();
    const cached = cache?.get(asset.id);
    if (cached && cached.toLowerCase().startsWith(`data:${mime};base64,`)) {
      map[asset.id] = cached;
      return;
    }
    const blob = asset.inlineDataUrl ? null : await getAssetBlob(asset.id);
    if (blob && (blob.type !== mime || blob.size !== asset.size || blob.size > 3 * 1024 * 1024)) {
      throw new Error(`图片不可用于发布：${asset.name}`);
    }
    const raw = asset.inlineDataUrl ?? (blob ? await blobToDataUrl(blob) : '');
    const data = sanitizeInlineImage(raw);
    if (!data.toLowerCase().startsWith(`data:${mime};base64,`)) throw new Error(`图片缺失或格式无效：${asset.name}`);
    map[asset.id] = data;
    cache?.set(asset.id, data);
  }));
  for(const block of getAllBlocks(project))if(block.drawingRefs?.length)
    map[figureKey(block.id)]=await renderResearchFigure(project,block,approvedIds);
  return map;
}
