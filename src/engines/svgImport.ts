import { newDrawing, type Anchor, type Drawing, type Point } from './drawings';

interface SubPath { points: Anchor[]; closed: boolean }
interface Gradient { type: 'linear' | 'radial'; from: string; to: string; angle: number }
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function parseNumber(value: string | null, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function arcPoints(x1: number, y1: number, rx: number, ry: number, rotation: number,
  large: number, sweep: number, x2: number, y2: number, steps = 18): Array<[number, number]> {
  if (!rx || !ry) return [[x2, y2]];
  const phi = rotation * Math.PI / 180;
  const cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) { const scale = Math.sqrt(lambda); rx *= scale; ry *= scale; }
  const sign = large === sweep ? -1 : 1;
  const numerator = Math.max(0, (rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p));
  const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coefficient = sign * Math.sqrt(denominator ? numerator / denominator : 0);
  const cxp = coefficient * rx * y1p / ry;
  const cyp = -coefficient * ry * x1p / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const length = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const value = length ? Math.acos(Math.max(-1, Math.min(1, dot / length))) : 0;
    return ux * vy - uy * vx < 0 ? -value : value;
  };
  const start = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  const extent = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  const delta = !sweep && extent > 0 ? extent - Math.PI * 2 : sweep && extent < 0 ? extent + Math.PI * 2 : extent;
  const output: Array<[number, number]> = [];
  for (let index = 1; index <= steps; index += 1) {
    const theta = start + delta * index / steps;
    output.push([
      cx + rx * Math.cos(theta) * cos - ry * Math.sin(theta) * sin,
      cy + rx * Math.cos(theta) * sin + ry * Math.sin(theta) * cos
    ]);
  }
  return output;
}

