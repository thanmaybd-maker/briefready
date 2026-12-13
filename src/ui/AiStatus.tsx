import { useEffect, useState } from 'react';
import type { ProviderStatus } from '../ai/cloud';
import type { LocalModelCheck } from '../ai/types';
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
  if (c.state === 'verified-unloaded') return 'Checked, then released to save memory on this device';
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
  const localReady = checks.filter((c) => c.state !== 'failed').length;
  const providers = cloud.result?.providers ?? [];
  const usable = providers.filter((p) => p.state === 'ready');
  const checking = local.state === 'checking' || cloud.state === 'checking' || Boolean(cloud.result?.rateLimited && providers.length === 0 && cloud.retrying);
  const rateLimitedPending = Boolean(cloud.result?.rateLimited && providers.length === 0);
  const problems = local.state === 'failed' || Boolean(cloud.result?.rateLimited)
    || providers.some(p => p.state !== 'ready' && p.state !== 'not-configured');

  const localSummary = local.state === 'off' ? 'on-device AI off' : local.state === 'checking' ? 'on-device models loading' : `${localReady} of 3 on-device models`;
  const cloudSummary = cloud.state === 'checking' ? 'checking cloud AI' : !cloud.result?.gateway ? 'no cloud AI' : `${usable.length} cloud AI ${usable.length === 1 ? 'provider' : 'providers'}`;
  const rulesOnly = !checking && localReady === 0 && usable.length === 0;
  const tone = checking ? 'checking' : problems ? 'warn' : rulesOnly ? 'idle' : 'ok';
  const retryingAny = Boolean(local.retrying || cloud.retrying || local.retryingNow || cloud.retryingNow);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const nextLocalAt = local.nextRetryAt ?? null;
  const nextCloudAt = cloud.nextRetryAt ?? null;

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
    <details className={`ai-status ai-status--${tone}`}>
      <summary className="ai-status__summary">
        <span className="ai-status__dot" aria-hidden="true" />
        <span className="ai-status__label">{checking ? 'Checking AI…' : problems ? 'AI: check status' : rulesOnly ? 'Rules only' : 'AI ready'}</span>
        <span className="visually-hidden">. Rules ready, {localSummary}, {cloudSummary}.</span>
      </summary>
      <div className="ai-status__panel" role="group" aria-label="AI readiness">
        <p className="ai-status__note">
          BriefReady checks these when it opens, with its own sample text, never yours. The rules always work, with or without them.
          {retryingAny ? ' Missing models retry automatically.' : ''}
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
            <li className="ai-status__row"><span>Cloud AI</span><span>Not set up for this site</span></li>
          ) : rateLimitedPending ? (
            <li className="ai-status__row"><span>Cloud AI</span><span>Status check busy{countdownSuffix(cloud.retryingNow, cloud.retrying, nextCloudAt, 15)}</span></li>
          ) : providers.map((p) => {
            const bad = p.state !== 'ready' && p.state !== 'not-configured' && p.state !== 'unverified';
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
                onClick={(e) => {
                  const details = e.currentTarget.closest('details');
                  const summary = details?.querySelector('summary');
                  if (summary instanceof HTMLElement) summary.focus();
                  if (details) details.open = false;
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
