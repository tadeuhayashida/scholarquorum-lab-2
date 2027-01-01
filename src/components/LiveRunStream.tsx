/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { LiveInvestigation } from '../types';

interface LiveRunStreamProps {
  investigation: LiveInvestigation | null;
}

export const LiveRunStream: React.FC<LiveRunStreamProps> = ({ investigation }) => {
  if (!investigation || investigation.trace.length === 0) return null;

  return (
    <section
      aria-labelledby="live-trace-heading"
      className="border-b border-slate-200 bg-white py-8"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id="live-trace-heading" className="text-lg font-bold text-slate-900">
            Live Investigation Execution Trace ({investigation.id})
          </h2>
          <span
            className={`text-xs font-mono font-semibold ${
              investigation.status === 'completed'
                ? 'text-teal-800'
                : investigation.status === 'failed'
                  ? 'text-rose-800'
                  : 'text-amber-800'
            }`}
          >
            {investigation.status}
          </span>
        </div>

        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/50">
          {investigation.trace.map((step) => (
            <li key={step.id} className="flex flex-col gap-1 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
              <div>
                <span className="font-mono text-slate-500">{step.agent}</span>
                <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                <span className="font-semibold text-slate-900">{step.title}</span>
              </div>
              <span className="font-mono text-slate-600">{step.detail}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
};
