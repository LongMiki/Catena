import { describe, expect, it } from 'vitest';
import type { Drawing } from '../../src/engines/drawings';
import { shapeToPath, insertAnchor, removeAnchors, smoothAnchor, cornerAnchor, isSmooth, nearestSegment, pressurePathData } from '../../src/engines/vector';

const base = (): Drawing => ({
  id: 'd1', kind: 'rect', name: '矩形', x: 0, y: 0, w: 160, h: 80, rotation: 0,
  fill: '#efe4c9', stroke: '#45463e', weight: 2, opacity: 1, radius: 4, dashed: false,
  text: '', fontSize: 24, bold: false, align: 'start', points: [], closed: false, svg: ''
});

describe('vector geometry', () => {
  it('keeps pressure values through insertion and deletion', () => {
    const drawing = {
      ...base(), kind: 'path' as const, closed: true, weight: 8,
      points: [
        { x: 0, y: 0, dx: 0, dy: 0 }, { x: 100, y: 0, dx: 0, dy: 0 },
        { x: 100, y: 100, dx: 0, dy: 0 }, { x: 0, y: 100, dx: 0, dy: 0 }
      ],
      pressures: [0.2, 0.4, 0.6, 0.8]
    };
    const inserted = insertAnchor(drawing, 0, 0.5);
    expect(inserted.pressures).toHaveLength(5);
    expect(inserted.pressures![1]).toBeCloseTo(0.3, 5);
    const removed = removeAnchors(inserted, [1]);
    expect(removed.pressures).toEqual([0.2, 0.4, 0.6, 0.8]);
    const closed = pressurePathData(inserted.points, inserted.pressures!, inserted.weight);
    expect(closed.split('M ').length).toBeGreaterThan(4);
  });

  it('builds a filled variable-width outline from pressure', () => {
    const anchors = [
      { x: 0, y: 0, dx: 0, dy: 0, ix: 0, iy: 0 },
      { x: 100, y: 0, dx: 0, dy: 0, ix: 0, iy: 0 }
    ];
    const light = pressurePathData(anchors, [0.2, 1], 10);
    const even = pressurePathData(anchors, [1, 1], 10);
    expect(light).toContain('M ');
    expect(light).toContain(' Z');
    expect(light).not.toBe(even);
    expect(light.split('M ').length).toBeGreaterThan(2);
  });

  it('converts a rectangle into a closed four-anchor path', () => {
    const path = shapeToPath(base());
    expect(path.kind).toBe('path');
    expect(path.closed).toBe(true);
    expect(path.points).toHaveLength(4);
    expect(path.points[2]).toMatchObject({ x: 100, y: 100 });
  });

  it('converts an ellipse into four smooth anchors with independent handles', () => {
    const ellipse = shapeToPath({ ...base(), kind: 'ellipse' });
    expect(ellipse.points).toHaveLength(4);
    expect(isSmooth(ellipse.points[0])).toBe(true);
    expect(ellipse.points[0].dx).toBeGreaterThan(0);
    expect(ellipse.points[1].ix).toBe(0);
  });

  it('splits a segment without moving the endpoints', () => {
    const path = shapeToPath(base());
    const next = insertAnchor(path, 0, 0.5);
    expect(next.points).toHaveLength(5);
    expect(next.points[0]).toMatchObject({ x: 0, y: 0 });
    expect(next.points[4]).toMatchObject({ x: 0, y: 100 });
    expect(next.points[1].x).toBeCloseTo(50, 5);
    expect(next.points[1].y).toBeCloseTo(0, 5);
  });

  it('finds the nearest segment and its parameter', () => {
    const path = shapeToPath(base());
    const near = nearestSegment(path, { x: 80, y: 0 });
    expect(near.index).toBe(0);
    expect(near.t).toBeGreaterThan(0.4);
  });

  it('keeps at least three anchors on a closed path', () => {
    const path = shapeToPath(base());
    const once = removeAnchors(path, [0]);
    expect(once.points).toHaveLength(3);
    expect(removeAnchors(once, [0])).toBe(once);
  });

  it('toggles an anchor between smooth and corner', () => {
    const path = shapeToPath(base());
    const smooth = smoothAnchor(path, 0);
    expect(isSmooth(smooth.points[0])).toBe(true);
    const corner = cornerAnchor(smooth, 0);
    expect(isSmooth(corner.points[0])).toBe(false);
  });
});
