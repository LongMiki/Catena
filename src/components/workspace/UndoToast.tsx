import { useEffect } from 'react';
import { useCatenaStore } from '../../store/useCatenaStore';
import { runWorkspaceAction } from './workspaceActions';

/** Visible undo for bulk actions, in the Claude manner: act, then offer a way back. */
export function UndoToast() {
  const toast = useCatenaStore((state) => state.undoToast);
  const setUndoToast = useCatenaStore((state) => state.setUndoToast);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setUndoToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast, setUndoToast]);
  if (!toast) return null;
  return <div className="catena-undo-toast" role="status" data-testid="undo-toast">
    <span>已{toast.label}{toast.count > 1 ? ` · ${toast.count} 张` : ''}</span>
    <button data-testid="undo-toast-undo" className="catena-undo-action"
      onClick={() => { runWorkspaceAction('history.undo'); setUndoToast(null); }}>撤销这次</button>
    <button className="catena-undo-close" aria-label="关闭提示" onClick={() => setUndoToast(null)}>×</button>
  </div>;
}
