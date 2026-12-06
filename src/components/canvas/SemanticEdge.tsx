import { BaseEdge, getBezierPath, useInternalNode, type Edge, type EdgeProps } from '@xyflow/react';
import { useState } from 'react';
import { RELATION_LABELS, type Relation, type RelationType } from '../../types/schema';
import { edgeGeometry } from './edgeGeometry';

export type CanvasEdge = Edge<{ relation: Relation }, 'semantic'>;

/**
 * Relation colours mirror the tokens in `src/styles/tokens.css`. Kept as literals
 * because defs inside the SVG cannot rely on CSS custom properties.
 */
export const RELATION_COLORS: Record<RelationType, string> = {
  derived_from: '#a47c3d',
  supports: '#527363',
  challenges: '#9b4335',
  addresses: '#546b85',
  related_to: '#83847a'
};

export function SemanticEdge({
  id, source, target, selected, data, markerEnd,
  sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition
}: EdgeProps<CanvasEdge>) {
  const [hovered, setHovered] = useState(false);
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  if (!data) return null;

  const type = data.relation.type;
  const color = RELATION_COLORS[type];
  // Floating endpoints: connect the facing sides of the two cards instead of
  // always leaving the right handle and entering the left one.
  const geometry = sourceNode && targetNode ? edgeGeometry(sourceNode, targetNode) : null;
  const [path] = getBezierPath({
    sourceX: geometry?.sx ?? sourceX,
    sourceY: geometry?.sy ?? sourceY,
    sourcePosition: geometry?.sourcePosition ?? sourcePosition,
    targetX: geometry?.tx ?? targetX,
    targetY: geometry?.ty ?? targetY,
    targetPosition: geometry?.targetPosition ?? targetPosition,
    curvature: 0.26
  });

  const active = Boolean(selected) || hovered;
  return <g
    onMouseEnter={() => setHovered(true)}
    onMouseLeave={() => setHovered(false)}
    className={`catena-edge${active ? ' is-active' : ''}`}
  >
    <BaseEdge
      id={id}
      path={path}
      markerEnd={markerEnd}
      interactionWidth={18}
      label={active ? RELATION_LABELS[type] : undefined}
      labelStyle={{ fill: color, fontSize: 10.5, fontWeight: 600, letterSpacing: '0.02em' }}
      labelBgStyle={{ fill: 'var(--panel)', fillOpacity: 0.94 }}
      labelBgPadding={[6, 3]}
      labelBgBorderRadius={4}
      style={{
        stroke: color,
        strokeWidth: active ? 2.1 : 1.5,
        strokeDasharray: type === 'challenges' ? '5 4' : undefined,
        opacity: active ? 1 : 0.72
      }}
    />
  </g>;
}
