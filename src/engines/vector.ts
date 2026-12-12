import type { Anchor, Drawing } from './drawings';

/**
 * Vector helpers for research-figure paths. Anchors stay in 0–100 local
 * coordinates; handles are expressed in the same units relative to the anchor.
 * `ix/iy` is the incoming handle; when absent it mirrors `dx/dy`, so older
 * projects keep the symmetric behaviour they were drawn with.
 */
export const KAPPA = 0.5522847498;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpPoint = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) =>
  ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });

export function outHandle(anchor: Anchor) {
  return { x: anchor.dx, y: anchor.dy };
}
export function inHandle(anchor: Anchor) {
  return { x: anchor.ix ?? -anchor.dx, y: anchor.iy ?? -anchor.dy };
}
export function isSmooth(anchor: Anchor) {
  const inH = inHandle(anchor);
  return Math.abs(anchor.dx + inH.x) < 0.01 && Math.abs(anchor.dy + inH.y) < 0.01 &&
    (Math.abs(anchor.dx) > 0.01 || Math.abs(anchor.dy) > 0.01);
}

const pixel = (anchor: Anchor, d: Drawing) => ({
  x: anchor.x * d.w / 100,
  y: anchor.y * d.h / 100,
  out: { x: anchor.dx * d.w / 100, y: anchor.dy * d.h / 100 },
  in: { x: inHandle(anchor).x * d.w / 100, y: inHandle(anchor).y * d.h / 100 }
});

export function shapeToPath(d: Drawing): Drawing {
  if (d.kind === 'path') return d;
  if (d.kind === 'rect') {
    return {
      ...d, kind: 'path', closed: true,
      points: [{ x: 0, y: 0, dx: 0, dy: 0 }, { x: 100, y: 0, dx: 0, dy: 0 },
        { x: 100, y: 100, dx: 0, dy: 0 }, { x: 0, y: 100, dx: 0, dy: 0 }]
    };
  }
  if (d.kind === 'ellipse') {
    const kx = KAPPA * 50, ky = KAPPA * 50;
    return {
      ...d, kind: 'path', closed: true, points: [
        { x: 50, y: 0, dx: kx, dy: 0, ix: -kx, iy: 0 },
        { x: 100, y: 50, dx: 0, dy: ky, ix: 0, iy: -ky },
        { x: 50, y: 100, dx: -kx, dy: 0, ix: kx, iy: 0 },
        { x: 0, y: 50, dx: 0, dy: -ky, ix: 0, iy: ky }
      ]
    };
  }
  if (d.kind === 'line' || d.kind === 'arrow') {
    const points = d.points.length
      ? d.points
      : [{ x: 0, y: 50, dx: 0, dy: 0 }, { x: 100, y: 50, dx: 0, dy: 0 }];
    return { ...d, kind: 'path', closed: false, points };
  }
  return d;
}

export function moveAnchors(d: Drawing, indexes: number[], delta: { x: number; y: number }): Drawing {
  const moving = new Set(indexes);
  return {
    ...d,
    points: d.points.map((anchor, index) => moving.has(index)
      ? { ...anchor, x: anchor.x + delta.x, y: anchor.y + delta.y, binding: undefined }
      : anchor)
  };
}

export function smoothAnchor(d: Drawing, index: number): Drawing {
  const points = d.points;
  if (points.length < 2) return d;
  const prev = points[(index - 1 + points.length) % points.length];
  const current = points[index];
  const next = points[(index + 1) % points.length];
  const a = pixel(current, d), p = pixel(prev, d), n = pixel(next, d);
  const dir = { x: n.x - p.x, y: n.y - p.y };
  const length = Math.hypot(dir.x, dir.y);
  if (length < 0.01) return d;
  const span = Math.min(Math.hypot(a.x - p.x, a.y - p.y), Math.hypot(n.x - a.x, n.y - a.y));
  const radius = Math.max(2, span * 0.28);
  const unit = { x: dir.x / length, y: dir.y / length };
  return {
    ...d,
    points: points.map((anchor, i) => i !== index ? anchor : {
      ...anchor,
      dx: unit.x * radius * 100 / d.w,
      dy: unit.y * radius * 100 / d.h,
      ix: -unit.x * radius * 100 / d.w,
      iy: -unit.y * radius * 100 / d.h
    })
  };
}

export function cornerAnchor(d: Drawing, index: number): Drawing {
  return {
    ...d,
    points: d.points.map((anchor, i) => i === index ? { ...anchor, dx: 0, dy: 0, ix: 0, iy: 0 } : anchor)
  };
}

