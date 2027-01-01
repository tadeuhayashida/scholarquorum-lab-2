/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { HealthReport } from '../types';

interface ServiceStatusBannerProps {
  health: HealthReport | null;
  loading: boolean;
  onOpenArchitecture: () => void;
}

export const ServiceStatusBanner: React.FC<ServiceStatusBannerProps> = ({
  health,
  loading,
  onOpenArchitecture,
}) => {
  if (loading && !health) {
    return (
      <div
        role="status"
        className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600 sm:px-6"
      >
        <div className="mx-auto max-w-[1280px]">Checking external service readiness...</div>
      </div>
    );
  }

  if (!health) {
    return (
      <div
        role="alert"
        className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 sm:px-6"
      >
        <div className="mx-auto max-w-[1280px]">
          Unable to read backend readiness from <code className="font-mono">/api/health</code>.
        </div>
      </div>
    );
  }

  const serviceList = [
    health.services.gemini,
    health.services.core,
    health.services.worker,
    health.services.replay_worker,
    health.services.artifact_primary,
    health.services.artifact_mirror,
  ];
  const connected = serviceList.filter((s) => s.configured && s.reachable);
  const missing = serviceList.filter((s) => !s.configured || !s.reachable);

  const isFullyLive = health.mode === 'live' && missing.length === 0;

  if (isFullyLive) {
    return (
      <div
        role="status"
        className="border-b border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs text-teal-900 sm:px-6"
      >
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="font-semibold">Live services connected:</strong>{' '}
            {connected.map((s) => s.label).join(' · ')}
          </span>
          <span className="font-mono tabular-nums text-teal-800">
            Model {health.gemini_model} · Cap {health.max_investigation_gemini_calls} calls
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="border-b border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950 sm:px-6"
    >
      <div className="mx-auto flex max-w-[1280px] flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="leading-relaxed">
          <strong className="font-semibold">
            {health.mode === 'offline_preview'
              ? 'Offline reference preview — no live runs simulated.'
              : 'Degraded mode — some external services are unconfigured.'}
          </strong>{' '}
          {connected.length > 0 && (
            <span>
              Ready: {connected.map((s) => s.label).join(', ')}.{' '}
            </span>
          )}
          <span>
            Unconfigured or unreachable: {missing.map((s) => s.label).join(', ')}.
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenArchitecture}
          className="self-start whitespace-nowrap shrink-0 font-semibold text-amber-900 underline underline-offset-4 hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 cursor-pointer sm:self-auto"
        >
          View setup guide
        </button>
      </div>
    </div>
  );
};
