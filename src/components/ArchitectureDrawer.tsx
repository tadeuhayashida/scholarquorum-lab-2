/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import type { FixturesBundle, HealthReport } from '../types';
import { formatBytes, shortDigest } from '../utils/format';

interface ArchitectureDrawerProps {
  open: boolean;
  onClose: () => void;
  health: HealthReport | null;
  fixtures: FixturesBundle | null;
}

export const ArchitectureDrawer: React.FC<ArchitectureDrawerProps> = ({
  open,
  onClose,
  health,
  fixtures,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
      role="presentation"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="architecture-drawer-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l border-slate-200 bg-white shadow-xl"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <p className="text-xs text-slate-500">Pinned contracts, setup &amp; disclosures</p>
            <h2 id="architecture-drawer-title" className="mt-0.5 text-lg font-bold text-slate-900">
              Architecture, Setup &amp; Attribution
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close architecture drawer"
            className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-6 p-6 text-xs leading-relaxed text-slate-700">
          <section>
            <h3 className="text-sm font-semibold text-slate-900">
              Strict Component Boundaries
            </h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              <li>
                <strong>ScholarQuorum Lab (this app):</strong> React + Express studio generating
                isolated server-side Ed25519 keys, calling Gemini via{' '}
                <code className="font-mono">@google/genai</code>, enforcing rate limits and USD
                budget guards, and validating all events and artifacts.
              </li>
              <li>
                <strong>scholarquorum-core (external):</strong> Go + unmodified CometBFT v0.40.1
                scientific ledger with zero economic layer (exactly 8 allowed event types:
                source, run, claim, reuse, review, challenge, correction, withdrawal).
              </li>
              <li>
                <strong>Private Python Worker (external):</strong> Astropy 8.0.3 + NumPy 2.6.0
                accepting only closed declarative <code className="font-mono">kepler-bls-v1</code>{' '}
                manifests over OIDC / bearer / localhost-only auth. Holds zero signing keys and
                zero Gemini credentials.
              </li>
            </ul>
          </section>

          <section>
            <h3 className="text-sm font-semibold text-slate-900">
              Service Readiness Snapshot
            </h3>
            {health ? (
              <dl className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                {Object.values(health.services).map((svc) => (
                  <div key={svc.label} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <dt className="font-semibold text-slate-900">{svc.label}</dt>
                    <dd className="font-mono text-[11px] text-slate-600">{svc.detail}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-2 text-slate-500">Health check unavailable.</p>
            )}
            {health && (
              <p className="mt-2 text-[11px] text-slate-500">{health.storage_note}</p>
            )}
          </section>

          <section>
            <h3 className="text-sm font-semibold text-slate-900">
              Environment Setup (Self-Hosted &amp; Cloud Run)
            </h3>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-slate-900 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
{`# Server-only secrets & external endpoints (see .env.example)
GEMINI_API_KEY="YOUR_SERVER_KEY"
GEMINI_MODEL="gemini-3.5-flash-lite"

CORE_BASE_URL="https://core.example.org"
CORE_CHAIN_ID="sq-demo-20270107-01"
CORE_GENESIS_SHA256="d4bba4faaeaf94fb9fc6c83dec00be4e102aa12866d2d4d98f647a0dc29523da"

WORKER_BASE_URL="https://worker.example.run.app"
REPLAY_WORKER_URL="https://replay-worker.example.run.app"
WORKER_AUTH_MODE="oidc"  # oidc | bearer | none (localhost only)

ARTIFACT_PRIMARY_URL="https://artifacts.example.org"
ARTIFACT_MIRROR_URL="https://artifacts-mirror.example.org"

HOSTED_DEMO="true"
MAX_INVESTIGATION_GEMINI_CALLS="8"
PROJECT_SOFT_CAP_USD="35"
PROJECT_HARD_CAP_USD="40"`}
            </pre>
          </section>

          {fixtures && (
            <section>
              <h3 className="text-sm font-semibold text-slate-900">
                Reference Artifact Sizes &amp; SHA-256 Digests
              </h3>
              <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Artifact</th>
                      <th className="px-3 py-2 text-right font-semibold">Bytes</th>
                      <th className="px-3 py-2 font-semibold">SHA-256</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {fixtures.artifacts_table.map((row) => (
                      <tr key={row.role}>
                        <td className="px-3 py-2 font-sans text-slate-800">{row.name}</td>
                        <td className="px-3 py-2 text-right text-slate-700">
                          {formatBytes(row.bytes)}
                        </td>
                        <td className="px-3 py-2 text-slate-600" title={row.sha256}>
                          {shortDigest(row.sha256, 12, 8)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                Total: {formatBytes(fixtures.benchmarks.total_artifact_bytes)} · Reusable subset downloaded by Agent B (series + A scores): {formatBytes(fixtures.benchmarks.reusable_subset_bytes)} · compat_sha256:{' '}
                <code className="font-mono">{shortDigest(fixtures.reference_digests.compat_sha256, 12, 6)}</code>
              </p>
            </section>
          )}

          <section className="border-t border-slate-200 pt-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Scientific Data Attribution &amp; License Disclosures
            </h3>
            <ul className="mt-2 space-y-1.5 text-slate-600">
              <li>
                <strong className="text-slate-800">NASA Kepler Mission / MAST:</strong> KIC
                11904151, Q3 DR25 long cadence (<code className="font-mono">kplr011904151-2009350155506_llc.fits</code>, 466,560 B) from STScI MAST and public AWS S3 mirror.
              </li>
              <li>
                <strong className="text-slate-800">Discovery paper:</strong> Batalha, N. M., et al.
                (2011), <em>Kepler’s First Rocky Planet: Kepler-10b</em>, ApJ 729(1), 27, DOI{' '}
                <code className="font-mono">10.1088/0004-637X/729/1/27</code>,{' '}
                <code className="font-mono">arXiv:1102.0605v1</code>.
              </li>
              <li>
                <strong className="text-slate-800">License:</strong> Apache-2.0 covers original
                ScholarQuorum Lab code and documentation only. External dependencies include
                CometBFT v0.40.1 (Apache-2.0), Astropy 8.0.3 / NumPy 2.6.0 (BSD-3-Clause), and{' '}
                <code className="font-mono">@google/genai</code> (Apache-2.0).
              </li>
            </ul>
          </section>
        </div>
      </aside>
    </div>
  );
};
