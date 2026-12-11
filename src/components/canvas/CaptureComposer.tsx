import { useRef, useState } from 'react';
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
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const submit = () => {
    const value = text.trim();
    if (!value) return;
    onCapture(value);
    setText('');
    input.current?.focus();
  };

  return <div className="canvas-composer" role="group" aria-label="捕获">
    <label className="canvas-composer-file" title="添加文件">
      <Paperclip size={15} aria-hidden="true" />
      <span className="sr-only">添加文件</span>
      <input ref={fileInput} type="file" multiple hidden data-testid="composer-file"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) onFiles(files);
        }} />
    </label>
    <textarea ref={input} data-testid="composer-input" rows={1} value={text}
      aria-label="捕获内容"
      placeholder="粘贴链接、文字，或拖入文件…"
      onChange={(event) => setText(event.target.value)}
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
