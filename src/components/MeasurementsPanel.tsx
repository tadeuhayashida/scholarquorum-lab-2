/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { FixturesBundle, LiveInvestigation, ReplayResponse } from '../types';
import { formatBytes, formatMs, formatNumber } from '../utils/format';

interface MeasurementsPanelProps {
  benchmarks: FixturesBundle['benchmarks'];
  liveInvestigation: LiveInvestigation | null;
  replayResult: ReplayResponse | null;
}

export const MeasurementsPanel: React.FC<MeasurementsPanelProps> = ({
  benchmarks,
  liveInvestigation,
  replayResult,
}) => {
  const isLive = Boolean(liveInvestigation && liveInvestigation.events.length > 0);
  const bAloneSavedPct = liveInvestigation
    ? liveInvestigation.grid_accounting.saved_b_alone_pct
    : 88.89;
  const abSavedPct = liveInvestigation
    ? liveInvestigation.grid_accounting.saved_ab_vs_repeat_pct
    : 47.06;

  return (
    <section
      id="measurements"
      aria-labelledby="measurements-heading"
      className="border-b border-slate-200 bg-[#f8fafc] py-10"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6">
        <div className="mb-6">
          <p className="text-xs font-medium text-slate-500">
            {isLive
              ? 'Measured during live investigation'
              : 'Reference local BLS benchmark (Windows AMD64 / Astropy 8.0.3 / NumPy 2.6.0)'}
          </p>
          <h2
            id="measurements-heading"
            className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
          >
            Accuracy, Grid Reuse &amp; Honest Wall-Time Comparison
          </h2>
        </div>

        {/* Lead with scientific accuracy & recovery */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="text-xs font-medium text-slate-500">Recovery vs. Batalha et al. (2011)</div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-teal-800">
              0.000005 <span className="text-xs font-normal text-slate-500">d</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              |0.8375 − 0.837495| d, within 1 grid step (0.0001 d).
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="text-xs font-medium text-slate-500">Evaluations avoided by Agent B</div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {bAloneSavedPct.toFixed(2)}%
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              40,001 reused / 45,001 total bins (computed 5,000).
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="text-xs font-medium text-slate-500">Combined A + B vs. repeating full</div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {abSavedPct.toFixed(2)}%
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              45,001 evaluated instead of 85,002 (40,001 saved).
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="text-xs font-medium text-slate-500">Full replay agreement (45,001 bins)</div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-teal-800">
              {replayResult
                ? replayResult.comparison.maxAbsDiff.toExponential(2)
                : benchmarks.full_replay.max_abs_diff.toFixed(1)}
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              {replayResult
                ? replayResult.comparison.passed
                  ? 'Live replay matched tolerance & peak 8375.'
                  : 'Live replay exceeded tolerance.'
                : 'Reference max |merged − replay| = 0.0 (peak 8375).'}
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Wall-time breakdown */}
          <div className="lg:col-span-7 overflow-x-auto rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Wall-time &amp; artifact accounting
            </h3>
            <table className="mt-3 w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4 font-medium">Component</th>
                  <th className="py-2 px-3 text-right font-medium">Reference</th>
                  <th className="py-2 pl-3 text-right font-medium">Live run</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                <tr>
                  <td className="py-2.5 pr-4 font-sans text-slate-700">BLS compute (Agent A)</td>
                  <td className="py-2.5 px-3 text-right text-slate-900">
                    {benchmarks.agent_a.local_bls_median_s.toFixed(4)} s
                  </td>
                  <td className="py-2.5 pl-3 text-right text-slate-500">
                    {liveInvestigation ? formatMs(liveInvestigation.timings.bls_compute_ms) : 'Not measured'}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans text-slate-700">BLS compute (Agent B gap)</td>
                  <td className="py-2.5 px-3 text-right text-slate-900">
                    {benchmarks.agent_b.local_bls_median_s.toFixed(4)} s
                  </td>
                  <td className="py-2.5 pl-3 text-right text-slate-500">Included above</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans text-slate-700">BLS compute (Full replay)</td>
                  <td className="py-2.5 px-3 text-right text-slate-900">
                    {benchmarks.full_replay.local_bls_median_s.toFixed(4)} s
                  </td>
                  <td className="py-2.5 pl-3 text-right text-slate-500">
                    {replayResult ? formatMs(replayResult.replay_bls_ms) : 'Not measured'}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans text-slate-700">Artifact download/upload</td>
                  <td className="py-2.5 px-3 text-right text-slate-500">
                    {formatBytes(benchmarks.reusable_subset_bytes)} reused
                  </td>
                  <td className="py-2.5 pl-3 text-right text-slate-500">
                    {liveInvestigation ? formatMs(liveInvestigation.timings.artifact_io_ms) : 'Unmeasured'}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans text-slate-700">SHA-256 verification</td>
                  <td className="py-2.5 px-3 text-right text-slate-500">
                    {formatBytes(benchmarks.total_artifact_bytes)} total
                  </td>
                  <td className="py-2.5 pl-3 text-right text-slate-500">
                    {liveInvestigation ? formatMs(liveInvestigation.timings.sha256_verify_ms) : 'Unmeasured'}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans text-slate-700">Block confirmation</td>
                  <td className="py-2.5 px-3 text-right text-slate-500">Unmeasured offline</td>
                  <td className="py-2.5 pl-3 text-right text-slate-500">
                    {liveInvestigation ? formatMs(liveInvestigation.timings.block_confirm_ms) : 'Unmeasured'}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans text-slate-700">Gemini inference</td>
                  <td className="py-2.5 px-3 text-right text-slate-500">Unmeasured offline</td>
                  <td className="py-2.5 pl-3 text-right text-slate-500">
                    {liveInvestigation ? formatMs(liveInvestigation.timings.gemini_inference_ms) : 'Unmeasured'}
                  </td>
                </tr>
                <tr className="font-semibold text-slate-900">
                  <td className="py-2.5 pr-4 font-sans">Total end-to-end latency</td>
                  <td className="py-2.5 px-3 text-right text-slate-500">Pending hosted run</td>
                  <td className="py-2.5 pl-3 text-right">
                    {liveInvestigation ? formatMs(liveInvestigation.timings.total_end_to_end_ms) : 'Unmeasured'}
                  </td>
                </tr>
              </tbody>
            </table>

            <p className="mt-4 rounded-md border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
              <strong className="font-semibold">Honesty disclosure:</strong> Because local BLS
              savings on this small teaching grid are only ~0.92 s (1.0107 s full vs. 0.0895 s gap),
              distributed reuse can be <strong>slower end-to-end</strong> than a single local
              full replay once Cloud Run cold starts, artifact transfers, block confirmation, and
              Gemini inference overhead are included.
            </p>
          </div>

          {/* Gemini Usage panel */}
          <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Gemini API usage &amp; cost guard
            </h3>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <dt className="text-slate-500">Model</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900">
                  {liveInvestigation?.usage.model ?? 'gemini-3.5-flash-lite'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Calls / retries</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  {liveInvestigation
                    ? `${liveInvestigation.usage.calls} / ${liveInvestigation.usage.retries}`
                    : '0 / 0 (offline)'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Input tokens</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  {liveInvestigation ? formatNumber(liveInvestigation.usage.input_tokens) : '0'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Output / thinking</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  {liveInvestigation
                    ? `${formatNumber(liveInvestigation.usage.output_tokens)} / ${formatNumber(liveInvestigation.usage.thinking_tokens)}`
                    : '0 / 0'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Estimated USD</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  {liveInvestigation
                    ? `$${liveInvestigation.usage.estimated_usd.toFixed(6)}`
                    : '$0.000000'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Investigation ceiling</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  8 calls · $35/$40 cap
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
};
