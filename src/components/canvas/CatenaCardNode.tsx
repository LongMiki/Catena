import { NodeResizeControl, Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { memo, createContext, useContext, useState } from 'react';
import { ArrowUpRight, CornerUpLeft, Lock } from 'lucide-react';
import { isCompositionKey } from '../../engines/actions';
import {CardContent} from './CardContent';
import { useCardImage } from '../workspace/cardMedia';
import { useCatenaStore } from '../../store/useCatenaStore';
import { CARD_KINDS, getCurrentRevision, type Card } from '../../types/schema';

export type CanvasCommand = {
  cardId?: string;
  value?: string;
  body?: string;
  title?: string;
  excerpt?: string;
  returnFocus?: boolean;
};

export const CanvasCommands = createContext<(id: string, details?: CanvasCommand) => boolean>(() => false);

export type CardNode = Node<{ card: Card; editing: boolean; drifted: boolean }, 'card'>;

function CardEditor({ card }: { card: Card }) {
  const run = useContext(CanvasCommands);
  const [body, setBody] = useState(getCurrentRevision(card)?.body ?? '');
  const [title, setTitle] = useState(card.title);
  const [excerpt, setExcerpt] = useState('');
  const details = { cardId: card.id, body, title };

  return (
    <form className="canvas-card-editor nodrag nopan nokey" onSubmit={(event) => {
      event.preventDefault();
      run('card.finishEdit', { ...details, returnFocus: true });
    }} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget) && !document.querySelector('dialog[open]') &&
        !(event.relatedTarget instanceof Element && event.relatedTarget.closest('.canvas-menu'))) run('card.finishEdit', details);
    }} onKeyDown={(event) => {
      if (isCompositionKey(event.nativeEvent)) return;
      if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        event.stopPropagation();
        run(event.key === 'Escape' ? 'ui.escape' : 'card.finishEdit', { ...details, returnFocus: true });
      }
    }}>
      <input aria-label="卡片标题" data-testid="inline-card-title" placeholder="标题（可选）" value={title}
        autoFocus={card.kind === 'heading'} onChange={(event) => setTitle(event.target.value)} />
      {card.kind !== 'heading' && <textarea aria-label="卡片正文" data-testid="inline-card-body" autoFocus value={body}
        placeholder="记录想法、引文或链接" onChange={(event) => {
          setBody(event.target.value);
          setExcerpt('');
        }} onSelect={({ currentTarget: field }) => setExcerpt(field.value.slice(field.selectionStart, field.selectionEnd))}
        onKeyDown={(event) => {
          if (!isCompositionKey(event.nativeEvent) && event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'e') {
            event.preventDefault();
            event.stopPropagation();
            const field = event.currentTarget;
            run('card.excerpt', { ...details, excerpt: field.value.slice(field.selectionStart, field.selectionEnd) });
          }
        }} />}
      <div className="canvas-card-footer">
        <button type="submit" data-testid="inline-card-save">完成</button>
        {card.kind !== 'heading' && <button type="button" data-testid="inline-card-excerpt" disabled={!excerpt.trim()}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => run('card.excerpt', { ...details, excerpt })}>摘取选段</button>}
      </div>
    </form>
  );
}

/**
 * Memoised on purpose: with 200 cards a drag frame re-renders the whole node
 * list, and unchanged nodes must not pay for the moved one.
 */
export const CatenaCardNode = memo(function CatenaCardNode({ data: { card, editing, drifted } }: NodeProps<CardNode>) {
  const run = useContext(CanvasCommands);
  const isSelected = useCatenaStore((state) =>
    state.selection.kind === 'cards' && state.selection.cardIds.includes(card.id));
  const revision = getCurrentRevision(card);
  const image = useCardImage(revision?.asset);

  const label = CARD_KINDS[card.kind].label;

  return (
    <article data-locked={Boolean(card.locked)} aria-label={card.title || label} data-testid={`canvas-card-${card.id}`}
      style={{minHeight: Math.max(card.h, editing ? 165 : 76)}}
      className={`canvas-card kind-${card.kind}${isSelected ? ' is-selected' : ''}${card.private ? ' is-private' : ''}`}
      onDoubleClick={(event) => {
        event.stopPropagation();
        if (!editing) run('card.edit', { cardId: card.id });
      }}>
      {isSelected && !editing && !card.locked && <NodeResizeControl position="right" resizeDirection="horizontal" minWidth={180} maxWidth={1600}
        style={{top:'75%',height:14,width:6,background:'var(--accent)',cursor:'ew-resize'}} onResizeEnd={(_,size)=>run('card.width',{cardId:card.id,value:String(Math.round(size.width))})}/>}
      <Handle type="target" position={Position.Left} aria-hidden="true" />
      <Handle type="source" position={Position.Right} aria-hidden="true" />
      {card.kind !== 'heading' && <div className="canvas-card-kind">{label}{card.aiDraft&&(card.aiReviewedRevision===card.current?' · AI 已核对':' · AI 待核对')}{card.private && <Lock size={12} aria-label="私人卡片" />}</div>}
      {editing ? <CardEditor card={card} /> : <>
        {(card.title || card.kind === 'heading') && <strong>{card.title || label}</strong>}
        {card.kind !== 'heading' && <>
          <div className="canvas-card-body nowheel">
            {image && <img src={image} alt={revision?.asset?.name ?? label} draggable={false} />}
            {card.kind === 'image' && !image && <span className="canvas-muted">图片不可预览</span>}
            {card.kind === 'file' && revision?.asset && <div>{revision.asset.name} · {revision.asset.size} B</div>}
            <CardContent body={revision?.body??''} source={revision?.source??''} override={card.displayFormat} bookmarkCard={card.kind==='link'}/>
            {!revision?.body && !image && <span className="canvas-muted">双击编辑</span>}
          </div>
          <div className="canvas-card-footer nodrag">
            <button onClick={(event) => { event.stopPropagation(); run('card.trace', { cardId: card.id }); }}>
              <CornerUpLeft size={11} aria-hidden="true" />出处回查
            </button>
            <button onClick={(event) => { event.stopPropagation(); run('card.used', { cardId: card.id }); }}>
              <ArrowUpRight size={11} aria-hidden="true" />引用去向
            </button>
            {drifted && <span className="canvas-drift">出处已更新</span>}
            {card.rev.length > 1 && <span className="canvas-card-rev"
              title={`第 ${card.rev.length} 次修订 · 首条捕获仍保留`}>r{card.rev.length}</span>}
          </div>
        </>}
      </>}
    </article>
  );
}, (prev, next) => {
  // A drag changes x/y on every moved card, but the card's *content* does not
  // change; React Flow's wrapper already applies the transform. Comparing the
  // content fields keeps 200 cards from re-rendering their markup per frame.
  const a = prev.data.card;
  const b = next.data.card;
  return prev.data.editing === next.data.editing &&
    prev.data.drifted === next.data.drifted &&
    prev.selected === next.selected &&
    a.id === b.id && a.title === b.title && a.kind === b.kind &&
    a.private === b.private && a.locked === b.locked && a.archived === b.archived &&
    a.w === b.w && a.h === b.h && a.layer === b.layer &&
    a.displayFormat === b.displayFormat && a.rev === b.rev;
});
