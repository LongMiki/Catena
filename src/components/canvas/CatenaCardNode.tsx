import { NodeResizeControl, Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { createContext, useContext, useState } from 'react';
import { ArrowUpRight, CornerUpLeft, Lock } from 'lucide-react';
import { isCompositionKey } from '../../engines/actions';
import { sanitizeHttpUrl } from '../../engines/compiler';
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

export function CatenaCardNode({ data: { card, editing, drifted } }: NodeProps<CardNode>) {
  const run = useContext(CanvasCommands);
  const isSelected = useCatenaStore((state) =>
    state.selection.kind === 'cards' && state.selection.cardIds.includes(card.id));
  const revision = getCurrentRevision(card);
  const image = useCardImage(revision?.asset);
  const url = sanitizeHttpUrl(revision?.source) || sanitizeHttpUrl(revision?.body);
  const label = CARD_KINDS[card.kind].label;

  return (
    <article aria-label={card.title || label} data-testid={`canvas-card-${card.id}`}
      style={{minHeight: Math.max(card.h, editing ? 165 : 76)}}
      className={`canvas-card kind-${card.kind}${isSelected ? ' is-selected' : ''}${card.private ? ' is-private' : ''}`}
      onDoubleClick={(event) => {
        event.stopPropagation();
        if (!editing) run('card.edit', { cardId: card.id });
      }}>
      {isSelected && !editing && !card.locked && <NodeResizeControl position="right" resizeDirection="horizontal" minWidth={180} maxWidth={1600}
        style={{top:'75%',height:14,width:6,background:'var(--accent)',cursor:'ew-resize'}} onResizeEnd={(_,size)=>run('card.width',{cardId:card.id,value:String(Math.round(size.width))})}/>}
      <Handle type="target" position={Position.Left} aria-label="关系终点" />
      <Handle type="source" position={Position.Right} aria-label="关系起点" />
      {card.kind !== 'heading' && <div className="canvas-card-kind">{label}{card.private && <Lock size={12} aria-label="私人卡片" />}</div>}
      {editing ? <CardEditor card={card} /> : <>
        {(card.title || card.kind === 'heading') && <strong>{card.title || label}</strong>}
        {card.kind !== 'heading' && <>
          <div className="canvas-card-body nowheel">
            {image && <img src={image} alt={revision?.asset?.name ?? label} draggable={false} />}
            {card.kind === 'image' && !image && <span className="canvas-muted">图片不可预览</span>}
            {card.kind === 'file' && revision?.asset && <div>{revision.asset.name} · {revision.asset.size} B</div>}
            {card.kind === 'link' && url && <a className="nodrag" href={url} target="_blank" rel="noopener noreferrer"
              onClick={(event) => event.stopPropagation()}>{url}</a>}
            {revision?.body && <p className="canvas-card-text">{revision.body}</p>}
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
          </div>
        </>}
      </>}
    </article>
  );
}
