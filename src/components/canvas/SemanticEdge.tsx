import { BaseEdge, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react';
import { RELATION_LABELS, type Relation } from '../../types/schema';

export type CanvasEdge = Edge<{ relation: Relation }, 'semantic'>;

const colors = {
  derived_from: 'var(--gold)',
  supports: 'var(--green)',
  challenges: 'var(--accent)',
  addresses: '#546b85',
  related_to: '#77786e'
};

export function SemanticEdge({ id, data, selected, markerEnd, ...coordinates }: EdgeProps<CanvasEdge>) {
  if (!data) return null;
  const [path, x, y] = getBezierPath(coordinates);
  const type = data.relation.type;
  return <BaseEdge id={id} path={path} labelX={x} labelY={y} markerEnd={markerEnd}
    label={RELATION_LABELS[type]} labelStyle={{ fill: colors[type], fontSize: 11 }}
    labelBgStyle={{ fill: 'var(--panel)' }} labelBgPadding={[5, 3]}
    style={{ stroke: colors[type], strokeWidth: selected ? 3 : 1.65, strokeDasharray: type === 'challenges' ? '6 4' : undefined }} />;
}
