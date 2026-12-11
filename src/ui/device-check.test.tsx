// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BenchUnavailableError, type BenchResult } from '../ai/bench';
import { AiStatus } from './AiStatus';
import { DeviceCheckPanel, deviceCheckFileName } from './DeviceCheckPanel';

function sampleResult(overrides: Partial<BenchResult> = {}): BenchResult {
  return {
    harness: 'r3-device-check-1',
    build: 'production',
    settings: 'round3',
    profile: 'compact',
    device: {
      userAgent: 'Mozilla/5.0 Android 14 Chrome/131',
      deviceMemoryGb: 4,
      cores: 8,
      webgpu: false,
      online: true,
    },
    download: {
      modelBytes: 116_000_000,
      runtimeBytes: 0,
      cachedModelBytes: 116_000_000,
      fromCache: false,
    },
    timings: {
      coldLoadMs: 14200,
      perModelLoadMs: { minilm: 3200, deberta: 11000 },
      requestMs: [380, 410, 440],
    },
    memory: { jsHeapUsedMb: 192, jsHeapLimitMb: 512 },
    outputHash: 'abc1234567890def1122334455667788',
    ok: true,
    lastStep: 'Done',
    startedAt: '2026-12-10T01:00:00Z',
    finishedAt: '2026-12-10T01:00:20Z',
    ...overrides,
  };
}

describe('Improvement 3 — Device check UI', () => {
  afterEach(() => {
    cleanup();
    delete window.__briefReadyBenchRunner;
  });

  it('opens from AiStatus, explains data use, tracks progress, displays table + runtime note, and copies JSON/summary', async () => {
    const user = userEvent.setup();
    const res = sampleResult();
    window.__briefReadyBenchRunner = vi.fn(async (_settings, opts) => {
      opts?.onProgress?.('Checking the model cache', 5);
      opts?.onProgress?.('Loading the on-device models', 40);
      opts?.onProgress?.('Running request 1 of 3', 70);
      opts?.onProgress?.('Done', 100);
      return res;
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const onOpen = vi.fn();
    render(
      <AiStatus
        readiness={{
          local: { state: 'done', progress: null, report: null, retrying: false },
          cloud: { state: 'done', result: null, retrying: false },
          chrome: false,
          refresh: vi.fn(),
        }}
        onOpenDeviceCheck={onOpen}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Run device check' }));
    expect(onOpen).toHaveBeenCalledTimes(1);

    cleanup();
    render(<DeviceCheckPanel onClose={vi.fn()} />);

    expect(screen.getByText(/Uses about 120–250 MB of data the first time/i)).toBeTruthy();
    await user.click(screen.getByLabelText(/Start cold/i));
    await user.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(() => expect(screen.getByText('Device check complete.')).toBeTruthy());
    expect(screen.getByText(/runtime: loaded by the worker, 26.9 MB file/i)).toBeTruthy();
    expect(screen.getByText(/116.0 MB downloaded/i)).toBeTruthy();
    expect(screen.getByText(/abc1234567890def/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Copy results (JSON)' }));
    expect(writeText).toHaveBeenCalledWith(JSON.stringify(res, null, 2));

    await user.click(screen.getByRole('button', { name: 'Copy summary' }));
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it('supports Cancel while running, partial failure with Copy JSON enabled, and BenchUnavailableError', async () => {
    const user = userEvent.setup();
    window.__briefReadyBenchRunner = vi.fn(
      (_settings, opts) =>
        new Promise<BenchResult>((_resolve, reject) => {
          opts?.onProgress?.('Loading the on-device models', 20);
          opts?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );

    render(<DeviceCheckPanel onClose={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText('Loading the on-device models')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Device check cancelled.')).toBeTruthy();

    // Partial failure still shows Copy results (JSON)
    window.__briefReadyBenchRunner = vi.fn(async () =>
      sampleResult({
        ok: false,
        lastStep: 'Loading the on-device models',
        error: 'Ran out of memory while loading DeBERTa',
        outputHash: '',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText(/Ran out of memory while loading DeBERTa/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy results (JSON)' })).toBeTruthy();

    // BenchUnavailableError
    window.__briefReadyBenchRunner = vi.fn(async () => {
      throw new BenchUnavailableError('No WebAssembly support in this browser.');
    });
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText('No WebAssembly support in this browser.')).toBeTruthy();
  });

  it('formats Device check JSON filename and downloads exact BenchResult JSON (B6)', async () => {
    const user = userEvent.setup();
    const withCommit = sampleResult({
      build: 'briefready-production@17c3a9f045db',
      finishedAt: '2026-12-12T01:05:00Z',
    });
    expect(deviceCheckFileName(withCommit)).toBe('briefready-device-check-17c3a9f045db-20261212-0105.json');
    expect(deviceCheckFileName(sampleResult())).toBe('briefready-device-check-production-20261210-0100.json');

    window.__briefReadyBenchRunner = vi.fn(async () => withCommit);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    let capturedBlob: Blob | null = null;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return 'blob:mock-device-check';
    });
    URL.revokeObjectURL = vi.fn();
    let clickedDownload = '';
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function mockClick() {
      clickedDownload = this.download;
    };

    try {
      render(<DeviceCheckPanel onClose={vi.fn()} />);
      await user.click(screen.getByRole('button', { name: 'Start' }));
      await waitFor(() => expect(screen.getByText('Device check complete.')).toBeTruthy());

      await user.click(screen.getByRole('button', { name: 'Download JSON' }));
      expect(clickedDownload).toBe('briefready-device-check-17c3a9f045db-20261212-0105.json');
      expect(capturedBlob).toBeTruthy();
      expect(await capturedBlob!.text()).toBe(JSON.stringify(withCommit, null, 2));
    } finally {
      HTMLAnchorElement.prototype.click = origClick;
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
