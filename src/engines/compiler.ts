import {
  BLOCK_LABELS,
  FrozenCardSnapshot,
  FrozenRelationSnapshot,
  Project,
  RELATION_LABELS,
  Relation,
  Release,
  ReportBlock,
  getCard,
  getCardDisplayTitle,
  getCurrentRevision,
  getLiveCard,
  nowIso,
  uid
} from '../types/schema';
import { getPublicationRevisions, getPublicationScope, resolveCardReference } from './references';
import { getEvidenceRelations } from './relations';
import { crc32Hex } from './integrity';

export const LEGACY_READER_CSS = `body{margin:0;background:#f3f1ec;color:#272923;font:16px/1.8 system-ui,-apple-system,sans-serif}main{max-width:820px;margin:30px auto;background:#fffefa;padding:48px;box-sizing:border-box;border:1px solid #d9d6cc}h1{font:500 38px/1.3 "Noto Serif CJK SC",Georgia,serif;margin:0 0 12px}h2{font:500 24px/1.4 "Noto Serif CJK SC",Georgia,serif;margin-top:32px}h3{font-size:18px;margin:8px 0}p{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#9b4335;overflow-wrap:anywhere}.eyebrow,.blockkind{color:#9b4335;font-size:11px;letter-spacing:.12em}.lead,.muted,small{color:#75766e;font-size:13px}.reportblock{border-top:1px solid #e3e0d9;padding:18px 0}.evidence{background:#f4f1e9;border-left:2px solid #a47c3d;padding:10px;margin:8px 0;font-size:14px}summary{cursor:pointer}.evidence-map{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:22px;align-items:start;margin:12px 0}.evidence-hub{padding:14px;background:#faf6eb;border:1px solid #dac9a5;border-radius:4px}.maplabel{display:block;color:#8a7656;font-size:10px;letter-spacing:.05em;margin-bottom:8px}.evidence-branches{border-left:1px solid #c5bba4;padding-left:12px;display:grid;gap:10px}.branch.supports .maplabel{color:#527363}.branch.challenges .maplabel{color:#9b4335}.branch.supports .evidence{border-color:#527363;background:#f1f4ef}.branch.challenges .evidence{border-color:#9b4335;background:#f7eeea}.visual-block .readbody{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:10px;align-items:start}.visual-block .readbody h3{grid-column:1/-1}.compare{display:grid;grid-template-columns:1fr 1fr;gap:14px}.compare>div{border:1px solid #ddd;padding:14px;border-radius:4px}.compare-status{display:inline-block;font-size:11px;color:#777;padding:3px 6px;background:#f0ede6;border-radius:3px}.compare-status.chosen{color:#3c6750;background:#e6eee7}.option-note{font-size:13px;color:#62594d;border-top:1px solid #ddd;padding-top:8px}img{max-width:100%;max-height:400px;object-fit:contain}footer{border-top:1px solid #ddd;margin-top:35px;padding-top:14px;font-size:11px;color:#777}@media(max-width:650px){main{margin:0;padding:24px}.evidence-map,.visual-block .readbody,.compare{grid-template-columns:1fr}}`;

