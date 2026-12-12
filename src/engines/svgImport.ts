import polygonClipping from 'polygon-clipping';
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
      angle: Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI +
        (Number(/rotate\(\s*([-+]?\d*\.?\d+)/.exec(node.getAttribute('gradientTransform') ?? '')?.[1]) || 0)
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

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const multiply = (left: Matrix, right: Matrix): Matrix => [
  left[0] * right[0] + left[2] * right[1], left[1] * right[0] + left[3] * right[1],
  left[0] * right[2] + left[2] * right[3], left[1] * right[2] + left[3] * right[3],
  left[0] * right[4] + left[2] * right[5] + left[4], left[1] * right[4] + left[3] * right[5] + left[5]
];
const applyPoint = (matrix: Matrix, x: number, y: number): [number, number] =>
  [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
const applyVector = (matrix: Matrix, x: number, y: number): [number, number] =>
  [matrix[0] * x + matrix[2] * y, matrix[1] * x + matrix[3] * y];
const matrixFor = (value: string | null): Matrix => {
  if (!value) return IDENTITY;
  let result: Matrix = IDENTITY;
  for (const match of value.matchAll(/(matrix|translate|scale|rotate)\(([^)]*)\)/g)) {
    const numbers = (match[2].match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);
    const kind = match[1];
    let next: Matrix = IDENTITY;
    if (kind === 'matrix' && numbers.length >= 6) next = numbers.slice(0, 6) as Matrix;
    if (kind === 'translate') next = [1, 0, 0, 1, numbers[0] ?? 0, numbers[1] ?? 0];
    if (kind === 'scale') next = [numbers[0] ?? 1, 0, 0, numbers[1] ?? numbers[0] ?? 1, 0, 0];
    if (kind === 'rotate') {
      const angle = (numbers[0] ?? 0) * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
      const cx = numbers[1] ?? 0, cy = numbers[2] ?? 0;
      next = multiply(multiply([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
    }
    result = multiply(result, next);
  }
  return result;
};
const elementMatrix = (element: Element): Matrix => {
  const chain: Element[] = [];
  for (let node: Element | null = element; node && node.tagName !== 'svg'; node = node.parentElement) chain.push(node);
  return chain.reverse().reduce((matrix, node) => multiply(matrix, matrixFor(node.getAttribute('transform'))), IDENTITY);
};
const identity = (matrix: Matrix) => matrix.every((value, index) => value === IDENTITY[index]);
const parseStyle = (value: string | null) => {
  const output: Record<string, string> = {};
  for (const part of (value ?? '').split(';')) {
    const colon = part.indexOf(':');
    if (colon > 0) output[part.slice(0, colon).trim()] = part.slice(colon + 1).trim();
  }
  return output;
};
function styleSheet(doc: Document) {
  const map = new Map<string, Record<string, string>>();
  for (const node of Array.from(doc.querySelectorAll('style'))) {
    const text = node.textContent ?? '';
    for (const rule of text.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) {
      map.set(rule[1], { ...(map.get(rule[1]) ?? {}), ...parseStyle(rule[2]) });
    }
  }
  return map;
}
function resolveStyle(element: Element, css: Map<string, Record<string, string>>, inherited: Record<string, string> = {}): Record<string, string> {
  const output = { ...inherited };
  for (const name of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'clip-path']) {
    const value = element.getAttribute(name);
    if (value !== null) output[name] = value;
  }
  for (const name of (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)) {
    Object.assign(output, css.get(name) ?? {});
  }
  Object.assign(output, parseStyle(element.getAttribute('style')));
  return output;
}
function transformedPoints(subpaths: SubPath[], matrix: Matrix): SubPath[] {
  return subpaths.map((subpath) => ({
    closed: subpath.closed,
    points: subpath.points.map((point) => {
      const [x, y] = applyPoint(matrix, point.x, point.y);
      const [dx, dy] = applyVector(matrix, point.dx, point.dy);
      const [ix, iy] = applyVector(matrix, point.ix ?? -point.dx, point.iy ?? -point.dy);
      return { x, y, dx, dy, ix, iy };
    })
  }));
}
function shapePath(x: number, y: number, w: number, h: number): SubPath {
  const corners: Anchor[] = [{ x, y, dx: 0, dy: 0 }, { x: x + w, y, dx: 0, dy: 0 },
    { x: x + w, y: y + h, dx: 0, dy: 0 }, { x, y: y + h, dx: 0, dy: 0 }];
  return { points: corners, closed: true };
}

export interface SvgImportOptions { origin: Point; maxWidth?: number }

type Ring = Array<[number, number]>;
function closedRing(points: Array<[number, number]>): Ring {
  return points.length > 2 && (points[0][0] !== points.at(-1)![0] || points[0][1] !== points.at(-1)![1])
    ? [...points, [...points[0]] as [number, number]] : points;
}
function elementRings(element: Element, matrix: Matrix): Ring[] {
  const tag = element.tagName;
  if (tag === 'path') {
    return parsePathData(element.getAttribute('d') ?? '').map((subpath) => {
      const points = subpath.points.map((point) => applyPoint(matrix, point.x, point.y));
      return closedRing(points);
    });
  }
  if (tag === 'rect') {
    const x = parseNumber(element.getAttribute('x')), y = parseNumber(element.getAttribute('y'));
    const w = parseNumber(element.getAttribute('width'), 1), h = parseNumber(element.getAttribute('height'), 1);
    return [closedRing([[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => applyPoint(matrix, px, py)))];
  }
  const cx = parseNumber(element.getAttribute('cx')), cy = parseNumber(element.getAttribute('cy'));
  const rx = parseNumber(element.getAttribute('rx'), parseNumber(element.getAttribute('r'), 1));
  const ry = parseNumber(element.getAttribute('ry'), parseNumber(element.getAttribute('r'), 1));
  return [closedRing(Array.from({ length: 24 }, (_, index) => {
    const angle = index / 24 * Math.PI * 2;
    return applyPoint(matrix, cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
  }))];
}
function clipMap(doc: Document): Map<string, Ring[]> {
  const map = new Map<string, Ring[]>();
  for (const clip of Array.from(doc.querySelectorAll('clipPath'))) {
    const rings = Array.from(clip.querySelectorAll('path,rect,circle,ellipse')).flatMap((element) =>
      elementRings(element, elementMatrix(element)));
    if (rings.length) map.set(clip.id, rings);
  }
  return map;
}
function rawRing(item: { kind: Drawing['kind']; x: number; y: number; w: number; h: number; points?: Anchor[]; subpaths?: Anchor[][] }): Ring[] {
  if (item.points) {
    return [item.points, ...(item.subpaths ?? [])].map((loop) => closedRing(loop.map((point) => [point.x, point.y] as [number, number])));
  }
  if (item.kind === 'ellipse') {
    return [closedRing(Array.from({ length: 24 }, (_, index) => {
      const angle = index / 24 * Math.PI * 2;
      return [item.x + item.w / 2 + item.w / 2 * Math.cos(angle), item.y + item.h / 2 + item.h / 2 * Math.sin(angle)] as [number, number];
    }))];
  }
  return [closedRing([[item.x, item.y], [item.x + item.w, item.y], [item.x + item.w, item.y + item.h], [item.x, item.y + item.h]])];
}

function assertUsesAcyclic(doc: Document) {
  const byId = new Map(Array.from(doc.querySelectorAll('[id]')).map((node) => [node.id, node]));
  const visiting = new Set<string>(), done = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error('SVG <use> 存在循环引用');
    if (done.has(id)) return;
    visiting.add(id);
    const target = byId.get(id);
    for (const use of Array.from(target?.querySelectorAll('use') ?? [])) {
      const href = use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '';
      if (href.startsWith('#')) visit(href.slice(1));
    }
    visiting.delete(id);
    done.add(id);
  };
  for (const use of Array.from(doc.querySelectorAll('use'))) {
    const href = use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '';
    if (href.startsWith('#')) visit(href.slice(1));
  }
}

function expandUses(doc: Document) {
  assertUsesAcyclic(doc);
  for (let pass = 0; pass < 8; pass += 1) {
    const byId = new Map(Array.from(doc.querySelectorAll('[id]')).map((node) => [node.id, node]));
    const uses = Array.from(doc.querySelectorAll('use'));
    if (!uses.length) return;
    let expanded = false;
    for (const use of uses) {
      const href = use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '';
      const referenced = href.startsWith('#') ? byId.get(href.slice(1)) : undefined;
      if (!referenced || referenced === use || referenced.contains(use)) continue;
      const clone = referenced.cloneNode(true) as Element;
      clone.removeAttribute('id');
      const x = parseNumber(use.getAttribute('x')), y = parseNumber(use.getAttribute('y'));
      if (clone.tagName === 'symbol') {
        const group = doc.createElementNS(clone.namespaceURI, 'g');
        while (clone.firstChild) group.appendChild(clone.firstChild);
        const box = (referenced.getAttribute('viewBox') ?? '').trim().split(/[ ,]+/).map(Number);
        const width = parseNumber(use.getAttribute('width'), parseNumber(referenced.getAttribute('width'), box[2] ?? 0));
        const height = parseNumber(use.getAttribute('height'), parseNumber(referenced.getAttribute('height'), box[3] ?? 0));
        if (box.length === 4 && box[2] > 0 && box[3] > 0 && width > 0 && height > 0) {
          const preserve = referenced.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet';
          const slice = preserve.includes('slice');
          const none = preserve.includes('none');
          const scaleX = width / box[2], scaleY = height / box[3];
          if (none) {
            group.setAttribute('transform', `translate(${x - box[0] * scaleX} ${y - box[1] * scaleY}) scale(${scaleX} ${scaleY})`);
          } else {
            const scale = slice ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);
            const tx = (width - box[2] * scale) / 2 - box[0] * scale;
            const ty = (height - box[3] * scale) / 2 - box[1] * scale;
            group.setAttribute('transform', `translate(${x + tx} ${y + ty}) scale(${scale}) ${use.getAttribute('transform') ?? ''}`);
            if (slice) {
              const clipId = `symbol-clip-${Math.random().toString(36).slice(2)}`;
              const clip = doc.createElementNS(referenced.namespaceURI, 'clipPath');
              clip.setAttribute('id', clipId);
              const rect = doc.createElementNS(referenced.namespaceURI, 'rect');
              rect.setAttribute('x', String(x)); rect.setAttribute('y', String(y));
              rect.setAttribute('width', String(width)); rect.setAttribute('height', String(height));
              clip.appendChild(rect);
              const existingDefs = doc.querySelector('defs');
              const defs = existingDefs ?? doc.createElementNS(referenced.namespaceURI, 'defs');
              if (!existingDefs) doc.documentElement.prepend(defs);
              defs.appendChild(clip);
              for (const child of Array.from(group.querySelectorAll('path,rect,circle,ellipse'))) {
                child.setAttribute('clip-path', `url(#${clipId})`);
              }
            }
          }
        } else {
          group.setAttribute('transform', `translate(${x} ${y}) ${use.getAttribute('transform') ?? ''}`);
        }
        use.replaceWith(group);
        expanded = true;
        continue;
      }
      const transforms = [x || y ? `translate(${x} ${y})` : '', use.getAttribute('transform') ?? '', clone.getAttribute('transform') ?? ''].filter(Boolean).join(' ');
      if (transforms) clone.setAttribute('transform', transforms);
      for (const name of ['fill', 'stroke', 'stroke-width', 'class', 'style', 'opacity']) {
        const value = use.getAttribute(name);
        if (value !== null) clone.setAttribute(name, value);
      }
      use.replaceWith(clone);
      expanded = true;
    }
    if (!expanded) return;
  }
}

export function parseSvgDrawings(source: string, options: SvgImportOptions): Drawing[] {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (doc.querySelector('parsererror')) throw new Error('SVG 解析失败');
  expandUses(doc);
  const gradients = gradientMap(doc);
  const clips = clipMap(doc);
  const css = styleSheet(doc);
  const styleCache = new WeakMap<Element, Record<string, string>>();
  const styleFor = (element: Element): Record<string, string> => {
    const cached = styleCache.get(element);
    if (cached) return cached;
    const parent = element.parentElement && element.parentElement.tagName !== 'svg' ? styleFor(element.parentElement) : {};
    const style = resolveStyle(element, css, parent);
    styleCache.set(element, style);
    return style;
  };
  interface Raw { kind: Drawing['kind']; x: number; y: number; w: number; h: number; points?: Anchor[]; subpaths?: Anchor[][]; closed?: boolean; radii?: [number, number, number, number]; fill: string; fillType?: Drawing['fillType']; from?: string; to?: string; angle?: number; stroke: string; weight: number; dashed: boolean; opacity: number; clip?: string }
  const raw: Raw[] = [];
  const pushPath = (subpaths: SubPath[], base: Omit<Raw, 'kind' | 'x' | 'y' | 'w' | 'h' | 'points' | 'subpaths' | 'closed'>) => {
    if (!subpaths.length) return;
    const all = subpaths.flatMap((subpath) => subpath.points);
    const minX = Math.min(...all.map((point) => point.x)), maxX = Math.max(...all.map((point) => point.x));
    const minY = Math.min(...all.map((point) => point.y)), maxY = Math.max(...all.map((point) => point.y));
    raw.push({ ...base, kind: 'path', x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY),
      points: subpaths[0].points, subpaths: subpaths.slice(1).map((subpath) => subpath.points), closed: subpaths[0].closed });
  };
  for (const element of Array.from(doc.querySelectorAll('path,rect,circle,ellipse'))) {
    if (element.closest('defs')) continue;
    const styles = styleFor(element);
    const read = (name: string) => styles[name] ?? null;
    const fillValue = paint(read('fill'));
    const strokeValue = paint(read('stroke'));
    const weight = parseNumber(read('stroke-width'), 1);
    const gradient = fillValue?.startsWith('url(#') ? gradients.get(fillValue.slice(5, -1)) : undefined;
    const fill = gradient?.from ?? hex(fillValue, '#1f1b16');
    const stroke = hex(strokeValue, '#45463e');
    const base = {
      fill, stroke, weight: strokeValue ? Math.max(0, weight) : 0,
      dashed: Boolean(read('stroke-dasharray')),
      opacity: Math.max(0, Math.min(1, parseNumber(read('opacity'), 1))),
      fillType: gradient?.type, from: gradient?.from, to: gradient?.to, angle: gradient?.angle ?? 0,
      clip: /url\(#([\w-]+)\)/.exec(read('clip-path') ?? '')?.[1]
    };
    const matrix = elementMatrix(element);
    const transformed = !identity(matrix);
    const tag = element.tagName;
    if (tag === 'path') {
      const parsed = parsePathData(element.getAttribute('d') ?? '');
      if (!parsed.length) continue;
      pushPath(transformed ? transformedPoints(parsed, matrix) : parsed, base);
    } else if (tag === 'rect') {
      const x = parseNumber(element.getAttribute('x')), y = parseNumber(element.getAttribute('y'));
      const w = parseNumber(element.getAttribute('width'), 1), h = parseNumber(element.getAttribute('height'), 1);
      const rx = Math.min(parseNumber(element.getAttribute('rx'), 0), Math.min(w, h) / 2);
      if (transformed) pushPath(transformedPoints([shapePath(x, y, w, h)], matrix), base);
      else raw.push({ ...base, kind: 'rect', x, y, w: Math.max(1, w), h: Math.max(1, h),
        radii: rx ? [rx, rx, rx, rx] : undefined });
    } else {
      const cx = parseNumber(element.getAttribute('cx')), cy = parseNumber(element.getAttribute('cy'));
      const rx = parseNumber(element.getAttribute('rx'), parseNumber(element.getAttribute('r'), 1));
      const ry = parseNumber(element.getAttribute('ry'), parseNumber(element.getAttribute('r'), 1));
      if (transformed) {
        const points: Anchor[] = Array.from({ length: 32 }, (_, index) => {
          const angle = index / 32 * Math.PI * 2;
          return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle), dx: 0, dy: 0 };
        });
        pushPath(transformedPoints([{ points, closed: true }], matrix), base);
      } else raw.push({ ...base, kind: 'ellipse', x: cx - rx, y: cy - ry, w: Math.max(1, rx * 2), h: Math.max(1, ry * 2) });
    }
  }
  const clipped: Raw[] = [];
  for (const item of raw) {
    const clipRings = item.clip ? clips.get(item.clip) : undefined;
    if (!clipRings?.length) { clipped.push(item); continue; }
    try {
      const result = polygonClipping.intersection(
        rawRing(item)[0] as never,
        ...clipRings.map((ring) => [ring] as never)
      ) as unknown as number[][][][];
      if (!result.length) continue;
      const rings = result.flatMap((polygon) => polygon);
      const outer = rings[0];
      const all = rings.flat();
      const xs = all.map(([x]) => x), ys = all.map(([, y]) => y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const toAnchors = (ring: number[][]) => closedRing(ring.map(([x, y]) => [x, y] as [number, number]))
        .slice(0, -1).map(([x, y]) => ({ x, y, dx: 0, dy: 0 }));
      clipped.push({ ...item, kind: 'path', x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY),
        points: toAnchors(outer), subpaths: rings.slice(1).map(toAnchors), closed: true, radii: undefined });
    } catch {
      clipped.push(item);
    }
  }
  raw.splice(0, raw.length, ...clipped);
  if (!raw.length) throw new Error('SVG 里没有可编辑的 path/rect/ellipse');
  const minX = Math.min(...raw.map((item) => item.x)), minY = Math.min(...raw.map((item) => item.y));
  const maxX = Math.max(...raw.map((item) => item.x + item.w));
  const scale = Math.min(1, (options.maxWidth ?? 240) / Math.max(1, maxX - minX));
  return raw.map((item, index) => {
    const drawing = newDrawing(item.kind, { x: options.origin.x + (item.x - minX) * scale, y: options.origin.y + (item.y - minY) * scale });
    drawing.name = `导入 ${index + 1}`;
    drawing.w = item.w * scale; drawing.h = item.h * scale;
    drawing.fill = item.fill; drawing.stroke = item.stroke; drawing.weight = item.weight * scale;
    drawing.dashed = item.dashed; drawing.opacity = item.opacity;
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
