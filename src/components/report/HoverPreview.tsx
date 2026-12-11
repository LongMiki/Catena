import { useRef, useState, type ReactNode } from 'react';
import { CARD_KINDS, getCardDisplayTitle, type Card, type CardRevision } from '../../types/schema';
import { SourceLocator } from '../workspace/cardMedia';

/**
 * Peek at a referenced card without leaving the paper. Rendered only while the
 * pointer rests on the title, so the same body text never appears twice in the
 * document for readers, tests or screen readers.
 */
export function HoverPreview({ card, revision, children }: {
  card: Card;
  revision: CardRevision;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);
  const show = () => {
    if (timer.current) return;
    timer.current = window.setTimeout(() => setOpen(true), 260);
  };
  const hide = () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    setOpen(false);
  };
  return <span className="hover-anchor" onMouseEnter={show} onMouseLeave={hide}
    onFocus={show} onBlur={hide}>
    {children}
    {open && <span className="hover-card" role="tooltip" aria-hidden="true" data-testid="hover-preview">
      <span className="hover-card-head">
        <strong>{getCardDisplayTitle(card)}</strong>
        <small>{CARD_KINDS[card.kind].label} · {card.rev.length} 个修订</small>
      </span>
      {revision.body && <span className="hover-card-body">
        {revision.body.slice(0, 180)}{revision.body.length > 180 ? '…' : ''}
      </span>}
      {revision.source && <SourceLocator value={revision.source} />}
      {card.private && <small className="catena-private-label">私人</small>}
    </span>}
  </span>;
}
