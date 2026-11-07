import { useCallback, useEffect, useRef, useState } from 'react';
import { currentStrings } from '../i18n';
import { MailApiError, moveThreadToInboxRequest, postThreadAction, trashThread, undoTrashRequest } from './api';
import type { MailView } from './view-route';

// SPEC-3/R-17, R-18, R-26, DSN-1/RZ-61: thao tác xóa, Undo, Restore, Not spam, Move to Inbox trên một hội thoại.
export type ThreadAction = 'trash' | 'restore' | 'notSpam' | 'moveToInbox';

// SPEC-3/R-17: Trash chỉ có Restore, không có xóa vĩnh viễn; R-26: Imported không xóa được, chỉ chuyển về Inbox; R-18: Spam có Not spam và xóa.
export const actionsForView: Record<MailView, ThreadAction[]> = {
  inbox: ['trash'],
  sent: ['trash'],
  spam: ['notSpam', 'trash'],
  trash: ['restore'],
  imported: ['moveToInbox'],
};

export const actionLabel = (action: ThreadAction): string => (action === 'trash' ? currentStrings().mailActions.delete : currentStrings().mailActions[action]);

// Server giữ hạn Undo 10 giây (giây thứ 10 còn dùng được, quá thì 410); thanh ẩn sau 10,5 giây để nút còn ở đúng giây thứ 10 và chắc chắn mất trước giây thứ 11.
export const UNDO_VISIBLE_MS = 10_500;

// Trả undoToken khi xóa, các thao tác khác không trả gì.
export async function runThreadAction(action: ThreadAction, threadId: string, view: MailView): Promise<string | undefined> {
  switch (action) {
    case 'trash':
      return trashThread(threadId, view);
    case 'restore':
      await postThreadAction(threadId, 'restore');
      return undefined;
    case 'notSpam':
      await postThreadAction(threadId, 'not-spam');
      return undefined;
    case 'moveToInbox':
      await moveThreadToInboxRequest(threadId);
      return undefined;
  }
}

export const undoTrash = undoTrashRequest;

export function actionErrorMessage(error: unknown): string {
  const messages = currentStrings().mailActions.errors;
  if (error instanceof MailApiError) {
    if (error.status === 404) return messages.notFound;
    if (error.status === 409) return messages.conflict;
    if (error.status === 503) return messages.unavailable;
  }
  return messages.unexpected;
}

interface Handlers {
  // Thao tác thành công (xóa hay Restore, Not spam, Move to Inbox).
  onMoved: (threadId: string, action: ThreadAction) => void;
  // Undo thành công: hội thoại trở lại view.
  onUndone: (threadId: string) => void;
}

// Undo chỉ nằm trong state của màn hình đang mở: tải lại trang hay rời màn hình làm mất token (SPEC-3/R-17, DSN-1/RZ-61).
export function useThreadActions(view: MailView, handlers: Handlers) {
  const [undo, setUndo] = useState<{ threadId: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const alive = useRef(true);
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const perform = async (action: ThreadAction, threadId: string) => {
    setBusy(true);
    setError(undefined);
    try {
      const token = await runThreadAction(action, threadId, view);
      if (!alive.current) return;
      if (token !== undefined) setUndo({ threadId, token });
      latest.current.onMoved(threadId, action);
    } catch (failure) {
      if (alive.current) setError(actionErrorMessage(failure));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const undoLast = async () => {
    if (undo === null) return;
    setBusy(true);
    setError(undefined);
    try {
      await undoTrash(undo.token);
      if (!alive.current) return;
      setUndo(null);
      latest.current.onUndone(undo.threadId);
    } catch (failure) {
      if (!alive.current) return;
      // 410: Undo hết hạn ở server, chỉ ẩn thanh và không báo gì.
      if (failure instanceof MailApiError && failure.status === 410) setUndo(null);
      else setError(actionErrorMessage(failure));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  // Ổn định giữa các lần render: UndoBar đặt hạn theo hàm này.
  const dismissUndo = useCallback(() => setUndo(null), []);

  return { undo, busy, error, perform, undoLast, dismissUndo };
}
