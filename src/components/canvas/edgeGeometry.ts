import { Position } from '@xyflow/react';

/**
 * Minimal structural view of a React Flow internal node. Kept structural instead
 * of importing `InternalNode` so a library upgrade cannot silently break the
 * geometry helpers.
 */
export type NodeBox = {
  internals: { positionAbsolute: { x: number; y: number } };
  measured?: { width?: number; height?: number };
  width?: number | null;
  height?: number | null;
};

export interface EdgeGeometry {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  sourcePosition: Position;
  targetPosition: Position;
}

function sizeOf(node: NodeBox) {
  return {
    width: node.measured?.width ?? node.width ?? 0,
    height: node.measured?.height ?? node.height ?? 0
  };
}

function centreOf(node: NodeBox) {
  const { width, height } = sizeOf(node);
  const { x, y } = node.internals.positionAbsolute;
  return { x: x + width / 2, y: y + height / 2 };
}

/**
 * Pick the side of `from` that faces `towards`. The horizontal and vertical
 * separations are normalised by the card's own aspect ratio so that a wide card
 * connects left/right and a tall card connects top/bottom.
 */
function facingSide(from: NodeBox, towards: NodeBox): Position {
  const a = centreOf(from);
  const b = centreOf(towards);
  const { width, height } = sizeOf(from);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) * height >= Math.abs(dy) * width) {
    return dx >= 0 ? Position.Right : Position.Left;
  }
  return dy >= 0 ? Position.Bottom : Position.Top;
}

function sideMidpoint(node: NodeBox, side: Position) {
  const { width, height } = sizeOf(node);
  const { x, y } = node.internals.positionAbsolute;
  switch (side) {
    case Position.Left: return { x, y: y + height / 2 };
    case Position.Right: return { x: x + width, y: y + height / 2 };
    case Position.Top: return { x: x + width / 2, y };
    default: return { x: x + width / 2, y: y + height };
  }
}

/**
 * Floating endpoints: connect the facing sides of the two cards instead of always
 * leaving the right handle and entering the left one, which made an edge between
 * vertically stacked cards loop around the card it belongs to.
 */
export function edgeGeometry(source: NodeBox, target: NodeBox): EdgeGeometry | null {
  if (!sizeOf(source).width || !sizeOf(source).height) return null;
  if (!sizeOf(target).width || !sizeOf(target).height) return null;
  const sourcePosition = facingSide(source, target);
  const targetPosition = facingSide(target, source);
  const start = sideMidpoint(source, sourcePosition);
  const end = sideMidpoint(target, targetPosition);
  return { sx: start.x, sy: start.y, tx: end.x, ty: end.y, sourcePosition, targetPosition };
}