export const READER_CSS = LEGACY_READER_CSS + `
:focus-visible{outline:2px solid #9b4335;outline-offset:3px}summary{padding-block:3px}.readbody,.evidence-hub,.evidence-branches,.compare>div{min-width:0;overflow-wrap:anywhere}.compare>div{box-sizing:border-box}@media(max-width:740px){main{margin:0 auto;padding:clamp(15px,4vw,30px);border-inline:0}h1{font-size:clamp(26px,5.8vw,36px)}.evidence-map,.visual-block .readbody,.compare{grid-template-columns:minmax(0,1fr);gap:12px}.evidence-branches{border-left:0;padding-left:0}.evidence{padding:9px}.visual-block .readbody img{width:auto;max-width:100%}}` + `
.toc{margin:4px 0 26px}.toc ol{list-style:none;margin:0;padding:0;display:grid;gap:6px}.toc a{display:inline-block;color:#272923;text-decoration:none;border-bottom:1px solid #e3e0d9;font-size:14px;line-height:1.5}.toc a:hover,.toc a:focus-visible{color:#9b4335;border-color:#9b4335}section{scroll-margin-top:24px}` + `
/* ---- Catena brand layer: paper, seal, chain ---- */
body{background:#f7f2e7;color:#1f1b16;font:16px/1.78 "Songti SC","Noto Serif CJK SC",STSong,Georgia,serif}
body main{max-width:860px;margin:0 auto;background:transparent;border:0;padding:0 24px 8px}
.cover{background:#fffdf8;border:1px solid #d9c3b7;border-left:3px solid #7a3b2e;padding:clamp(28px,5vw,56px) clamp(22px,5vw,54px) 34px;margin:34px 0 0;box-sizing:border-box}
.cover-seal{width:52px;height:52px;background:#7a3b2e;color:#fffdf8;display:grid;place-items:center;font:32px/1 "Songti SC",Georgia,serif;border-radius:2px}
.cover-eyebrow{margin:20px 0 0;color:#7a3b2e;font:10.5px/1.4 "Courier New",monospace;letter-spacing:.16em}
.cover-title{font:500 clamp(30px,5vw,44px)/1.22 "Songti SC",Georgia,serif;margin:10px 0 0;letter-spacing:-.01em}
.cover-subtitle{margin:8px 0 0;color:#6b5d4a;font:16px/1.6 "Songti SC",Georgia,serif}
.cover-lead{margin:14px 0 0;color:#4f473b;font-size:15px;line-height:1.8;white-space:pre-wrap}
.cover-meta{display:flex;flex-wrap:wrap;gap:6px 18px;margin:24px 0 0;color:#6b5d4a;font:10px/1.5 "Courier New",monospace;letter-spacing:.08em}
.chain{display:flex;align-items:center;gap:8px;margin:22px 0 0}
.chain span{width:64px;height:1px;background:#d9c3b7}
.chain i{width:9px;height:9px;border:1px solid #6b5d4a;border-radius:50%;margin-left:-5px}
.toc{margin:34px 0 0;padding:22px 26px;border:1px solid #e3dccd;background:#fffaf0}
.toc-no{margin-right:10px;color:#7a3b2e;font:10px/1 "Courier New",monospace}
.toc a{border-bottom:0;font-size:13.5px}
.chapter{margin-top:44px;counter-reset:plate}
.plate{margin:16px 0 10px;counter-increment:plate}
.plate img{display:block;max-width:100%;max-height:440px;object-fit:contain}
.plate figcaption{margin-top:9px;padding-left:10px;border-left:2px solid #b08a4a;color:#6b5d4a;font:12px/1.75 "Songti SC",Georgia,serif}
.plate figcaption::before{content:"图 " counter(plate,decimal-leading-zero) " · ";color:#7a3b2e;font:10px/1.5 "Courier New",monospace;letter-spacing:.06em}
.plate-notes{margin-top:8px;padding-left:10px;border-left:1px solid #e3dccd}
.plate-notes p{margin:4px 0;color:#6b5d4a;font-size:12px;line-height:1.7}
.chapter-head{display:flex;align-items:baseline;gap:16px;border-bottom:1px solid #d9c3b7;padding-bottom:10px}
.chapter-no{flex:none;color:#7a3b2e;font:10px/1 "Courier New",monospace;letter-spacing:.14em}
h2.sectiontitle{margin:0;font:500 25px/1.35 "Songti SC",Georgia,serif}
.colophon{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;border-top:1px solid #d9c3b7;margin-top:54px;padding:12px 0 0;color:#6b5d4a;font:10px/1.6 "Courier New",monospace;letter-spacing:.06em}
.back-toc{margin-left:auto;white-space:nowrap;font-size:13px;padding:8px 0}.chapter,.toc{scroll-margin-top:24px}
@media print{.back-toc{display:none}}
@media(max-width:740px){body main{padding:0 14px 8px}.cover{margin-top:16px}.chapter{margin-top:30px}}
@media print{
  @page{margin:18mm 16mm}
  body{background:#fff}
  body main{max-width:none;padding:0}
  .cover{border:0;border-left:0;margin:0;padding:0;break-after:page}
  .cover-seal{border:1px solid #7a3b2e}
  .toc{break-after:page;border:0;padding:0;background:transparent}
  .chapter{break-before:page;margin-top:0}
  .reportblock{break-inside:avoid}
  .plate{break-inside:avoid}
  a{color:inherit;text-decoration:none}
}`;

