import { useEffect, useState, type ReactNode } from 'react';
import { blobToDataUrl, getAssetBlob } from '../../db/dexie';
import { sanitizeHttpUrl, sanitizeInlineImage } from '../../engines/compiler';
import { type AssetMeta } from '../../types/schema';

export function useCardImage(asset: AssetMeta | null | undefined) {
  const inline = sanitizeInlineImage(asset?.inlineDataUrl);
  const assetId = asset?.id;
  const mime = asset?.mime;
  const [preview, setPreview] = useState<{ id: string; data: string } | null>(null);
  useEffect(() => {
    if (!assetId || inline || !mime || !/^image\/(png|jpeg|gif|webp|bmp)$/i.test(mime)) return;
    let active = true;
    void getAssetBlob(assetId).then(async (blob) => {
      if (!blob || blob.type !== mime) return;
      const data = sanitizeInlineImage(await blobToDataUrl(blob));
      if (active && data) setPreview({ id: assetId, data });
    }).catch(() => {
      if (active) setPreview(null);
    });
    return () => { active = false; };
  }, [assetId, inline, mime]);
  return inline || (preview?.id === assetId ? preview?.data : undefined);
}

export function CardImage({ asset, fallback = null }: { asset: AssetMeta | null | undefined; fallback?: ReactNode }) {
  const image = useCardImage(asset);
  return image ? <img className="catena-reference-image" src={image} alt={asset?.name || '卡片图片'} /> : fallback;
}

export function SourceLocator({ value }: { value?: string }) {
  const url = sanitizeHttpUrl(value);
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">查看原始来源 ↗</a> : value || null;
}
