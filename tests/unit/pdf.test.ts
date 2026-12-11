import { describe, expect, it } from 'vitest';
import { buildImagePdf } from '../../src/engines/pdf';

describe('image PDF writer', () => {
  it('writes a valid catalog, one page per image and a matching xref', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = buildImagePdf([
      { jpeg, width: 1588, height: 2246 },
      { jpeg, width: 1588, height: 2246 }
    ]);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Type /Catalog');
    expect(text).toContain('/Count 2');
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(2);
    expect(text.match(/\/Subtype \/Image/g)).toHaveLength(2);
    expect(text).toMatch(/startxref\n\d+\n%%EOF/);
    const xrefAt = text.lastIndexOf('\nxref\n') + 1;
    const startxref = Number(text.slice(text.indexOf('startxref') + 9).trim().split('\n')[0]);
    expect(startxref).toBe(xrefAt);
  });
});
