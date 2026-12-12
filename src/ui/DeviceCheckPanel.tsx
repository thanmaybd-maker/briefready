import { useEffect, useRef, useState } from 'react';
import { copyText } from '../utils/clipboard';
import {
  BenchUnavailableError,
  benchSummary,
  executeDeviceCheck,
  type BenchResult,
  type BenchSettings,
} from './benchRunner';

interface DeviceCheckPanelProps {
  onClose: () => void;
}

const MODEL_STAGE_LABEL: Record<string, string> = {
  minilm: 'MiniLM',
  deberta: 'DeBERTa-v3',
  roberta: 'RoBERTa-SQuAD2',
};

const fmtMb = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;
const fmtSec = (ms: number | undefined) => (ms === undefined ? '—' : `${(ms / 1000).toFixed(1)} s`);

/**
 * Formats the Device check export filename as `briefready-device-check-<commit>-<yyyymmdd-hhmm>.json`
 * using the build commit suffix and UTC completion timestamp.
 */
export function deviceCheckFileName(result: BenchResult, now: Date = new Date()): string {
  const rawCommit = result.build.includes('@') ? result.build.split('@').slice(1).join('@') : result.build;
  const commit = rawCommit.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'local';
  const parsed = new Date(result.finishedAt || result.startedAt);
  const dt = Number.isNaN(parsed.getTime()) ? now : parsed;
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}-` +
    `${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}`;
  return `briefready-device-check-${commit}-${stamp}.json`;
}

function downloadJsonFile(filename: string, content: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false;
  }
  try {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  } catch {
    return false;
  }
}

export function DeviceCheckPanel({ onClose }: DeviceCheckPanelProps) {
  const [settings, setSettings] = useState<BenchSettings>('round3');
  const [clearCache, setClearCache] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ step: string; percent: number } | null>(null);
  const [result, setResult] = useState<BenchResult | null>(null);
  const [unavailableError, setUnavailableError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'json' | 'summary' | 'download' | null>(null);
  const [manualCopy, setManualCopy] = useState<{ label: string; text: string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const manualRef = useRef<HTMLTextAreaElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !running) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, running]);

  useEffect(() => {
    if (!manualCopy || !manualRef.current) return;
    manualRef.current.focus();
    manualRef.current.select();
  }, [manualCopy]);

  useEffect(() => {
    if (!copiedKey) return;
    const t = window.setTimeout(() => setCopiedKey(null), 2000);
    return () => window.clearTimeout(t);
  }, [copiedKey]);

  const handleStart = async () => {
    if (running) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setUnavailableError(null);
    setStatusMessage(null);
    setResult(null);
    setManualCopy(null);
    setProgress({ step: clearCache ? 'Checking the model cache' : 'Loading the on-device models', percent: 0 });

    try {
      const res = await executeDeviceCheck(settings, {
        clearCache,
        signal: ctrl.signal,
        onProgress: (step, percent) => setProgress({ step, percent }),
      });
      setResult(res);
      setProgress(null);
      setStatusMessage(
        res.ok
          ? 'Device check complete.'
          : `Device check stopped at "${res.lastStep}": ${res.error ?? 'Unknown error.'}`,
      );
    } catch (err) {
      setProgress(null);
      if (err instanceof Error && err.name === 'AbortError') {
        setStatusMessage('Device check cancelled.');
      } else if (err instanceof BenchUnavailableError) {
        setUnavailableError(err.message);
      } else {
        setUnavailableError(err instanceof Error ? err.message : 'Device check could not start.');
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleCopy = async (kind: 'json' | 'summary') => {
    if (!result) return;
    const text = kind === 'json' ? JSON.stringify(result, null, 2) : benchSummary(result);
    const label = kind === 'json' ? 'JSON results' : 'summary';
    const status = await copyText(text);
    if (status === 'copied') {
      setManualCopy(null);
      setCopiedKey(kind);
    } else {
      setCopiedKey(null);
      setManualCopy({ label, text });
    }
  };

  const handleDownloadJson = () => {
    if (!result) return;
    const text = JSON.stringify(result, null, 2);
    const filename = deviceCheckFileName(result);
    if (downloadJsonFile(filename, text)) {
      setManualCopy(null);
      setCopiedKey('download');
    } else {
      setCopiedKey(null);
      setManualCopy({ label: 'JSON results', text });
    }
  };

  const requestAvg =
    result && result.timings.requestMs.length > 0
      ? `${Math.round(result.timings.requestMs.reduce((a, b) => a + b, 0) / result.timings.requestMs.length)} ms avg (${result.timings.requestMs.join(', ')} ms)`
      : '—';

  return (
    <section className="device-check pane-sheet" role="region" aria-labelledby="device-check-heading">
      <header className="device-check__head">
        <div>
          <h2 id="device-check-heading" ref={headingRef} tabIndex={-1} className="device-check__title">
            On-device AI device check
          </h2>
          <p className="device-check__note">
            Measures how fast the on-device AI runs on this device. Uses about 120–250 MB of data the first time. Use Wi-Fi.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--quiet"
          disabled={running}
          title={running ? 'Use Cancel to stop the check first' : undefined}
          onClick={onClose}
        >
          Close
        </button>
      </header>

      <div className="device-check__controls">
        <fieldset className="device-check__fieldset" disabled={running}>
          <legend>Settings profile</legend>
          <label className="device-check__radio">
            <input
              type="radio"
              name="bench-settings"
              value="round2"
              checked={settings === 'round2'}
              onChange={() => setSettings('round2')}
            />
            <span>Round 2</span>
          </label>
          <label className="device-check__radio">
            <input
              type="radio"
              name="bench-settings"
              value="round3"
              checked={settings === 'round3'}
              onChange={() => setSettings('round3')}
            />
            <span>Round 3</span>
          </label>
        </fieldset>

        <label className="device-check__cold">
          <input
            id="device-check-cold"
            type="checkbox"
            className="checklist-row__check"
            checked={clearCache}
            disabled={running}
            onChange={(e) => setClearCache(e.target.checked)}
          />
          <span>Start cold (clears the model cache)</span>
        </label>

        <div className="device-check__actions">
          <button
            type="button"
            className="btn btn--primary"
            disabled={running}
            onClick={() => void handleStart()}
          >
            {running ? 'Running…' : 'Start'}
          </button>
          {running ? (
            <button type="button" className="btn btn--secondary" onClick={handleCancel}>
              Cancel
            </button>
          ) : null}
        </div>
      </div>

      {running && progress ? (
        <div className="device-check__progress" role="status" aria-live="polite">
          <div className="device-check__progress-row">
            <span>{progress.step}</span>
            <span className="agate">{progress.percent}%</span>
          </div>
          <progress
            className="device-check__bar"
            max={100}
            value={progress.percent}
            aria-label="Device check progress"
          />
        </div>
      ) : null}

      {unavailableError ? (
        <p className="device-check__error" role="alert">
          {unavailableError}
        </p>
      ) : null}

      {statusMessage && (!result || result.ok) ? (
        <p className="device-check__status" role="status">
          {statusMessage}
        </p>
      ) : null}

      {result ? (
        <div className="device-check__results">
          {!result.ok ? (
            <div className="device-check__error" role="alert">
              <strong>Run did not finish:</strong> {result.error ?? 'Unknown error'} (stopped at “{result.lastStep}”). Partial measurements below can still be copied.
            </div>
          ) : null}

          <table className="device-check__table">
            <tbody>
              <tr>
                <th scope="row">Profile &amp; settings</th>
                <td>
                  {result.settings} ·{' '}
                  {result.profile === 'compact'
                    ? 'compact profile (mobile-optimised)'
                    : `${result.profile} profile`}{' '}
                  ({result.build})
                </td>
              </tr>
              <tr>
                <th scope="row">Threads &amp; isolation</th>
                <td>
                  {result.threads !== undefined
                    ? `${result.threads} ${result.threads === 1 ? 'thread' : 'threads'}`
                    : 'Not reported'}
                  {' · '}
                  Cross-origin isolated:{' '}
                  {result.device.crossOriginIsolated === undefined
                    ? 'unknown'
                    : result.device.crossOriginIsolated
                      ? 'yes'
                      : 'no'}
                </td>
              </tr>
              <tr>
                <th scope="row">Download size</th>
                <td>
                  {result.download.fromCache
                    ? `0.0 MB downloaded (cached ${fmtMb(result.download.cachedModelBytes)})`
                    : `${fmtMb(result.download.modelBytes)} downloaded (cache now ${fmtMb(result.download.cachedModelBytes)})`}
                  {' · '}runtime: loaded by the worker, 26.9 MB file ({fmtMb(result.download.runtimeBytes)} visible to page)
                </td>
              </tr>
              <tr>
                <th scope="row">Cold / warm load</th>
                <td>
                  Cold {fmtSec(result.timings.coldLoadMs)} · Warm {fmtSec(result.timings.warmLoadMs)}
                </td>
              </tr>
              {Object.keys(result.timings.perModelLoadMs).length > 0 ? (
                <tr>
                  <th scope="row">Per-model load</th>
                  <td>
                    {Object.entries(result.timings.perModelLoadMs)
                      .map(([k, v]) => `${MODEL_STAGE_LABEL[k] ?? k} ${fmtSec(v)}`)
                      .join(' · ')}
                  </td>
                </tr>
              ) : null}
              <tr>
                <th scope="row">Per-request inference</th>
                <td>{requestAvg}</td>
              </tr>
              <tr>
                <th scope="row">Memory (JS heap)</th>
                <td>
                  {result.memory.jsHeapUsedMb !== undefined
                    ? `${result.memory.jsHeapUsedMb.toFixed(0)} MB used${result.memory.jsHeapLimitMb ? ` / ${result.memory.jsHeapLimitMb.toFixed(0)} MB limit` : ''}`
                    : 'Not exposed by this browser'}
                </td>
              </tr>
              <tr>
                <th scope="row">Device &amp; browser</th>
                <td>
                  {result.device.deviceMemoryGb !== undefined
                    ? `${result.device.deviceMemoryGb} GB RAM bucket · `
                    : 'RAM not exposed by browser · '}
                  {result.device.cores ?? '?'} cores · WebGPU {result.device.webgpu ? 'yes' : 'no'} ·{' '}
                  <span className="device-check__ua">{result.device.userAgent}</span>
                </td>
              </tr>
              <tr>
                <th scope="row">Output hash</th>
                <td>
                  <code>{result.outputHash ? result.outputHash.slice(0, 16) : 'none'}</code>
                </td>
              </tr>
            </tbody>
          </table>

          <div className="device-check__export">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void handleCopy('json')}
            >
              {copiedKey === 'json' ? '✓ Copied JSON' : 'Copy results (JSON)'}
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={handleDownloadJson}
            >
              {copiedKey === 'download' ? '✓ Downloaded JSON' : 'Download JSON'}
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => void handleCopy('summary')}
            >
              {copiedKey === 'summary' ? '✓ Copied summary' : 'Copy summary'}
            </button>
          </div>

          {manualCopy ? (
            <div className="manual-copy-box" role="region" aria-label={`Manual copy fallback for ${manualCopy.label}`}>
              <div className="manual-copy-box__head">
                <label htmlFor="device-check-manual-copy" className="composer__label">
                  Clipboard access was blocked for {manualCopy.label}. Press Ctrl+C (or long-press and choose Copy):
                </label>
                <button type="button" className="btn btn--quiet" onClick={() => setManualCopy(null)}>
                  Close
                </button>
              </div>
              <textarea
                ref={manualRef}
                id="device-check-manual-copy"
                readOnly
                className="field-textarea"
                value={manualCopy.text}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
