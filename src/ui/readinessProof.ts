import type { ProviderStatus, CloudReadiness } from '../ai/cloud';
import { modelsVerified } from '../ai/client';
import type { LocalReadiness } from '../ai/types';
import type { Readiness } from './useReadiness';

export const CLOUD_ROUTES = ['gemini', 'gemini-fallback', 'groq', 'cloudflare', 'openrouter'] as const;
export const CLOUD_TARGET = 4;

export function localCount(report: LocalReadiness | null): number {
  return ['router', 'nli', 'qa'].filter(stage => report?.checks.some(c =>
    c.stage === stage && (c.state === 'ready' ||
      (stage === 'qa' && report.profile === 'compact' && c.state === 'verified-unloaded')))).length;
}

export function routeRows(result: CloudReadiness | null): ProviderStatus[] {
  if (!result?.gateway || (result.rateLimited && !result.providers.length)) return [];
  return CLOUD_ROUTES.map(name => result.providers.find(p => p.name === name) ?? { name, state: 'not-configured' });
}

export function cloudCount(result: CloudReadiness | null): number {
  return result?.unverified ? 0 : routeRows(result).filter(p => p.state === 'ready').length;
}

export function needsCloudCheck(result: CloudReadiness): boolean {
  return result.gateway && (!!result.rateLimited || cloudCount(result) < CLOUD_TARGET);
}

export function readinessProof({ local, cloud }: Readiness) {
  return {
    localReady: localCount(local.report),
    cloudReady: cloudCount(cloud.result),
    ready: local.state === 'done' && modelsVerified(local.report) &&
      cloud.state === 'done' && !!cloud.result?.gateway && !needsCloudCheck(cloud.result),
  };
}
