import { useEffect, useRef, useState } from 'react';
import type { ProviderStatus } from '../ai/cloud';
import type { LocalModelCheck } from '../ai/types';
import { readinessProof, routeRows } from './readinessProof';
import type { Readiness } from './useReadiness';

const MODEL_NAME: Record<LocalModelCheck['stage'], string> = { router: 'Topic model (MiniLM)', nli: 'Wording model (DeBERTa)', qa: 'Answer model (RoBERTa)' };
const PROVIDER_NAME: Record<string, string> = { gemini: 'Gemini', 'gemini-fallback': 'Gemini, second model', groq: 'Groq', openrouter: 'OpenRouter', cloudflare: 'Cloudflare AI' };

const PROVIDER_STATE: Record<ProviderStatus['state'], string> = {
  ready: 'Ready',
  'not-configured': 'Not set up (no key on the gateway)',
  auth: 'Key rejected',
  quota: 'Quota busy',
  model: 'Model not found',
  timeout: 'Did not answer in time',
  'bad-output': 'Answered, but not in the expected format',
  error: 'Unreachable',
  unverified: 'Key set, not yet proven (gateway update pending)',
};

function modelLine(c: LocalModelCheck): string {
  if (c.state === 'ready') return 'Ready';
  if (c.state === 'verified-unloaded') return 'Verified, released to save memory';
  return `Failed${c.detail ? `: ${c.detail}` : ''}`;
}

