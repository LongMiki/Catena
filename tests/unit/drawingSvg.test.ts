import { describe, expect, it } from 'vitest';
import type { Drawing } from '../../src/engines/drawings';
import { staticSvg } from '../../src/engines/drawings';
import { drawingsToSvg } from '../../src/engines/drawingSvg';
import { parsePathData } from '../../src/engines/svgImport';

const base = (): Drawing => ({
  id: 'svg-1', kind: 'path', name: 'svg', x: 10, y: 20, w: 100, h: 60, rotation: 0,
  fill: '#efe4c9', stroke: '#45463e', weight: 2, opacity: 1, radius: 0, dashed: false,
  text: '', fontSize: 12, bold: false, align: 'start', closed: true, svg: '',
  points: [{ x: 0, y: 0, dx: 0, dy: 0 }, { x: 100, y: 0, dx: 0, dy: 0 },
    { x: 100, y: 100, dx: 0, dy: 0 }, { x: 0, y: 100, dx: 0, dy: 0 }],
  subpaths: [[{ x: 25, y: 25, dx: 0, dy: 0 }, { x: 75, y: 25, dx: 0, dy: 0 },
    { x: 75, y: 75, dx: 0, dy: 0 }, { x: 25, y: 75, dx: 0, dy: 0 }]],
  fillType: 'linear', gradientFrom: '#ff0000', gradientTo: '#0000ff', gradientAngle: 45
});

describe('drawing SVG export', () => {
  it('keeps gradients, compound rings and transforms', () => {
    const svg = drawingsToSvg([base()]);
    expect(svg).toContain('<linearGradient');
    expect(svg).toContain('url(#grad-svg-1)');
    expect(svg).toContain('fill-rule="evenodd"');
    expect((svg.match(/M /g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(svg).toContain('translate(10 20)');
  });

  it('renders per-corner radii and ellipse arcs as paths', () => {
    const rect = { ...base(), kind: 'rect' as const, points: [], subpaths: [], radii: [8, 0, 4, 0] as [number, number, number, number] };
    const ellipse = { ...base(), id: 'e1', kind: 'ellipse' as const, points: [], subpaths: [], arcStart: 30, arcEnd: 200 };
    const svg = drawingsToSvg([rect, ellipse]);
    expect(svg).toContain('A 8 8');
    expect((svg.match(/ A /g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('accepts local gradient references when importing an SVG', () => {
    const source = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/></svg>';
    const safe = staticSvg(source);
    expect(safe).toContain('linearGradient');
    expect(safe).toContain('url(#g)');
  });

  it('rejects external url references', () => {
    const source = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="url(https://evil.test/x.svg)"/></svg>';
    const safe = staticSvg(source);
    expect(safe).not.toContain('evil.test');
  });

  it('keeps imported gradients through the publish-safe staticSvg gate', () => {
    const gradient = '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient></defs><path d="M0 0 H10 V10 Z" fill="url(#g)"/></svg>';
    const safe = staticSvg(gradient);
    expect(safe).toContain('linearGradient');
    expect(safe).toContain('url(#g)');
    const hostile = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10"/></svg>';
    expect(() => staticSvg(hostile)).toThrow(/不支持/);
  });

  it('parses cubic, quadratic and compound SVG paths into anchors', () => {
    const cubic = parsePathData('M0 0 L10 0 C 12 0 14 2 14 6 Z');
    expect(cubic).toHaveLength(1);
    expect(cubic[0].closed).toBe(true);
    expect(cubic[0].points).toHaveLength(3);
    expect(cubic[0].points[1].dx).not.toBe(0);
    const compound = parsePathData('M0 0 H10 V10 H0 Z M2 2 H4 V4 H2 Z');
    expect(compound).toHaveLength(2);
    expect(compound.every((path) => path.closed)).toBe(true);
    const quad = parsePathData('M0 0 Q 5 10 10 0');
    expect(quad[0].points).toHaveLength(2);
    expect(quad[0].points[1].ix).not.toBe(0);
  });
});
