import type { Anchor, Drawing } from './drawings';
import { pathData, staticSvg } from './drawings';
import { pressurePathData } from './vector';

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function roundedRectPath(w: number, h: number, radii: [number, number, number, number]) {
  const [tl, tr, br, bl] = radii.map((radius) => Math.max(0, Math.min(radius, Math.min(w, h) / 2))) as [number, number, number, number];
  return `M ${tl} 0 H ${w - tr} A ${tr} ${tr} 0 0 1 ${w} ${tr} V ${h - br} A ${br} ${br} 0 0 1 ${w - br} ${h} H ${bl} A ${bl} ${bl} 0 0 1 0 ${h - bl} V ${tl} A ${tl} ${tl} 0 0 1 ${tl} 0 Z`;
}

function ellipseArc(d: Drawing, start: number, end: number) {
  const rx = d.w / 2, ry = d.h / 2, cx = rx, cy = ry;
  const a1 = start * Math.PI / 180, a2 = end * Math.PI / 180;
  const sx = cx + rx * Math.cos(a1), sy = cy + ry * Math.sin(a1);
  const ex = cx + rx * Math.cos(a2), ey = cy + ry * Math.sin(a2);
  const large = Math.abs(end - start) > 180 ? 1 : 0, sweep = end > start ? 1 : 0;
  return {
    arc: `M ${sx} ${sy} A ${rx} ${ry} 0 ${large} ${sweep} ${ex} ${ey}`,
    pie: `M ${cx} ${cy} L ${sx} ${sy} A ${rx} ${ry} 0 ${large} ${sweep} ${ex} ${ey} Z`
  };
}

const localAnchors = (loop: Anchor[], d: Drawing) => loop.map((point) => ({
  x: point.x * d.w / 100, y: point.y * d.h / 100,
  dx: point.dx * d.w / 100, dy: point.dy * d.h / 100,
  ix: point.ix === undefined ? undefined : point.ix * d.w / 100,
  iy: point.iy === undefined ? undefined : point.iy * d.h / 100
}));

/** Serialises research figures to a standalone SVG, preserving fills/strokes. */
export function drawingsToSvg(drawings: Drawing[]): string {
  if (!drawings.length) return '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
  const minX = Math.min(...drawings.map((d) => d.x));
  const minY = Math.min(...drawings.map((d) => d.y));
  const maxX = Math.max(...drawings.map((d) => d.x + d.w));
  const maxY = Math.max(...drawings.map((d) => d.y + d.h));
  const width = Math.max(1, maxX - minX), height = Math.max(1, maxY - minY);
  const defs: string[] = [];
  const body: string[] = [];
  for (const d of drawings) {
    const gradientId = `grad-${d.id}`;
    if (d.fillType === 'linear') {
      defs.push(`<linearGradient id="${esc(gradientId)}" gradientTransform="rotate(${d.gradientAngle ?? 0} .5 .5)"><stop offset="0" stop-color="${esc(d.gradientFrom ?? d.fill)}"/><stop offset="1" stop-color="${esc(d.gradientTo ?? d.stroke)}"/></linearGradient>`);
    } else if (d.fillType === 'radial') {
      defs.push(`<radialGradient id="${esc(gradientId)}"><stop offset="0" stop-color="${esc(d.gradientFrom ?? d.fill)}"/><stop offset="1" stop-color="${esc(d.gradientTo ?? d.stroke)}"/></radialGradient>`);
    }
    const fill = d.fillType && d.fillType !== 'solid' ? `url(#${gradientId})` : d.fill;
    const paint = `fill="${esc(fill)}" stroke="${esc(d.stroke)}" stroke-width="${d.weight}"${d.dashed ? ' stroke-dasharray="6 4"' : ''}`;
    const transform = `translate(${d.x} ${d.y}) rotate(${d.rotation} ${d.w / 2} ${d.h / 2})`;
    if (d.kind === 'rect') {
      const shape = d.radii?.some((radius) => radius > 0)
        ? `<path d="${roundedRectPath(d.w, d.h, d.radii)}" ${paint}/>`
        : `<rect width="${d.w}" height="${d.h}" rx="${d.radius}" ${paint}/>`;
      body.push(`<g transform="${transform}">${shape}</g>`);
    } else if (d.kind === 'ellipse') {
      const start = d.arcStart ?? 0, end = d.arcEnd ?? 360;
      if (end - start > 0.1 && Math.abs(end - start) < 359.9) {
        const arc = ellipseArc(d, start, end);
        body.push(`<g transform="${transform}"><path d="${arc.pie}" fill="${esc(fill)}" stroke="none"/><path d="${arc.arc}" fill="none" stroke="${esc(d.stroke)}" stroke-width="${d.weight}"/></g>`);
      } else {
        body.push(`<g transform="${transform}"><ellipse cx="${d.w / 2}" cy="${d.h / 2}" rx="${d.w / 2}" ry="${d.h / 2}" ${paint}/></g>`);
      }
    } else if (d.kind === 'text') {
      body.push(`<g transform="${transform}"><text x="0" y="${d.fontSize}" font-size="${d.fontSize}" fill="${esc(d.stroke)}"${d.bold ? ' font-weight="700"' : ''}>${esc(d.text)}</text></g>`);
    } else if (d.kind === 'svg') {
      body.push(`<g transform="${transform}"><image width="${d.w}" height="${d.h}" href="data:image/svg+xml;charset=utf-8,${encodeURIComponent(staticSvg(d.svg))}"/></g>`);
    } else {
      const points = localAnchors(d.points, d);
      if (d.pressures && d.pressures.length === d.points.length && d.points.length <= 400) {
        const outline = pressurePathData(points, d.pressures, d.weight);
        body.push(`<g transform="${transform}"><path d="${outline}" fill="${esc(d.stroke)}" stroke="none" opacity="${d.opacity}"/></g>`);
      } else {
        const loops = [d.points, ...(d.subpaths ?? [])].map((loop, index) =>
          pathData(localAnchors(loop, d), index === 0 ? d.closed : true));
        body.push(`<g transform="${transform}"><path d="${loops.join(' ')}" fill-rule="evenodd" fill="${d.closed ? esc(fill) : 'none'}" stroke="${esc(d.stroke)}" stroke-width="${d.weight}"${d.dashed ? ' stroke-dasharray="6 4"' : ''}/></g>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body.join('')}</svg>`;
}
