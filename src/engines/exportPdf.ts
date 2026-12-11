import { toJpeg } from 'html-to-image';
import { buildImagePdf, type PdfImagePage } from './pdf';

const PAGE_W = 794;   // A4 @96dpi
const PAGE_H = 1123;
const MARGIN = 68;
const FOOTER = 46;
const CONTENT_MAX = PAGE_H - MARGIN * 2 - FOOTER;

const PAGE_CSS = `
  body > main { display: none !important; }
  #catena-pdf-root { position: absolute; left: 0; top: 0; background: #fffdf8; }
  .pdf-page {
    width: ${PAGE_W}px; height: ${PAGE_H}px; padding: ${MARGIN}px ${MARGIN}px ${MARGIN + FOOTER}px;
    box-sizing: border-box; background: #fffdf8; position: relative; overflow: hidden;
  }
  .pdf-page .pdf-content { position: relative; }
  .pdf-page .pdf-foot {
    position: absolute; left: ${MARGIN}px; right: ${MARGIN}px; bottom: 30px;
    display: flex; justify-content: space-between; gap: 12px;
    border-top: 1px solid #d9c3b7; padding-top: 7px;
    color: #6b5d4a; font: 9px/1.4 "Courier New", monospace; letter-spacing: .1em;
  }
  .pdf-page .cover { margin: 0; border: 0; padding: 0; background: transparent; box-shadow: none; }
  .pdf-page .cover-seal { margin-top: 8px; }
  .pdf-page .cover-title { margin-top: 12px; }
  .pdf-page .cover-lead { max-width: 44em; }
  .pdf-page .cover-meta { margin-top: 26px; }
  .pdf-page .chain { margin-top: 24px; }
  .pdf-page .toc { margin: 0; padding: 0; border: 0; background: transparent; }
  .pdf-page .toc ol { gap: 10px; }
  .pdf-page .toc a { font-size: 14px; }
  .pdf-page .chapter { margin: 0; }
  .pdf-page .chapter-head { margin-bottom: 18px; }
  .pdf-page .chapter-head h2 { font-size: 26px; }
  .pdf-page .reportblock { margin-top: 14px; }
  .pdf-page .reportblock:first-of-type { margin-top: 0; }
  .pdf-page .reportblock:first-of-type { border-top: 0; }
  .pdf-page .colophon { margin-top: 24px; }
`;

interface PageBox {
  page: HTMLElement;
  content: HTMLElement;
}

function download(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: 'application/pdf' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function decodeJpeg(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Paginates a frozen/preview publication into A4 pages, then rasterises each page. */
export async function exportPublicationPdf(html: string, filename: string,
  onStatus?: (message: string) => void): Promise<void> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-20000px;top:0;width:794px;height:1123px;border:0;opacity:0;pointer-events:none';
  document.body.appendChild(frame);
  try {
    frame.srcdoc = html.replace('</head>', `<style>${PAGE_CSS}</style></head>`);
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('PDF 排版超时')), 15_000);
      frame.onload = () => { window.clearTimeout(timer); resolve(); };
    });
    const doc = frame.contentDocument;
    if (!doc) throw new Error('PDF 排版失败：无法读取页面');
    await doc.fonts?.ready;

    const main = doc.querySelector('main');
    if (!main) throw new Error('PDF 排版失败：发布内容为空');
    const root = doc.createElement('div');
    root.id = 'catena-pdf-root';
    doc.body.appendChild(root);

    const pages: PageBox[] = [];
    const newPage = (): PageBox => {
      const page = doc.createElement('div');
      page.className = 'pdf-page';
      const content = doc.createElement('div');
      content.className = 'pdf-content';
      page.appendChild(content);
      root.appendChild(page);
      const box = { page, content };
      pages.push(box);
      return box;
    };
    const fits = (content: HTMLElement) => content.scrollHeight <= CONTENT_MAX;

    const cover = main.querySelector('.cover');
    const toc = main.querySelector('.toc');
    const chapters = [...main.querySelectorAll('.chapter')];
    const colophon = main.querySelector('.colophon');

    if (cover) {
      newPage().content.appendChild(cover.cloneNode(true));
      if (toc) newPage().content.appendChild(toc.cloneNode(true));
      for (const chapter of chapters) {
        const heading = chapter.querySelector('.chapter-head');
        const blocks = [...chapter.querySelectorAll('.reportblock')];
        let box = newPage();
        let headingClone: HTMLElement | null = null;
        if (heading) {
          headingClone = heading.cloneNode(true) as HTMLElement;
          box.content.appendChild(headingClone);
        }
        if (!blocks.length) {
          const empty = chapter.querySelector('.empty');
          if (empty) box.content.appendChild(empty.cloneNode(true));
        }
        for (const block of blocks) {
          const clone = block.cloneNode(true) as HTMLElement;
          box.content.appendChild(clone);
          if (fits(box.content)) continue;
          box.content.removeChild(clone);
          const onlyHeading = headingClone && box.content.children.length === 1 &&
            box.content.firstElementChild === headingClone;
          box = newPage();
          if (onlyHeading && headingClone) box.content.appendChild(headingClone);
          box.content.appendChild(clone);
        }
      }
    } else {
      // Older releases have no cover/chapter wrappers: flow the children.
      let box = newPage();
      for (const child of [...main.children]) {
        const clone = child.cloneNode(true) as HTMLElement;
        box.content.appendChild(clone);
        if (fits(box.content)) continue;
        box.content.removeChild(clone);
        box = newPage();
        box.content.appendChild(clone);
      }
    }

    if (colophon) {
      const clone = colophon.cloneNode(true) as HTMLElement;
      const last = pages[pages.length - 1];
      last.content.appendChild(clone);
      if (!fits(last.content)) {
        last.content.removeChild(clone);
        newPage().content.appendChild(clone);
      }
    }
    if (!pages.length) throw new Error('PDF 排版失败：没有可导出的页面');

    pages.forEach((box, index) => {
      const foot = doc.createElement('div');
      foot.className = 'pdf-foot';
      const left = doc.createElement('span');
      left.textContent = 'Catena · 纂';
      const right = doc.createElement('span');
      right.textContent = index === 0 ? '封面' : `第 ${index} / ${pages.length - 1} 页`;
      foot.append(left, right);
      box.page.appendChild(foot);
    });

    const images: PdfImagePage[] = [];
    for (let index = 0; index < pages.length; index += 1) {
      onStatus?.(`正在生成 PDF ${index + 1}/${pages.length}…`);
      const jpeg = await toJpeg(pages[index].page, {
        quality: 0.92,
        pixelRatio: 2,
        backgroundColor: '#fffdf8'
      });
      images.push({ jpeg: decodeJpeg(jpeg), width: PAGE_W * 2, height: PAGE_H * 2 });
    }

    download(buildImagePdf(images), filename);
  } finally {
    frame.remove();
  }
}
