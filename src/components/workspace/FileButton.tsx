import { Upload } from 'lucide-react';

/**
 * One upload control for the whole app: a dashed button wrapping a visually
 * hidden `<input type=file>`. The label is also the input's accessible name, so
 * `getByLabel` keeps working.
 */
export function FileButton({ label, action = '选择文件', accept, testId, disabled, fileName, onFile }: {
  label: string;
  action?: string;
  accept?: string;
  testId?: string;
  disabled?: boolean;
  fileName?: string | null;
  onFile: (file: File) => void;
}) {
  return <label className="catena-file">
    <span>{label}</span>
    <span className={`catena-file-action${disabled ? ' is-disabled' : ''}`} aria-hidden="true">
      <Upload size={13} />{fileName || action}
    </span>
    <input className="catena-file-input" type="file" accept={accept} data-testid={testId} disabled={disabled}
      aria-label={label}
      onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) onFile(file);
      }} />
  </label>;
}
