import { useCallback, useEffect, useState } from 'react';
import { type AliasStep, type ApiFailure, listAliasSteps, retryAlias } from '../api';
import { currentStrings, useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Skeleton } from '../../ui/Skeleton';
import './dialogs.css';

const HUB_REFUSALS = new Set(['HUB_FULL', 'NO_HUB_CAPACITY', 'HUB_UNAVAILABLE', 'RESEND_HUB_CHANGE_REFUSED']);

// SPEC-6/R-15, UI-19, UI-23: chữ của dòng lỗi theo lỗi của API thử lại.
function retryErrorText(failure: ApiFailure): string | undefined {
  const { errors } = currentStrings().admin.accounts.steps;
  if (failure.status === 401) return undefined;
  if (failure.code === 'PROCESSING') return errors.processing;
  if (failure.code === 'ACCOUNT_NOT_SETUP_INCOMPLETE') return errors.notSetupIncomplete;
  if (failure.code !== undefined && HUB_REFUSALS.has(failure.code)) return errors.hubFull;
  if (failure.status === 404) return errors.notFound;
  return errors.unexpected;
}

interface Props {
  accountId: string;
  onClose: () => void;
}

// SPEC-6/R-15: popup bốn trạng thái (đang tải S-41, danh sách S-42, lỗi tải S-43, đang thử lại S-44).
export function AliasStepsDialog({ accountId, onClose }: Props) {
  const strings = useStrings();
  const text = strings.admin.accounts.steps;
  const [items, setItems] = useState<AliasStep[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string>();

  const load = useCallback(async () => {
    setItems(undefined);
    setLoadFailed(false);
    try {
      setItems((await listAliasSteps(accountId)).steps);
    } catch (failure) {
      if ((failure as ApiFailure).status !== 401) setLoadFailed(true);
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  const retry = async () => {
    setRetryError(undefined);
    setRetrying(true);
    try {
      await retryAlias(accountId);
      setRetrying(false);
      void load();
    } catch (failure) {
      // SPEC-6/R-15 X-70: server từ chối thì giữ danh sách và hiện một dòng lỗi.
      setRetryError(retryErrorText(failure as ApiFailure));
      setRetrying(false);
    }
  };

  return (
    <div className="dialog-overlay">
      <div role="dialog" aria-modal="true" aria-labelledby="alias-steps-title" className="dialog-box">
        <h2 id="alias-steps-title">{text.title}</h2>
        {items === undefined && !loadFailed && <Skeleton label={strings.loadingSession} />}
        {loadFailed && <ErrorBanner message={text.loadFailed} retryLabel={strings.admin.common.retry} onRetry={() => void load()} />}
        {items !== undefined && (
          <ul className="alias-steps">
            {items.map((item) => (
              <li key={item.step} aria-label={item.step}>
                <span>{item.step}</span> <span>{item.status === 'done' ? text.results.done : item.status === 'failed' ? text.results.failed : ''}</span>
                {item.error !== null && <span> {item.error}</span>}
              </li>
            ))}
          </ul>
        )}
        {retryError !== undefined && <ErrorBanner message={retryError} />}
        <div className="admin-form-actions">
          {items !== undefined && (
            <Button variant="primary" disabled={retrying} onClick={() => void retry()}>
              {text.retry}
            </Button>
          )}
          <Button onClick={onClose}>{strings.admin.common.close}</Button>
        </div>
      </div>
    </div>
  );
}
