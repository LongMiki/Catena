import polygonClipping from 'polygon-clipping';
import type { Drawing } from './drawings';
import { inHandle } from './vector';

/** Closed contours in the drawing's local pixel space (0..w, 0..h). */
export type Contour = Array<[number, number]>;
export type MultiContour = Contour[];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const point = (a: number[], b: number[], t: number): [number, number] =>
  [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/**
 * Flattens every contour into world-space lines. Straight segments (zero
 * handles) stay one segment; only real cubics are sampled. The caller owns the
 * tolerance: 16 steps is ≈0.2px error for research-figure sizes.
 */
export function flattenDrawing(d: Drawing, steps = 16): MultiContour {
  const loops = [d.points, ...(d.subpaths ?? [])].filter((loop) => loop.length >= 2);
  return loops.map((loop) => {
    const anchors = loop.map((anchor) => ({
      x: d.x + anchor.x * d.w / 100, y: d.y + anchor.y * d.h / 100,
      out: { x: anchor.dx * d.w / 100, y: anchor.dy * d.h / 100 },
      in: { x: inHandle(anchor).x * d.w / 100, y: inHandle(anchor).y * d.h / 100 }
    }));
    if (anchors.every((anchor) => !anchor.out.x && !anchor.out.y && !anchor.in.x && !anchor.in.y)) {
      const straight = anchors.map((anchor) => [anchor.x, anchor.y] as [number, number]);
      if (d.closed && straight.length) straight.push([...straight[0]] as [number, number]);
      return straight;
    }
    const contour: Contour = [];
    const count = d.closed ? anchors.length : anchors.length - 1;
    for (let index = 0; index < count; index += 1) {
      const a = anchors[index], b = anchors[(index + 1) % anchors.length];
      const p0: [number, number] = [a.x, a.y];
      const c1: [number, number] = [a.x + a.out.x, a.y + a.out.y];
      const c2: [number, number] = [b.x + b.in.x, b.y + b.in.y];
      const p3: [number, number] = [b.x, b.y];
      for (let step = 0; step < steps; step += 1) {
        const t = step / steps;
        const p01 = point(p0, c1, t), p12 = point(c1, c2, t), p23 = point(c2, p3, t);
        const p012 = point(p01, p12, t), p123 = point(p12, p23, t);
        contour.push(point(p012, p123, t));
      }
    }
    if (d.closed) contour.push([anchors[0].x, anchors[0].y]);
    else contour.push([anchors.at(-1)!.x, anchors.at(-1)!.y]);
    return contour;
  });
}

export function ringArea(ring: Contour) {
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    sum += ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
  }
  return sum / 2;
}

export function pointInRing(ring: Contour, x: number, y: number) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length - 1; j = i, i += 1) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Even-odd fill test across an outer contour and its holes. */
export function evenOddContains(contours: MultiContour, x: number, y: number) {
  let inside = false;
  for (const ring of contours) if (pointInRing(ring, x, y)) inside = !inside;
  return inside;
}

export type BooleanOperation = 'union' | 'difference' | 'intersection' | 'xor';

/** Boolean on flattened closed contours; results are polygons (curves are lost). */
export function booleanContours(subject: MultiContour, clip: MultiContour, operation: BooleanOperation): MultiContour {
  if (!subject.length || !clip.length) return operation === 'difference' ? subject : [];
  const toPolygon = (contours: MultiContour) => [contours.map((ring) => ring.map(([x, y]) => [x, y]))];
  const subjectGeometry = toPolygon(subject) as unknown as Parameters<typeof polygonClipping.union>[0];
  const clipGeometry = toPolygon(clip) as unknown as Parameters<typeof polygonClipping.union>[0];
  const result = polygonClipping[operation](subjectGeometry, clipGeometry) as unknown as number[][][][];
  return result.flatMap((polygon) => polygon as unknown as MultiContour);
}

export function bounds(contours: MultiContour) {
  let minX = Number.POSITIVE_INFINITY, minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY, maxY = Number.NEGATIVE_INFINITY;
  for (const ring of contours) for (const [x, y] of ring) {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

const unit = (a: [number, number], b: [number, number]): [number, number] => {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy) || 1;
  return [dx / length, dy / length];
};
const leftNormal = (a: [number, number], b: [number, number]): [number, number] => {
  const [dx, dy] = unit(a, b);
  return [-dy, dx];
};

/**
 * True polygon offset for a closed contour. Miter joins are clamped; when the
 * miter exceeds the limit the vertex falls back to a bevel. `round` samples the
 * join arc. This is an outline kernel, not a boolean workaround.
 */
export function offsetRing(ring: Contour, distance: number, join: 'miter' | 'round' = 'miter', miterLimit = 4): Contour {
  const points = ring.slice(0, -1);
  const count = points.length;
  if (count < 3 || !distance) return ring;
  const output: Contour = [];
  for (let index = 0; index < count; index += 1) {
    const previous = points[(index - 1 + count) % count];
    const point = points[index];
    const next = points[(index + 1) % count];
    const n1 = leftNormal(previous, point);
    const n2 = leftNormal(point, next);
    const a: [number, number] = [point[0] + n1[0] * distance, point[1] + n1[1] * distance];
    const b: [number, number] = [point[0] + n2[0] * distance, point[1] + n2[1] * distance];
    if (join === 'round') {
      const start = Math.atan2(n1[1], n1[0]);
      let end = Math.atan2(n2[1], n2[0]);
      while (end - start > Math.PI) end -= Math.PI * 2;
      while (end - start < -Math.PI) end += Math.PI * 2;
      const steps = 8;
      for (let step = 0; step <= steps; step += 1) {
        const angle = start + (end - start) * step / steps;
        output.push([point[0] + Math.cos(angle) * distance, point[1] + Math.sin(angle) * distance]);
      }
      continue;
    }
    const t1 = unit(previous, point);
    const t2 = unit(point, next);
    const denominator = t1[0] * t2[1] - t1[1] * t2[0];
    if (Math.abs(denominator) < 1e-6) {
      output.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      continue;
    }
    const s = ((b[0] - a[0]) * t2[1] - (b[1] - a[1]) * t2[0]) / denominator;
    const miter: [number, number] = [a[0] + t1[0] * s, a[1] + t1[1] * s];
    const length = Math.hypot(miter[0] - point[0], miter[1] - point[1]);
    if (length > Math.abs(distance) * miterLimit) {
      output.push(a, b);
    } else {
      output.push(miter);
    }
  }
  output.push([...output[0]] as [number, number]);
  return output;
}

/** Outer + inner offset of a closed contour, ready to be filled with even-odd. */
export function strokeOutlineContours(contour: Contour, weight: number): MultiContour {
  if (weight <= 0 || contour.length < 4) return [];
  const half = weight / 2;
  return [offsetRing(contour, half, 'miter'), offsetRing(contour, -half, 'miter')];
}
