import type { Node } from '@xyflow/react';

export interface GuideResult {
  /** Flow-space x of the vertical guide, if one is active. */
  vx: number | null;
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

  return {
    vx: bestX?.guide ?? null,
    hy: bestY?.guide ?? null,
    snapX: bestX?.snap ?? null,
    snapY: bestY?.snap ?? null
  };
}