/** Split the cubic a→b at t, preserving the curve exactly. */
export function insertAnchor(d: Drawing, index: number, t: number): Drawing {
  const a = d.points[index];
  const b = d.points[(index + 1) % d.points.length];
  if (!a || !b) return d;
  const pa = pixel(a, d), pb = pixel(b, d);
  const c1 = { x: pa.x + pa.out.x, y: pa.y + pa.out.y };
  const c2 = { x: pb.x + pb.in.x, y: pb.y + pb.in.y };
  const p01 = lerpPoint(pa, c1, t), p12 = lerpPoint(c1, c2, t), p23 = lerpPoint(c2, pb, t);
  const p012 = lerpPoint(p01, p12, t), p123 = lerpPoint(p12, p23, t);
  const mid = lerpPoint(p012, p123, t);
  const midAnchor: Anchor = {
    x: mid.x * 100 / d.w, y: mid.y * 100 / d.h,
    dx: (p123.x - mid.x) * 100 / d.w, dy: (p123.y - mid.y) * 100 / d.h,
    ix: (p012.x - mid.x) * 100 / d.w, iy: (p012.y - mid.y) * 100 / d.h
  };
  const points = d.points.map((anchor, i) => {
    if (i === index) return { ...anchor, dx: (p01.x - pa.x) * 100 / d.w, dy: (p01.y - pa.y) * 100 / d.h };
    if (i === (index + 1) % d.points.length) return { ...anchor, ix: (p23.x - pb.x) * 100 / d.w, iy: (p23.y - pb.y) * 100 / d.h };
    return anchor;
  });
  points.splice(index + 1, 0, midAnchor);
  if (d.pressures && d.pressures.length === d.points.length) {
    const pressures = [...d.pressures];
    pressures.splice(index + 1, 0, (pressures[index] + pressures[(index + 1) % pressures.length]) / 2);
    return { ...d, points, pressures };
  }
  return { ...d, points };
}

export function nearestSegment(d: Drawing, point: { x: number; y: number }) {
  const count = d.closed ? d.points.length : d.points.length - 1;
  let best = { index: 0, t: 0, distance: Number.POSITIVE_INFINITY };
  for (let index = 0; index < count; index += 1) {
    const a = d.points[index], b = d.points[(index + 1) % d.points.length];
    const pa = pixel(a, d), pb = pixel(b, d);
    const c1 = { x: pa.x + pa.out.x, y: pa.y + pa.out.y };
    const c2 = { x: pb.x + pb.in.x, y: pb.y + pb.in.y };
    for (let step = 1; step < 32; step += 1) {
      const t = step / 32;
      const p = lerpPoint(lerpPoint(lerpPoint(pa, c1, t), lerpPoint(c1, c2, t), t),
        lerpPoint(lerpPoint(c1, c2, t), lerpPoint(c2, pb, t), t), t);
      const distance = Math.hypot(p.x - point.x, p.y - point.y);
      if (distance < best.distance) best = { index, t, distance };
    }
  }
  return best;
}

export function removeAnchors(d: Drawing, indexes: number[]): Drawing {
  const minimum = d.closed ? 3 : 2;
  const remove = new Set(indexes);
  if (d.points.length - remove.size < minimum) return d;
  const points = d.points.filter((_, index) => !remove.has(index));
  const pressures = d.pressures && d.pressures.length === d.points.length
    ? d.pressures.filter((_, index) => !remove.has(index))
    : undefined;
  return { ...d, points, pressures };
}

/** Filled variable-width outline for stylus pressure. Returns one compound path. */
export function pressurePathData(points: Anchor[], pressures: number[], weight: number, steps = 10): string {
  if (points.length < 2 || pressures.length !== points.length || weight <= 0) return '';
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const rings: string[] = [];
  const count = points.length - 1;
  for (let index = 0; index <= count; index += 1) {
    const a = points[index], b = points[(index + 1) % points.length];
    const p0 = { x: a.x, y: a.y };
    const c1 = { x: a.x + a.dx, y: a.y + a.dy };
    const c2 = { x: b.x + (b.ix ?? -b.dx), y: b.y + (b.iy ?? -b.dy) };
    const p1 = { x: b.x, y: b.y };
    const left: Array<[number, number]> = [], right: Array<[number, number]> = [];
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const mt = 1 - t;
      const x = mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p1.x;
      const y = mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p1.y;
      const dx = 3 * mt * mt * (c1.x - p0.x) + 6 * mt * t * (c2.x - c1.x) + 3 * t * t * (p1.x - c2.x);
      const dy = 3 * mt * mt * (c1.y - p0.y) + 6 * mt * t * (c2.y - c1.y) + 3 * t * t * (p1.y - c2.y);
      const length = Math.hypot(dx, dy) || 1;
      const half = weight * lerp(pressures[index], pressures[(index + 1) % points.length], t) / 2;
      left.push([x - dy / length * half, y + dx / length * half]);
      right.push([x + dy / length * half, y - dx / length * half]);
    }
    const ring = [...left, ...right.reverse()];
    rings.push(`M ${ring.map(([x, y]) => `${x} ${y}`).join(' L ')} Z`);
    const cap = weight * pressures[index] / 2;
    if (cap > 0) {
      const circle = Array.from({ length: 12 }, (_, step) => {
        const angle = step / 12 * Math.PI * 2;
        return `${a.x + Math.cos(angle) * cap} ${a.y + Math.sin(angle) * cap}`;
      });
      rings.push(`M ${circle.join(' L ')} Z`);
    }
  }
  return rings.join(' ');
}
