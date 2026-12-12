import { describe, expect, it } from 'vitest';
import type { Drawing } from '../../src/engines/drawings';
import { booleanContours, evenOddContains, flattenDrawing, ringArea, offsetRing, strokeOutlineContours } from '../../src/engines/vectorKernel';

function rect(x: number, y: number, w: number, h: number): Drawing {
  return {
    id: `${x}-${y}`, kind: 'path', name: 'rect', x, y, w, h, rotation: 0,
    fill: '#ffffff', stroke: '#000000', weight: 1, opacity: 1, radius: 0, dashed: false,
    text: '', fontSize: 12, bold: false, align: 'start', closed: true, svg: '',
    points: [{ x: 0, y: 0, dx: 0, dy: 0 }, { x: 100, y: 0, dx: 0, dy: 0 },
      { x: 100, y: 100, dx: 0, dy: 0 }, { x: 0, y: 100, dx: 0, dy: 0 }]
  };
}

const area = (contours: ReturnType<typeof flattenDrawing>) =>
  Math.abs(contours.reduce((total, ring) => total + ringArea(ring), 0));

describe('vector kernel', () => {
  it('flattens a closed rectangle into a closed contour', () => {
    const contours = flattenDrawing(rect(0, 0, 10, 10), 8);
    expect(contours).toHaveLength(1);
    expect(contours[0]).toHaveLength(33);
    expect(area(contours)).toBeCloseTo(100, 4);
  });

  it('unions overlapping rectangles', () => {
    const merged = booleanContours(flattenDrawing(rect(0, 0, 10, 10)), flattenDrawing(rect(5, 5, 10, 10)), 'union');
    expect(area(merged)).toBeCloseTo(175, 3);
  });

  it('difference produces an outer ring plus a hole', () => {
    const result = booleanContours(flattenDrawing(rect(0, 0, 10, 10)), flattenDrawing(rect(3, 3, 4, 4)), 'difference');
    expect(result).toHaveLength(2);
    expect(area(result)).toBeCloseTo(84, 3);
    expect(evenOddContains(result, 5, 5)).toBe(false);
    expect(evenOddContains(result, 1, 1)).toBe(true);
  });

  it('handles an empty clip without crashing', () => {
    expect(booleanContours(flattenDrawing(rect(0, 0, 10, 10)), [], 'union')).toEqual([]);
  });

  it('offsets a closed contour inside and outside for a stroke fill', () => {
    const ring = flattenDrawing(rect(0, 0, 10, 10))[0];
    const outer = Math.abs(ringArea(offsetRing(ring, 1)));
    const inner = Math.abs(ringArea(offsetRing(ring, -1)));
    console.log('offset areas', outer, inner);
    expect([outer, inner].sort((a, b) => a - b)[0]).toBeCloseTo(64, 3);
    expect([outer, inner].sort((a, b) => a - b)[1]).toBeCloseTo(144, 3);
    const outline = strokeOutlineContours(ring, 2);
    expect(outline).toHaveLength(2);
    expect(Math.abs(Math.abs(ringArea(outline[0])) - Math.abs(ringArea(outline[1])))).toBeCloseTo(80, 3);
  });

  it('flattens and clips a 1000-anchor path', () => {
    const points = Array.from({ length: 1000 }, (_, index) => ({
      x: (index % 100) * 1.6, y: Math.sin(index / 8) * 40 + 50, dx: 2, dy: 1
    }));
    const big: Drawing = { ...rect(0, 0, 160, 100), points, closed: false };
    const started = performance.now();
    const contours = flattenDrawing(big, 16);
    const flattened = performance.now() - started;
    const booleanStarted = performance.now();
    const merged = booleanContours(contours, flattenDrawing(rect(20, 20, 120, 60)), 'intersection');
    const booleanMs = performance.now() - booleanStarted;
    // Timing is environment-dependent: log it for docs/31, do not gate CI.
    console.log(`[vector-kernel] flatten 1000 anchors ${flattened.toFixed(2)}ms, intersection ${booleanMs.toFixed(2)}ms, rings ${merged.length}`);
    expect(contours[0].length).toBeGreaterThan(1000);
    expect(merged.length).toBeGreaterThan(0);
  });
});
