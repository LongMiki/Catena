import type { FocusEvent, KeyboardEvent } from 'react';

export function DraftField({ label, value, multiline, onCommit, onFocus, className, placeholder, testId, inline = false }: {
  label: string;
  value: string;
  multiline?: boolean;
  onCommit: (value: string) => void;
  onFocus?: () => void;
  className?: string;
  placeholder?: string;
  testId?: string;
  inline?: boolean;
}) {
  const props = {
    'aria-label': label, 'data-testid': testId, defaultValue: value, className, placeholder, onFocus,
    onBlur: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.currentTarget.value !== value) onCommit(event.currentTarget.value);
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.value = value;
        event.currentTarget.blur();
      } else if (event.key === 'Enter' && (!multiline || event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        event.currentTarget.blur();
      }
    }
  };
  const control = multiline ? <textarea key={value} {...props} /> : <input key={value} {...props} />;
  return inline ? control : <label>{label}{control}</label>;
}
