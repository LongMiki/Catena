import type { Node } from '@xyflow/react';

export interface GuideResult {
  /** Flow-space x of the vertical guide, if one is active. */
  vx: number | null;
  spacing?: {axis:'x'|'y';gap:number;x:number;y:number};
  /** Flow-space y of the horizontal guide, if one is active. */
  hy: number | null;
  /** Snapped absolute position for the dragged node. */
  snapX: number | null;
  snapY: number | null;
}

const IDLE: GuideResult = { vx: null, hy: null, snapX: null, snapY: null };

function dimension(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function rectOf(node: Node) {
  // `measured` is only present once React Flow has observed the node; the drag
  // callback and freshly reconstructed nodes can still fall back to the style we
  // set from the card model.
  const width = dimension(node.measured?.width) || dimension(node.width) || dimension(node.style?.width);
  const height = dimension(node.measured?.height) || dimension(node.height) || dimension(node.style?.height);
  return { x: node.position.x, y: node.position.y, width, height };
}

/**
 * Figma-style alignment: compare the dragged card's leading / centre / trailing
 * edges against every other card and snap to the closest match inside the
 * threshold. Guides are reported in flow coordinates so the canvas can draw them
 * through the current viewport transform.
 */
export function computeGuides(dragged: Node, others: Node[], threshold = 6): GuideResult {
  const a = rectOf(dragged);
  if (!a.width || !a.height) return IDLE;
  const ownX = [a.x, a.x + a.width / 2, a.x + a.width];
  const ownY = [a.y, a.y + a.height / 2, a.y + a.height];

  let bestX: { distance: number; guide: number; snap: number } | null = null;
  let bestY: { distance: number; guide: number; snap: number } | null = null;

  for (const other of others) {
    const b = rectOf(other);
    if (!b.width || !b.height) continue;
    const otherX = [b.x, b.x + b.width / 2, b.x + b.width];
    const otherY = [b.y, b.y + b.height / 2, b.y + b.height];

    for (const guide of otherX) {
      for (const edge of ownX) {
        const distance = guide - edge;
        if (Math.abs(distance) <= threshold && (!bestX || Math.abs(distance) < Math.abs(bestX.distance))) {
          bestX = { distance, guide, snap: a.x + distance };
        }
      }
    }
    for (const guide of otherY) {
      for (const edge of ownY) {
        const distance = guide - edge;
        if (Math.abs(distance) <= threshold && (!bestY || Math.abs(distance) < Math.abs(bestY.distance))) {
          bestY = { distance, guide, snap: a.y + distance };
        }
      }
    }
  }

  // Only adjacent, overlapping neighbours participate. No all-pairs scan.
  const result:GuideResult={
    vx: bestX?.guide ?? null,
    hy: bestY?.guide ?? null,
    snapX: bestX?.snap ?? null,
    snapY: bestY?.snap ?? null
  };
  for(const axis of ['x','y'] as const){
    const size=axis==='x'?'width':'height';
    const cross=axis==='x'?'y':'x',span=axis==='x'?'height':'width';
    let before=-Infinity,after=Infinity;
    for(const node of others){
      const r=rectOf(node);
      if(!r.width||!r.height||r[cross]>=a[cross]+a[span]||r[cross]+r[span]<=a[cross])continue;
      if(r[axis]+r[size]<=a[axis])before=Math.max(before,r[axis]+r[size]);
      if(r[axis]>=a[axis]+a[size])after=Math.min(after,r[axis]);
    }
    const gap=(after-before-a[size])/2;
    const snap=before+gap;
    if(!Number.isFinite(snap)||gap<1||Math.abs(snap-a[axis])>threshold)continue;
    const key=axis==='x'?'snapX':'snapY';
    const prior=result[key];
    if(prior!==null&&Math.abs(prior-a[axis])<=Math.abs(snap-a[axis]))continue;
    result[key]=snap;
    if(axis==='x')result.vx=null;else result.hy=null;
    result.spacing={axis,gap,x:a.x+a.width/2,y:a.y};
    break;
  }
  return result;
}
