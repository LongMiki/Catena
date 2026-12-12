import polygonClipping from 'polygon-clipping';
import { booleanContours, bounds, flattenDrawing, type BooleanOperation, type MultiContour } from './vectorKernel';
import type { Drawing } from './drawings';

interface Request {
  a: Drawing;
  b: Drawing;
  operation: BooleanOperation;
}

const progress = (percent: number, phase: string) => self.postMessage({ type: 'progress', percent, phase });

const toContours = (geometry: number[][][][]): MultiContour =>
  geometry.flatMap((polygon) => polygon.map((ring) => ring.map(([x, y]) => [x, y] as [number, number])));

function clippedBoolean(left: MultiContour, right: MultiContour, operation: BooleanOperation, count: number): MultiContour {
  if (operation === 'xor' || count < 12000) return booleanContours(left, right, operation);
  const all = [...left, ...right].flat();
  const minX = Math.min(...all.map(([x]) => x)), maxX = Math.max(...all.map(([x]) => x));
  const minY = Math.min(...all.map(([, y]) => y)), maxY = Math.max(...all.map(([, y]) => y));
  const strips = 4;
  const collected: MultiContour = [];
  for (let index = 0; index < strips; index += 1) {
    const x0 = minX + (maxX - minX) * index / strips;
    const x1 = minX + (maxX - minX) * (index + 1) / strips;
    const strip: Array<[number, number]> = [[x0, minY], [x1, minY], [x1, maxY], [x0, maxY], [x0, minY]];
    try {
      const intersection = polygonClipping.intersection(left.map((ring) => [ring]) as never, [strip] as never) as unknown as number[][][][];
      const part = booleanContours(toContours(intersection), right, operation);
      collected.push(...part);
    } catch { /* A malformed strip should not abort the whole operation. */ }
    progress(40 + Math.round((index + 1) / strips * 50), 'clip');
  }
  if (!collected.length) return [];
  progress(95, 'merge');
  try {
    return toContours(polygonClipping.union(...(collected.map((ring) => [ring]) as unknown as [never, ...never[]])) as unknown as number[][][][]);
  } catch {
    return collected;
  }
}

self.onmessage = (event: MessageEvent<Request>) => {
  try {
    const { a, b, operation } = event.data;
    progress(10, 'flatten');
    const left = flattenDrawing(a);
    progress(30, 'flatten');
    const right = flattenDrawing(b);
    progress(40, 'clip');
    const count = left.flat().length + right.flat().length;
    const contours = clippedBoolean(left, right, operation, count);
    progress(90, 'normalize');
    if (!contours.length) {
      self.postMessage({ ok: false, error: '布尔结果为空' });
      return;
    }
    const box = bounds(contours);
    progress(100, 'done');
    self.postMessage({ ok: true, contours, box });
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : '布尔运算失败' });
  }
};
