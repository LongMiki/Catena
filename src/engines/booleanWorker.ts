import { booleanContours, bounds, flattenDrawing, type BooleanOperation } from './vectorKernel';
import type { Drawing } from './drawings';

interface Request {
  a: Drawing;
  b: Drawing;
  operation: BooleanOperation;
}

self.onmessage = (event: MessageEvent<Request>) => {
  try {
    const { a, b, operation } = event.data;
    const contours = booleanContours(flattenDrawing(a), flattenDrawing(b), operation);
    if (!contours.length) {
      self.postMessage({ ok: false, error: '布尔结果为空' });
      return;
    }
    self.postMessage({ ok: true, contours, box: bounds(contours) });
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : '布尔运算失败' });
  }
};
