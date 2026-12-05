interface StatusBannersProps {
  storageOk: boolean;
  engineError: string | null;
  onRetryReview: () => void;
  onCopyRawText: () => void;
  onDismissError: () => void;
}

export function StatusBanners({
  storageOk,
  engineError,
  onRetryReview,
  onCopyRawText,
  onDismissError,
}: StatusBannersProps) {
  return (
    <>
      {!storageOk ? (
        <div className="notice-well notice-well--warn" role="status">
          <span>
            Browser session storage is unavailable here. Your edits still work in memory until you close this tab.
          </span>
        </div>
      ) : null}

      {engineError ? (
        <div className="notice-well notice-well--error" role="alert">
          <span>{engineError}</span>
          <div className="notice-well__actions">
            <button type="button" className="btn btn--secondary" onClick={onRetryReview}>
              Try again
            </button>
            <button type="button" className="btn btn--quiet" onClick={onCopyRawText}>
              Copy my text
            </button>
            <button type="button" className="btn btn--quiet" onClick={onDismissError}>
              Dismiss
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
