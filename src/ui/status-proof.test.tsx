// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AiStatus } from './AiStatus';
afterEach(cleanup);

it.each(['limited', 'unverified'] as const)('does not claim live AI readiness for a %s check', scenario => {
  const limited = scenario === 'limited';
  const { container } = render(<AiStatus readiness={{
    local: { state: 'off', report: null }, chrome: false,
    cloud: { state: 'done', retrying: limited, result: {
      gateway: true, rateLimited: limited, unverified: !limited,
      providers: [{ name: 'gemini', state: limited ? 'ready' : 'unverified' }],
    } },
  }} />);
  expect(container.querySelector('.ai-status__label')?.textContent).not.toBe('AI ready');
  if (limited) expect(container.textContent).toMatch(/last check|previous check/i);
});