/** One line for the masthead, a list behind it. Every row says plainly what works and what does not. */
export function AiStatus({
  readiness,
  onOpenDeviceCheck,
}: {
  readiness: Readiness;
  onOpenDeviceCheck?: () => void;
}) {
  const { local, cloud, chrome, refresh } = readiness;
  const checks = local.report?.checks ?? [];
  const { localReady, cloudReady, ready } = readinessProof(readiness);
  const providers = routeRows(cloud.result);
  const checking = local.state === 'checking' || cloud.state === 'checking';
  const rateLimitedPending = Boolean(cloud.result?.rateLimited && providers.length === 0);
  const localSummary = local.state === 'off' ? 'On-device AI off' : `${localReady}/3 local`;
  const cloudSummary = readiness.offline ? 'Offline' : cloud.state === 'checking' ? 'Checking cloud AI'
    : !cloud.result?.gateway ? 'No cloud gateway' : `${cloudReady}/5 cloud`;
  const rulesOnly = !checking && localReady === 0 && cloudReady === 0;
  const tone = checking ? 'checking' : ready ? 'ok' : rulesOnly ? 'idle' : 'warn';
  const retryingAny = Boolean(local.retrying || cloud.retrying || local.retryingNow || cloud.retryingNow);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const statusRef = useRef<HTMLDetailsElement>(null);
  const nextLocalAt = local.nextRetryAt ?? null;
  const nextCloudAt = cloud.nextRetryAt ?? null;

  function closeStatus() {
    const details = statusRef.current;
    if (!details?.open) return;
    details.open = false;
    details.querySelector('summary')?.focus({ preventScroll: true });
  }

  useEffect(() => {
    const details = statusRef.current;
    if (!details) return;
    const dismissOutside = (event: Event) => {
      // A short screen needs its own scroll area for the provider list.
      if (details.open && event.target instanceof Node && !details.contains(event.target)) details.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && details.open) {
        event.preventDefault();
        closeStatus();
      }
    };
    document.addEventListener('scroll', dismissOutside, true);
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('scroll', dismissOutside, true);
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  useEffect(() => {
    if (!nextLocalAt && !nextCloudAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [nextLocalAt, nextCloudAt]);

  const countdownSuffix = (retryingNow?: boolean, retrying?: boolean, targetAt?: number | null, fallbackSecs = 10): string => {
    if (retryingNow) return ' · Retrying now…';
    if (!retrying) return '';
    const secs = targetAt ? Math.max(1, Math.ceil((targetAt - nowMs) / 1000)) : fallbackSecs;
    return ` · Retrying in ${secs}s…`;
  };

  return (
    <details className={`ai-status ai-status--${tone}`} ref={statusRef}>
      <summary className="ai-status__summary">
        <span className="ai-status__dot" aria-hidden="true" />
        <span className="ai-status__label">{checking ? 'Checking AI…' : ready ? 'AI ready' : rulesOnly ? 'Rules only' : !cloud.result?.gateway && localReady === 3 ? 'Local AI ready' : 'AI: check status'}</span>
        <span className="visually-hidden">. Rules ready, {localSummary}, {cloudSummary}.</span>
      </summary>
      <div className="ai-status__panel" role="group" aria-label="AI readiness">
        <div className="ai-status__head">
          <strong>{localSummary} · {cloudSummary}</strong>
          <button type="button" className="btn btn--link" onClick={closeStatus} aria-label="Close AI status">Close</button>
        </div>
        <p className="ai-status__note">
          BriefReady checks these when it opens, with its own sample text, never yours. The rules always work, with or without them.
          {' '}Green requires all three local models and four cloud routes.
          {readiness.offline ? ' Checks resume when you reconnect.' : retryingAny ? ' Missing checks retry automatically.' : ''}
        </p>
        {cloud.result?.rateLimited && providers.length > 0 && (
          <p className="ai-status__note">Cloud status is from the last check. The service is busy{countdownSuffix(cloud.retryingNow, cloud.retrying, nextCloudAt, 15)}</p>
        )}
        <ul className="ai-status__list">
          <li className="ai-status__row ai-status__row--ok"><span>BriefReady rules</span><span>Ready</span></li>
          {local.state === 'off' ? (
            <li className="ai-status__row"><span>On-device models</span><span>Off in this browser</span></li>
          ) : local.state === 'checking' ? (
            <li className="ai-status__row ai-status__row--progress">
              <span className="ai-status__stage-wrap">
                <span>On-device models</span>
                {local.progress ? (
                  <progress
                    className="ai-status__progress"
                    max={100}
                    value={local.progress.pct ?? undefined}
                    aria-label="On-device model download progress"
                  />
                ) : null}
              </span>
              <span>
                {local.progress?.stage === 'router' || local.progress?.stage === 'nli' || local.progress?.stage === 'qa'
                  ? `Loading ${MODEL_NAME[local.progress.stage]}${local.progress.pct !== null ? ` · ${local.progress.pct}%` : '…'}`
                  : local.progress?.status || 'Loading and checking…'}
              </span>
            </li>
          ) : checks.length ? checks.map((c) => (
            <li key={c.stage} className={`ai-status__row ai-status__row--${c.state === 'failed' ? 'bad' : 'ok'}`}>
              <span>{MODEL_NAME[c.stage]}</span><span>{modelLine(c)}{c.state === 'failed' ? countdownSuffix(local.retryingNow, local.retrying, nextLocalAt, 10) : ''}</span>
            </li>
          )) : (
            <li className="ai-status__row ai-status__row--bad"><span>On-device models</span><span>Could not start{local.detail ? `: ${local.detail}` : ''}{countdownSuffix(local.retryingNow, local.retrying, nextLocalAt, 10)}</span></li>
          )}
          {cloud.state === 'checking' ? (
            <li className="ai-status__row"><span>Cloud AI</span><span>Checking…</span></li>
          ) : !cloud.result?.gateway ? (
            <li className="ai-status__row"><span>Cloud AI</span><span>{readiness.offline ? 'Waiting for a connection' : 'Not set up for this site'}</span></li>
          ) : rateLimitedPending ? (
            <li className="ai-status__row"><span>Cloud AI</span><span>Status check busy{countdownSuffix(cloud.retryingNow, cloud.retrying, nextCloudAt, 15)}</span></li>
          ) : providers.map((p) => {
            const bad = p.state !== 'ready';
            return (
              <li key={p.name} className={`ai-status__row ai-status__row--${p.state === 'ready' ? 'ok' : p.state === 'not-configured' || p.state === 'unverified' ? 'idle' : 'bad'}`}>
                <span>{PROVIDER_NAME[p.name] ?? p.name}{p.model ? <span className="ai-status__model"> {p.model}</span> : null}</span>
                <span>{PROVIDER_STATE[p.state]}{bad ? countdownSuffix(cloud.retryingNow, cloud.retrying, nextCloudAt, 10) : ''}</span>
              </li>
            );
          })}
          <li className="ai-status__row ai-status__row--idle"><span>Chrome built-in model</span><span>{chrome === null ? 'Checking…' : chrome ? 'Available' : 'Not downloaded (optional)'}</span></li>
        </ul>
        {refresh || onOpenDeviceCheck ? (
          <div className="ai-status__foot">
            {onOpenDeviceCheck ? (
              <button
                type="button"
                className="btn btn--link"
                onClick={() => {
                  closeStatus();
                  onOpenDeviceCheck();
                }}
              >
                Run device check
              </button>
            ) : null}
            {refresh ? (
              <button type="button" className="btn btn--quiet" onClick={refresh} disabled={checking || Boolean(local.retryingNow || cloud.retryingNow)}>
                {checking || local.retryingNow || cloud.retryingNow ? 'Checking…' : 'Refresh AI status'}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </details>
  );
}