/** Parses SVG path data into absolute cubic anchors (subpaths preserved). */
export function parsePathData(source: string): SubPath[] {
  const tokens = source.match(/[MmZzLlHhVvCcSsQqTtAa]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  let index = 0, command = '';
  let current: Point = { x: 0, y: 0 };
  let start: Point = { x: 0, y: 0 };
  let previousC2: Point | null = null;
  const subpaths: SubPath[] = [];
  let subpath: SubPath | null = null;
  const ensure = () => {
    if (!subpath) { subpath = { points: [], closed: false }; subpaths.push(subpath); }
    return subpath;
  };
  const add = (x: number, y: number, dx = 0, dy = 0, ix = 0, iy = 0) => {
    ensure().points.push({ x, y, dx, dy, ix, iy });
    current = { x, y };
  };
  const number = () => Number(tokens[index++]);
  while (index < tokens.length) {
    const token = tokens[index];
    if (/[MmZzLlHhVvCcSsQqTtAa]/.test(token)) { command = token; index += 1; }
    const relative = command === command.toLowerCase();
    const ox = relative ? current.x : 0, oy = relative ? current.y : 0;
    switch (command.toUpperCase()) {
      case 'M': {
        const x = number() + ox, y = number() + oy;
        subpath = { points: [], closed: false }; subpaths.push(subpath);
        add(x, y); start = { x, y }; command = relative ? 'l' : 'L'; previousC2 = null;
        break;
      }
      case 'L': add(number() + ox, number() + oy); previousC2 = null; break;
      case 'H': add(number() + ox, current.y); previousC2 = null; break;
      case 'V': add(current.x, number() + oy); previousC2 = null; break;
      case 'C': {
        const c1 = { x: number() + ox, y: number() + oy };
        const c2 = { x: number() + ox, y: number() + oy };
        const end = { x: number() + ox, y: number() + oy };
        const last = ensure().points.at(-1);
        if (last) { last.dx = c1.x - last.x; last.dy = c1.y - last.y; }
        add(end.x, end.y, 0, 0, c2.x - end.x, c2.y - end.y);
        previousC2 = c2; break;
      }
      case 'S': {
        const c1 = previousC2 ? { x: 2 * current.x - previousC2.x, y: 2 * current.y - previousC2.y } : current;
        const c2 = { x: number() + ox, y: number() + oy };
        const end = { x: number() + ox, y: number() + oy };
        const last = ensure().points.at(-1);
        if (last) { last.dx = c1.x - last.x; last.dy = c1.y - last.y; }
        add(end.x, end.y, 0, 0, c2.x - end.x, c2.y - end.y);
        previousC2 = c2; break;
      }
      case 'Q': {
        const q = { x: number() + ox, y: number() + oy };
        const end = { x: number() + ox, y: number() + oy };
        const last = ensure().points.at(-1);
        if (last) { last.dx = 2 / 3 * (q.x - last.x); last.dy = 2 / 3 * (q.y - last.y); }
        add(end.x, end.y, 0, 0, 2 / 3 * (q.x - end.x), 2 / 3 * (q.y - end.y));
        previousC2 = { x: 2 * end.x - q.x, y: 2 * end.y - q.y }; break;
      }
      case 'T': {
        const q: Point = previousC2 ? { x: 2 * current.x - previousC2.x, y: 2 * current.y - previousC2.y } : { ...current };
        const end = { x: number() + ox, y: number() + oy };
        const last = ensure().points.at(-1);
        if (last) { last.dx = 2 / 3 * (q.x - last.x); last.dy = 2 / 3 * (q.y - last.y); }
        add(end.x, end.y, 0, 0, 2 / 3 * (q.x - end.x), 2 / 3 * (q.y - end.y));
        previousC2 = q; break;
      }
      case 'A': {
        const rx = number(), ry = number(), rotation = number(), large = number(), sweep = number();
        const end = { x: number() + ox, y: number() + oy };
        for (const point of arcPoints(current.x, current.y, rx, ry, rotation, large, sweep, end.x, end.y)) add(point[0], point[1]);
        previousC2 = null; break;
      }
      case 'Z': {
        if (subpath) subpath.closed = true;
        current = { ...start }; subpath = null; previousC2 = null;
        break;
      }
      default: index += 1;
    }
  }
  return subpaths.filter((item) => item.points.length > 1);
}

function gradientMap(doc: Document): Map<string, Gradient> {
  const map = new Map<string, Gradient>();
  for (const node of Array.from(doc.querySelectorAll('linearGradient,radialGradient'))) {
    const stops = Array.from(node.querySelectorAll('stop')).map((stop) => {
      const style = stop.getAttribute('style') ?? '';
      const color = stop.getAttribute('stop-color') ?? /stop-color:\s*([^;]+)/.exec(style)?.[1] ?? '#1f1b16';
      return color.trim();
    });
    if (!stops.length) continue;
    const x1 = parseNumber(node.getAttribute('x1'), 0), y1 = parseNumber(node.getAttribute('y1'), 0);
    const x2 = parseNumber(node.getAttribute('x2'), 100), y2 = parseNumber(node.getAttribute('y2'), 0);
    map.set(node.id, {
      type: node.tagName === 'radialGradient' ? 'radial' : 'linear',
      from: stops[0], to: stops.at(-1) ?? stops[0],
      angle: Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI
    });
  }
  return map;
}

const paint = (value: string | null) => !value || value === 'none' ? null : value;
const hex = (value: string | null, fallback: string) => {
  if (!value) return fallback;
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(value)) return ('#' + value.slice(1).split('').map((c) => c + c).join('')).toLowerCase();
  if (/^rgb\(/i.test(value)) {
    const numbers = value.match(/\d+/g)?.slice(0, 3).map(Number) ?? [];
    if (numbers.length === 3) return '#' + numbers.map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')).join('');
  }
  return fallback;
};

export interface SvgImportOptions { origin: Point; maxWidth?: number }
export function parseSvgDrawings(source: string, options: SvgImportOptions): Drawing[] {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (doc.querySelector('parsererror')) throw new Error('SVG 解析失败');
  const gradients = gradientMap(doc);
  interface Raw { kind: Drawing['kind']; x: number; y: number; w: number; h: number; points?: Anchor[]; subpaths?: Anchor[][]; closed?: boolean; radii?: [number, number, number, number]; fill: string; fillType?: Drawing['fillType']; from?: string; to?: string; angle?: number; stroke: string; weight: number; dashed: boolean }
  const raw: Raw[] = [];
  for (const element of Array.from(doc.querySelectorAll('path,rect,circle,ellipse'))) {
    if (element.closest('defs')) continue;
    const style = element.getAttribute('style') ?? '';
    const read = (name: string) => element.getAttribute(name) ?? new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`).exec(style)?.[1]?.trim() ?? null;
    const fillValue = paint(read('fill'));
    const strokeValue = paint(read('stroke'));
    const weight = parseNumber(read('stroke-width'), 1);
    const gradient = fillValue?.startsWith('url(#') ? gradients.get(fillValue.slice(5, -1)) : undefined;
    const fill = gradient?.from ?? hex(fillValue, '#1f1b16');
    const stroke = hex(strokeValue, '#45463e');
    const base = {
      fill, stroke, weight: strokeValue ? Math.max(0, weight) : 0,
      dashed: Boolean(read('stroke-dasharray')),
      fillType: gradient?.type, from: gradient?.from, to: gradient?.to, angle: gradient?.angle ?? 0
    };
    const tag = element.tagName;
    if (tag === 'path') {
      const subpaths = parsePathData(element.getAttribute('d') ?? '');
      if (!subpaths.length) continue;
      const all = subpaths.flatMap((subpath) => subpath.points);
      const minX = Math.min(...all.map((point) => point.x)), maxX = Math.max(...all.map((point) => point.x));
      const minY = Math.min(...all.map((point) => point.y)), maxY = Math.max(...all.map((point) => point.y));
      raw.push({ ...base, kind: 'path', x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY),
        points: subpaths[0].points, subpaths: subpaths.slice(1).map((subpath) => subpath.points),
        closed: subpaths[0].closed });
    } else if (tag === 'rect') {
      const x = parseNumber(element.getAttribute('x')), y = parseNumber(element.getAttribute('y'));
      const w = parseNumber(element.getAttribute('width'), 1), h = parseNumber(element.getAttribute('height'), 1);
      const rx = Math.min(parseNumber(element.getAttribute('rx'), 0), Math.min(w, h) / 2);
      raw.push({ ...base, kind: 'rect', x, y, w: Math.max(1, w), h: Math.max(1, h),
        radii: rx ? [rx, rx, rx, rx] : undefined });
    } else {
      const cx = parseNumber(element.getAttribute('cx')), cy = parseNumber(element.getAttribute('cy'));
      const rx = parseNumber(element.getAttribute('rx'), parseNumber(element.getAttribute('r'), 1));
      const ry = parseNumber(element.getAttribute('ry'), parseNumber(element.getAttribute('r'), 1));
      raw.push({ ...base, kind: 'ellipse', x: cx - rx, y: cy - ry, w: Math.max(1, rx * 2), h: Math.max(1, ry * 2) });
    }
  }
  if (!raw.length) throw new Error('SVG 里没有可编辑的 path/rect/ellipse');
  const minX = Math.min(...raw.map((item) => item.x)), minY = Math.min(...raw.map((item) => item.y));
  const maxX = Math.max(...raw.map((item) => item.x + item.w));
  const scale = Math.min(1, (options.maxWidth ?? 240) / Math.max(1, maxX - minX));
  return raw.map((item, index) => {
    const drawing = newDrawing(item.kind, { x: options.origin.x + (item.x - minX) * scale, y: options.origin.y + (item.y - minY) * scale });
    drawing.name = `导入 ${index + 1}`;
    drawing.w = item.w * scale; drawing.h = item.h * scale;
    drawing.fill = item.fill; drawing.stroke = item.stroke; drawing.weight = item.weight * scale;
    drawing.dashed = item.dashed;
    if (item.fillType) {
      drawing.fillType = item.fillType;
      drawing.gradientFrom = item.from; drawing.gradientTo = item.to; drawing.gradientAngle = item.angle;
    }
    if (item.radii) drawing.radii = item.radii.map((radius) => radius * scale) as [number, number, number, number];
    if (item.points && item.w > 0 && item.h > 0) {
      const normalise = (loop: Anchor[]) => loop.map((point) => ({
        ...point,
        x: clamp((point.x - item.x) / item.w) * 100, y: clamp((point.y - item.y) / item.h) * 100,
        dx: point.dx / item.w * 100, dy: point.dy / item.h * 100,
        ix: point.ix === undefined ? undefined : point.ix / item.w * 100,
        iy: point.iy === undefined ? undefined : point.iy / item.h * 100
      }));
      drawing.points = normalise(item.points);
      drawing.subpaths = item.subpaths?.map(normalise);
      drawing.closed = Boolean(item.closed);
    }
    return drawing;
  });
}
