import { booleanContours, bounds, flattenDrawing, type BooleanOperation } from './vectorKernel';
import type { Drawing } from './drawings';

interface Request {
  a: Drawing;
  b: Drawing;
  operation: BooleanOperation;
}

const progress = (percent: number, phase: string) => self.postMessage({ type: 'progress', percent, phase });

self.onmessage = (event: MessageEvent<Request>) => {
  try {
    const { a, b, operation } = event.data;
    progress(10, 'flatten');
    const left = flattenDrawing(a);
    progress(30, 'flatten');
    const right = flattenDrawing(b);
    progress(40, 'clip');
    const contours = booleanContours(left, right, operation);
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
