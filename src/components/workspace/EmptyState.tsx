import type { ReactNode } from 'react';

/**
 * One empty state for every surface: the canvas already had a card-shaped one,
 * the other views had a single line of grey text. Same anatomy everywhere —
 * what is empty, why, and the next action.
 */
export function EmptyState({ title, children, actions, compact = false, testId }: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
  testId?: string;
}) {
  return <div className={`catena-empty${compact ? ' catena-empty--compact' : ''}`} data-testid={testId}>
    <strong className="catena-empty-title">{title}</strong>
    {children && <p className="catena-empty-body">{children}</p>}
    {actions && <div className="catena-empty-actions">{actions}</div>}
  </div>;
}
