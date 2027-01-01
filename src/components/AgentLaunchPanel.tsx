/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Play, Search, RefreshCw, ShieldCheck } from 'lucide-react';
import type { HealthReport, NetworkProfile } from '../types';
import { shortDigest } from '../utils/format';

interface AgentLaunchPanelProps {
  health: HealthReport | null;
  networks: NetworkProfile[];
  selectedNetworkId: string;
  onSelectNetwork: (id: string) => void;
  operator: string;
  onOperatorChange: (val: string) => void;
  isBusy: boolean;
  onStartLive: () => void;
  onExploreVerified: () => void;
  onRunReplay: () => void;
  onBootstrapSource: () => void;
  modeNotice: { tone: 'info' | 'error' | 'ok'; text: string } | null;
  referenceGenesisSha: string;
}

export const AgentLaunchPanel: React.FC<AgentLaunchPanelProps> = ({
  health,
  networks,
  selectedNetworkId,
  onSelectNetwork,
  operator,
  onOperatorChange,
  isBusy,
  onStartLive,
  onExploreVerified,
  onRunReplay,
  onBootstrapSource,
  modeNotice,
  referenceGenesisSha,
}) => {
  const activeNetwork = networks.find((n) => n.id === selectedNetworkId) ?? networks[0] ?? null;
  const liveReady =
    Boolean(health?.services.gemini.configured) &&
    Boolean(health?.services.core.reachable) &&
    Boolean(health?.services.worker.reachable);
  const replayReady = Boolean(health?.services.replay_worker.reachable);

  return (
    <section
      id="investigation"
      aria-labelledby="research-question-heading"
      className="border-b border-slate-200 bg-white"
    >
      <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:items-start lg:py-12">
        <div className="lg:col-span-7 flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-teal-800">Kepler-10 b Benchmark</span>
            <span aria-hidden="true">·</span>
            <span>KIC 11904151 (Q3 DR25)</span>
            <span aria-hidden="true">·</span>
            <span>Batalha et al. (2011)</span>
          </div>

          <h1
            id="research-question-heading"
            className="text-3xl font-bold leading-tight tracking-tight text-slate-900 sm:text-4xl lg:text-[2.6rem]"
          >
            Can a second researcher correct a plausible result without repeating the entire investigation?
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-slate-600">
            Two isolated Gemini research agents operate with separate server-side Ed25519 keys.
            Agent A searches a restricted 1.0–5.0 day window and commits a plausible double-period
            claim (<span className="font-mono tabular-nums text-slate-900">1.6749 d</span>).
            Agent B discovers and verifies those artifacts, computes only the missing sub-day gap
            (<span className="font-mono tabular-nums text-slate-900">5000..9999</span>), and
            commits a challenge and correction recovering{' '}
            <span className="font-mono tabular-nums text-slate-900">0.8375 d</span>.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onStartLive}
              disabled={isBusy}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer whitespace-nowrap"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              {liveReady ? 'Start live investigation' : 'Start live run'}
            </button>

            <button
              type="button"
              onClick={onExploreVerified}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer whitespace-nowrap"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              Explore verified results
            </button>

            <button
              type="button"
              onClick={onRunReplay}
              disabled={isBusy}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {replayReady ? 'Run independent replay' : 'Independent replay'}
            </button>
          </div>

          {modeNotice && (
            <div
              role={modeNotice.tone === 'error' ? 'alert' : 'status'}
              className={`rounded-md border px-4 py-3 text-sm leading-relaxed ${
                modeNotice.tone === 'error'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : modeNotice.tone === 'ok'
                    ? 'border-teal-300 bg-teal-50 text-teal-950'
                    : 'border-slate-200 bg-slate-50 text-slate-800'
              }`}
            >
              {modeNotice.text}
            </div>
          )}
        </div>

        <aside
          aria-label="Create research agent configuration"
          className="lg:col-span-5 rounded-lg border border-slate-200 bg-slate-50/70 p-5"
        >
          <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">Create research agent</h2>
            <span className="text-xs font-mono text-slate-500">
              Ed25519 · Server-side
            </span>
          </div>

          <div className="flex flex-col gap-4">
            <div>
              <label
                htmlFor="network-profile-select"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Network profile
              </label>
              <select
                id="network-profile-select"
                value={selectedNetworkId}
                onChange={(e) => onSelectNetwork(e.target.value)}
                className="min-h-[40px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              >
                {networks.length > 0 ? (
                  networks.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label} ({n.chain_id})
                    </option>
                  ))
                ) : (
                  <option value="offline-fixture">
                    Reference fixture · sq-demo-20270107-01 (offline)
                  </option>
                )}
              </select>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-y border-slate-200 py-3 text-xs">
              <div>
                <dt className="text-slate-500">Chain ID</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 truncate">
                  {activeNetwork?.chain_id ?? 'sq-demo-20270107-01'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Genesis SHA-256</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900">
                  {shortDigest(activeNetwork?.genesis_sha256 ?? referenceGenesisSha, 12, 4)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Committed height</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  {activeNetwork?.status?.committed_height ?? 'Offline (fixture H=8)'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Validator quorum</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  {activeNetwork?.status
                    ? `${activeNetwork.status.commit_threshold}/${activeNetwork.status.validators_count}`
                    : '3/4 (reference)'}
                </dd>
              </div>
            </dl>

            <div>
              <label
                htmlFor="operator-label-input"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Operator label (recorded publicly in events)
              </label>
              <input
                id="operator-label-input"
                type="text"
                maxLength={48}
                value={operator}
                onChange={(e) => onOperatorChange(e.target.value)}
                placeholder="lab-visitor"
                className="min-h-[40px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              />
            </div>

            {activeNetwork?.verified && (
              <button
                type="button"
                onClick={onBootstrapSource}
                disabled={isBusy}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-md border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Verify &amp; bootstrap source (S) on chain
              </button>
            )}

            <p className="text-[12px] leading-relaxed text-slate-600">
              <strong className="font-semibold text-slate-800">Privacy &amp; cost notice:</strong>{' '}
              Live runs send the research question, cited p.3 abstract excerpt, and verified
              worker summaries to <span className="font-mono">{health?.gemini_model ?? 'gemini-3.5-flash-lite'}</span>{' '}
              (hard ceiling: <span className="font-mono tabular-nums">{health?.max_investigation_gemini_calls ?? 8}</span> calls per investigation).
              Signed public events and operator labels are committed to{' '}
              <span className="font-mono">scholarquorum-core</span>. Private signing keys never
              leave server memory.
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
};