const SAFE_HTTP_RE = /^https?:\/\//i;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|gif|webp|bmp);base64,[a-z0-9+/=]+$/i;

/**
 * Release CSS is validated against these rules instead of being compared byte
 * for byte with `READER_CSS`. Exact comparison made every styling change break
 * the download and restore of every earlier release.
 */
const UNSAFE_RELEASE_CSS = /<\/style|@import|url\s*\(|expression\s*\(|javascript:|-moz-binding|behavior\s*:/i;
const MAX_RELEASE_CSS = 100_000;

export function isSafeReleaseCss(css: string): boolean {
  return css.length > 0 && css.length <= MAX_RELEASE_CSS && !UNSAFE_RELEASE_CSS.test(css);
}

/** Signature written into a Release so truncation or tampering is detected. */
export const releaseIntegrity = (html: string): string => crc32Hex(html);

export const isPublishableImage = (mime: string) => /^image\/(png|jpeg|gif|webp|bmp)$/i.test(mime);

export function escapeHtml(input: unknown): string {
  return String(input ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}

export function sanitizeHttpUrl(url: string | null | undefined): string {
  const trimmed = (url ?? '').trim();
  return SAFE_HTTP_RE.test(trimmed) ? trimmed : '';
}

export function sanitizeInlineImage(dataUrl: string | null | undefined): string {
  const trimmed = (dataUrl ?? '').trim();
  return SAFE_DATA_IMAGE_RE.test(trimmed) ? trimmed : '';
}

export interface CompileOptions {
  approvedIds: Set<string>;
  approvedHistoryEdgeIds: Set<string>;
  resolvedImageMap?: Record<string, string>;
}

function getSafeImageForRev(
  asset: { id: string; name: string; mime: string; inlineDataUrl?: string } | null,
  imageMap?: Record<string, string>
): { name: string; mime: string; data: string } | null {
  if (!asset || !isPublishableImage(asset.mime)) return null;
  const candidate = imageMap && Object.hasOwn(imageMap, asset.id) ? imageMap[asset.id] : asset.inlineDataUrl;
  const safe = sanitizeInlineImage(candidate);
  const mime = asset.mime.toLowerCase();
  if (!safe.toLowerCase().startsWith(`data:${mime};base64,`)) return null;
  return { name: asset.name, mime, data: safe };
}

function renderEvidenceCardHtml(
  project: Project,
  edge: Relation,
  targetCardId: string,
  allowed: Set<string>,
  allowedHist: Set<string>,
  imageMap?: Record<string, string>
): string {
  const card = getLiveCard(project, targetCardId);
  if (!card) return '<p class="muted danger">来源缺失 / 已归档</p>';
  if (card.private || !allowed.has(targetCardId)) {
    return '<p class="muted">相关依据未公开</p>';
  }
  const rev = edge.type === 'derived_from' ? card.rev.find((r) => r.id === edge.based) : getCurrentRevision(card);

  if (rev && rev.id !== card.current && !allowedHist.has(edge.id)) {
    return '<p class="muted">关联旧修订未公开</p>';
  }
  if (!rev) return '<p class="muted danger">原始修订缺失</p>';

  const img = getSafeImageForRev(rev.asset, imageMap);
  const safeUrl = sanitizeHttpUrl(rev.source);
  return `<details class="evidence"><summary>${escapeHtml(RELATION_LABELS[edge.type])} · ${escapeHtml(getCardDisplayTitle(card))}</summary><div class="readbody">${escapeHtml(rev.body)}${img ? `<img src="${escapeHtml(img.data)}" alt="${escapeHtml(img.name)}">` : ''}</div>${
    rev.source
      ? safeUrl
        ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">查看来源 ↗</a>`
        : `<small>${escapeHtml(rev.source)}</small>`
      : '<small>来源未知</small>'
  }</details>`;
}

function renderContentHtml(
  project: Project,
  cardId: string,
  allowed: Set<string>,
  imageMap?: Record<string, string>
): string {
  const resolved = resolveCardReference(project, cardId, allowed);
  if (resolved.status === 'missing') return '<div class="empty danger">引用已归档或缺失</div>';
  if (resolved.status === 'unapproved' || !resolved.card || !resolved.revision || resolved.card.private) {
    return '<div class="empty">正文未批准公开</div>';
  }
  const { card, revision } = resolved;
  const img = getSafeImageForRev(revision.asset, imageMap);
  const safeUrl = sanitizeHttpUrl(revision.source);
  return `<div class="readbody">${card.title ? `<h3>${escapeHtml(card.title)}</h3>` : ''}${img ? `<img src="${escapeHtml(img.data)}" alt="${escapeHtml(img.name)}">` : ''}<p>${escapeHtml(revision.body)}</p>${
    revision.source
      ? safeUrl
        ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="font-size:11px">原始来源 ↗</a>`
        : `<small>${escapeHtml(revision.source)}</small>`
      : ''
  }</div>`;
}

function renderBlockHtml(
  project: Project,
  block: ReportBlock,
  allowed: Set<string>,
  allowedHist: Set<string>,
  imageMap?: Record<string, string>, approvedDrawings=new Set<string>()
): string {
  const items = block.refs.map((id) => renderContentHtml(project, id, allowed, imageMap)).join('');
  let body = items;
  let captionInBody = false;

  if (block.kind === 'compare') {
    body = `<div class="compare">${block.refs
      .map(
        (id, idx) =>
          `<div><span class="compare-status ${block.choice === id && allowed.has(id) ? 'chosen' : ''}">${
            block.choice && allowed.has(block.choice) ? (block.choice === id ? '暂定选中' : '未选') : '待定'
          } · ${idx === 0 ? 'A' : 'B'}</span>${renderContentHtml(project, id, allowed, imageMap)}${
            allowed.has(id) && block.optionNotes && Object.hasOwn(block.optionNotes, id) && block.optionNotes[id]
              ? `<p class="option-note">${escapeHtml(block.optionNotes[id])}</p>` : ''
          }</div>`
      )
      .join('')}</div>`;
  } else if (block.kind === 'image') {
    const figure=block.drawingRefs?.length && sanitizeInlineImage(imageMap?.['figure:'+block.id]);
    const notes=figureNotes(project,block,approvedDrawings).map(note=>'<p>'+escapeHtml(note)+'</p>').join('');
    const plate = `${figure?`<img alt="研究图" src="${escapeHtml(figure)}">`:''}${block.caption?`<figcaption>${escapeHtml(block.caption)}</figcaption>`:''}${notes?`<div class="plate-notes">${notes}</div>`:''}`;
    body = `${plate ? `<figure class="plate">${plate}</figure>` : ''}<div class="visual-block">${items}</div>`;
    captionInBody = true;
  } else if (block.kind === 'evidence') {
    const evs = getEvidenceRelations(project, block.refs);
    const types: Array<'derived_from' | 'supports' | 'challenges'> = [
      'derived_from',
      'supports',
      'challenges'
    ];
    const branches = types
      .map((type) => {
        const es = evs.filter((e) => e.type === type);
        const shown = es.filter((e) => {
          const targetId = type === 'derived_from' ? e.to : e.from;
          const target = getLiveCard(project, targetId);
          return Boolean(target && !target.private && allowed.has(e.from) && allowed.has(e.to));
        });
        if (!shown.length) return '';
        return `<div class="branch ${type}"><span class="maplabel">${escapeHtml(RELATION_LABELS[type])} · ${shown.length}</span>${shown
          .map((e) =>
            renderEvidenceCardHtml(
              project,
              e,
              type === 'derived_from' ? e.to : e.from,
              allowed,
              allowedHist,
              imageMap
            )
          )
          .join('')}</div>`;
      })
      .join('');
    const hasUnapproved = evs.some((edge) => !allowed.has(edge.from) || !allowed.has(edge.to));
    body = `<div class="evidence-map"><div class="evidence-hub"><span class="maplabel">研究判断 / 对象</span>${items}</div><div class="evidence-branches">${
      branches || (hasUnapproved ? '' : '<p class="muted">未关联依据</p>')
    }${hasUnapproved ? '<p class="muted">相关依据未公开</p>' : ''
    }</div></div>`;
  }

  return `${block.heading ? `<h3>${escapeHtml(block.heading)}</h3>` : ''}${body}${
    block.caption && !captionInBody ? `<p class="muted" style="margin:8px 0">${escapeHtml(block.caption)}</p>` : ''
  }${block.kind === 'compare' && block.criterion ? `<p><b>共同评价准则：</b>${escapeHtml(block.criterion)}</p>` : ''}${
    block.kind === 'compare' && block.reason ? `<p><b>决定 / 理由：</b>${escapeHtml(block.reason)}</p>` : ''
  }`;
}

export function compileFrozenRelease(project: Project, options: CompileOptions): Release {
  const scope = getPublicationScope(project, options.approvedIds, options.approvedHistoryEdgeIds);
  const { candidates, allowed, historical } = scope;
  if (
    !candidates.direct.length ||
    candidates.direct.some((id) => !allowed.has(id))
  ) {
    if(candidates.direct.some(id=>{const c=getLiveCard(project,id);return c?.aiDraft&&c.current!==c.aiReviewedRevision;}))
      throw new Error('请先在画布核对 AI 洞察的当前修订。');
    throw new Error('正文未全部批准，或包含私人/已归档对象，禁止发布');
  }
  for (const { asset } of getPublicationRevisions(project, scope)) {
    if (asset && isPublishableImage(asset.mime) && !getSafeImageForRev(asset, options.resolvedImageMap)) {
      throw new Error(`图片缺失或格式无效：${asset.name}`);
    }
  }

  const frozenCards: FrozenCardSnapshot[] = [...allowed].map((id) => {
    const c = getLiveCard(project, id)!;
    const r = getCurrentRevision(c)!;
    return {
      id: c.id,
      kind: c.kind,
      title: c.title,
      revision: {
        id: r.id,
        body: r.body,
        source: r.source,
        asset: getSafeImageForRev(r.asset, options.resolvedImageMap)
      },
      historical: []
    };
  });

  const frozenRelations: FrozenRelationSnapshot[] = candidates.evidence
    .filter(
      (r) =>
        allowed.has(r.from) &&
        allowed.has(r.to) &&
        (r.type !== 'derived_from' ||
          (r.based && r.based === getLiveCard(project, r.to)?.current) ||
          historical.has(r.id))
    )
    .map((r) => ({
      id: r.id,
      from: r.from,
      to: r.to,
      type: r.type,
      based: r.type === 'derived_from' ? r.based : null
    }));

  for (const rel of frozenRelations) {
    if (rel.type === 'derived_from' && rel.based) {
      const targetSnapshot = frozenCards.find((c) => c.id === rel.to);
      const origRev = getCard(project, rel.to)?.rev.find((v) => v.id === rel.based);
      if (
        origRev &&
        targetSnapshot &&
        origRev.id !== targetSnapshot.revision.id &&
        !targetSnapshot.historical.some((h) => h.id === origRev.id)
      ) {
        targetSnapshot.historical.push({
          id: origRev.id,
          body: origRev.body,
          source: origRev.source,
          asset: getSafeImageForRev(origRev.asset, options.resolvedImageMap)
        });
      }
    }
  }

  const version = project.releases.reduce((max, release) => Math.max(max, release.version), 0) + 1;
  const at = nowIso();
  const report = {
    title: project.report.title,
    intro: project.report.intro,
    sections: project.report.sections.map((section) => ({
      id: section.id, title: section.title,
      blocks: section.blocks.map((block): ReportBlock => {
        const refs = block.refs.filter((id) => allowed.has(id));
        const base = { id: block.id, kind: block.kind, refs, heading: block.heading, caption: block.caption };
        if(block.kind==='image'&&block.drawingRefs?.length){
          const figureImage=sanitizeInlineImage(options.resolvedImageMap?.['figure:'+block.id]);
          if(!figureImage)throw new Error('研究图尚未生成，请重新核对审批');
          return {...base,figureImage,figureNotes:figureNotes(project,block,options.approvedIds)};
        }
        if (block.kind !== 'compare') return base;
        return {
          ...base, criterion: block.criterion, reason: block.reason,
          choice: block.choice && refs.includes(block.choice) ? block.choice : null,
          optionNotes: Object.fromEntries(Object.entries(block.optionNotes ?? {}).filter(([id]) => refs.includes(id)))
        };
      })
    }))
  };
  const html = renderPublicationHtml(project, allowed, historical, options.resolvedImageMap, options.approvedIds,{ version, at });
  return {
    id: uid(), version, at, html,
    integrity: releaseIntegrity(html),
    json: { schemaVersion: 3, generator: 'Catena 1.0', seal: '纂', version, at, title: report.title, report, cards: frozenCards, relations: frozenRelations }
  };
}

export function renderPublicationPreview(project: Project, options: CompileOptions): string {
  const { allowed, historical } = getPublicationScope(project, options.approvedIds, options.approvedHistoryEdgeIds);
  return renderPublicationHtml(project, allowed, historical, options.resolvedImageMap,options.approvedIds);
}

function renderPublicationHtml(project: Project, allowed: Set<string>, historical: Set<string>,
  imageMap: Record<string, string> | undefined, approvedDrawings:Set<string>,release?: { version: number; at: string }): string {
  const sections = project.report.sections;
  const toc = sections.length > 1
    ? `<nav id="contents" class="toc" aria-label="章节目录"><ol>${sections
      .map((s, index) => `<li>${/^\s*\d{1,2}\s*[\/·]/.test(s.title) ? '' : `<span class="toc-no">${String(index + 1).padStart(2, '0')}</span>`}<a href="#sec-${index + 1}">${escapeHtml(s.title)}</a></li>`)
      .join('')}</ol></nav>`
    : '';
  const sectionsHtml = sections
    .map(
      (s, sectionIndex) =>
        `<section class="chapter" id="sec-${sectionIndex + 1}"><header class="chapter-head">${/^\s*\d{1,2}\s*[\/·]/.test(s.title) ? '' : `<span class="chapter-no">${String(sectionIndex + 1).padStart(2, '0')}</span>`}<h2 class="sectiontitle">${escapeHtml(s.title)}</h2>${sections.length>1?'<a class="back-toc" href="#contents">返回目录 ↑</a>':''}</header>${
          s.blocks
            .map(
              (b, blockIndex) =>
                `<div class="reportblock" id="blk-${sectionIndex + 1}-${blockIndex + 1}"><div class="blockkind">${escapeHtml(BLOCK_LABELS[b.kind])}</div>${renderBlockHtml(
                  project,
                  b,
                  allowed,
                  historical,
                  imageMap,approvedDrawings
                )}</div>`
            )
            .join('') || '<div class="empty">暂无表达块</div>'
        }</section>`
    )
    .join('');
  const edition = release ? `第 ${release.version} 版` : '公开范围预览';
  const frozenAt = release ? escapeHtml(release.at.slice(0, 10)) : '';
  const editionLine = frozenAt ? `${edition} · ${frozenAt}` : edition;

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(
    project.report.title
  )} · Catena${release ? ' · V' + release.version : ''}</title><style>${READER_CSS}</style></head><body><main><header class="cover"><div class="cover-seal" aria-hidden="true">纂</div><p class="cover-eyebrow">CATENA · 纂 / AUREA</p><h1 class="cover-title">${escapeHtml(
    project.report.title
  )}</h1>${project.report.subtitle ? `<p class="cover-subtitle">${escapeHtml(project.report.subtitle)}</p>` : ''}<p class="cover-lead">${escapeHtml(project.report.intro)}</p><div class="cover-meta"><span>№ 001</span>${project.report.author ? `<span>${escapeHtml(project.report.author)}</span>` : ''}<span>RESEARCH EDITION</span><span>${editionLine}</span></div><div class="chain" aria-hidden="true"><span></span><i></i><i></i><span></span></div></header>${toc}${sectionsHtml}<footer class="colophon"><span>由 Catena 编纂 · 纂</span><span>${editionLine} · 离线独立阅读</span></footer></main></body></html>`;
}
import {figureNotes} from './researchFigure';
