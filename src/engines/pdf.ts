/**
 * Minimal image-only PDF writer. Each page embeds one JPEG at A4 size, so the
 * output needs no font embedding and keeps Chinese typography exactly as
 * rendered. Text is rasterised; that is the honest trade-off for offline PDF.
 */
export interface PdfImagePage {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;

export function buildImagePdf(pages: PdfImagePage[]): Uint8Array {
  if (!pages.length) throw new Error('PDF 至少需要一页');
  const chunks: Uint8Array[] = [];
  let length = 0;
  const encoder = new TextEncoder();
  const push = (data: Uint8Array | string) => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const offsets: number[] = [];
  const startObject = (number: number) => {
    offsets[number] = length;
    push(`${number} 0 obj\n`);
  };
  const endObject = () => push('\nendobj\n');

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  startObject(1); push('<< /Type /Catalog /Pages 2 0 R >>'); endObject();

  const kids = pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ');
  startObject(2); push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`); endObject();

  pages.forEach((page, index) => {
    const pageObject = 3 + index * 3;
    const contentObject = pageObject + 1;
    const imageObject = pageObject + 2;

    startObject(pageObject);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /XObject << /Im0 ${imageObject} 0 R >> >> /Contents ${contentObject} 0 R >>`);
    endObject();

    const content = `q\n${PAGE_W} 0 0 ${PAGE_H} 0 0 cm\n/Im0 Do\nQ\n`;
    startObject(contentObject);
    push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
    endObject();

    startObject(imageObject);
    push(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`);
    push(page.jpeg);
    push('\nendstream');
    endObject();
  });

  const xref = length;
  push(`xref\n0 ${pages.length * 3 + 3}\n0000000000 65535 f \n`);
  for (let number = 1; number <= pages.length * 3 + 2; number += 1) {
    push(`${String(offsets[number]).padStart(10, '0')} 00000 n \n`);
  }
  push(`trailer\n<< /Size ${pages.length * 3 + 3} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const output = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) { output.set(chunk, at); at += chunk.length; }
  return output;
}
