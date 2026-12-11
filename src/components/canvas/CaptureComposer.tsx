import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Paperclip } from 'lucide-react';

/**
 * Claude-style capture bar: one persistent entry for pasted text, links and
 * files, instead of relying on the author remembering the canvas gestures.
 */
export function CaptureComposer({ onCapture, onFiles }: {
  onCapture: (text: string) => void;
  onFiles: (files: File[]) => void;
}) {
  const [text, setText] = useState('');
  const [dragging, setDragging] = useState(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);

  // On phones the composer must sit above the software keyboard; visualViewport
  // reports how much of the page the keyboard covers.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      setKeyboardInset(inset);
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    update();
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);

  const submit = () => {
    const value = text.trim();
    if (!value) return;
    onCapture(value);
    setText('');
    input.current?.focus();
  };

  return <div className={`canvas-composer${dragging ? ' is-dragging' : ''}`} role="group" aria-label="捕获"
    style={{ bottom: 16 + keyboardInset }}
    onDragOver={(event) => {
      if (!event.dataTransfer.types.some((type) => ['Files', 'text/plain', 'text/uri-list'].includes(type))) return;
      event.preventDefault();
      event.stopPropagation();
      setDragging(true);
    }}
    onDragLeave={() => setDragging(false)}
    onDrop={(event) => {
      event.preventDefault();
      event.stopPropagation();
      setDragging(false);
      const files = Array.from(event.dataTransfer.files);
      if (files.length) { onFiles(files); return; }
      const dropped = event.dataTransfer.getData('text/plain') || event.dataTransfer.getData('text/uri-list');
      if (dropped) setText((current) => current ? `${current}\n${dropped}` : dropped);
    }}>
    <label className="canvas-composer-file" title="添加文件">
      <Paperclip size={15} aria-hidden="true" />
      <span className="sr-only">添加文件</span>
      <input type="file" multiple hidden data-testid="composer-file"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) onFiles(files);
        }} />
    </label>
    <textarea ref={input} data-testid="composer-input" rows={1} value={text}
      aria-label="捕获内容"
      placeholder={dragging ? '松开以捕获…' : '粘贴链接、文字，或拖入文件…'}
      onChange={(event) => setText(event.target.value)}
      onFocus={() => {
        window.setTimeout(() => input.current?.scrollIntoView({ block: 'nearest' }), 120);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.currentTarget.blur(); return; }
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          submit();
        }
      }} />
    <button type="button" className="canvas-composer-send" data-testid="composer-send"
      disabled={!text.trim()} aria-label="捕获这条内容" onClick={submit}>
      <ArrowUp size={16} aria-hidden="true" />
    </button>
  </div>;
}
