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
 * Flattens every cubic segment into `steps` line segments. The caller owns the
 * tolerance decision: 16 steps is ≈0.2px error for research-figure sizes.
 */
export function flattenDrawing(d: Drawing, steps = 16): MultiContour {
  if (d.points.length < 2) return [];
  const anchors = d.points.map((anchor) => ({
    x: d.x + anchor.x * d.w / 100, y: d.y + anchor.y * d.h / 100,
    out: { x: anchor.dx * d.w / 100, y: anchor.dy * d.h / 100 },
    in: { x: inHandle(anchor).x * d.w / 100, y: inHandle(anchor).y * d.h / 100 }
  }));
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
  if (d.closed) {
    contour.push([anchors[0].x, anchors[0].y]);
    return [contour];
  }
  contour.push([anchors.at(-1)!.x, anchors.at(-1)!.y]);
  return [contour];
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
