/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ShieldAlert, CheckCircle2, XCircle } from 'lucide-react';

interface DiagnosticOutcome {
  test: string;
  primary_status?: string;
  primary_reason?: string;
  mirror_status?: string;
  mirror_reason?: string;
  expected_sha256?: string;
  corrupted_sha256?: string;
  byte_offset_flipped?: number;
  validation?: {
    valid: boolean;
    httpStatus: number;
    code: string;
    errors: string[];
  };
}

export const TamperRejectionTester: React.FC = () => {
  const [loading, setLoading] = useState<string | null>(null);
  const [result, setResult] = useState<DiagnosticOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runCheck = async (mode: 'tamper_byte' | 'transfer' | 'balance') => {
    setLoading(mode);
    setError(null);
    try {
      const res = await fetch('/api/diagnostics/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = (await res.json()) as DiagnosticOutcome;
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostic request failed.');
    } finally {
      setLoading(null);
    }
  };

  return (
    <section
      aria-labelledby="tamper-tester-heading"
      className="border-b border-slate-200 bg-white py-10"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6">
        <div className="mb-5">
          <p className="text-xs font-medium text-slate-500">
            Read-only server-side verifier diagnostics
          </p>
          <h2
            id="tamper-tester-heading"
            className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
          >
            Tamper &amp; Zero-Economic-Layer Rejection Tester
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-600">
            Run deterministic checks against the backend SHA-256 verifier and strict Core v1
            event validator. No ledger writes or Gemini calls are made.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={loading !== null}
            onClick={() => runCheck('tamper_byte')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer"
          >
            <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
            {loading === 'tamper_byte' ? 'Testing...' : 'Test corrupted byte + mirror fallback'}
          </button>

          <button
            type="button"
            disabled={loading !== null}
            onClick={() => runCheck('transfer')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer"
          >
            <XCircle className="h-4 w-4 text-rose-700" aria-hidden="true" />
            {loading === 'transfer' ? 'Testing...' : 'Test signed transfer event'}
          </button>

          <button
            type="button"
            disabled={loading !== null}
            onClick={() => runCheck('balance')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer"
          >
            <XCircle className="h-4 w-4 text-rose-700" aria-hidden="true" />
            {loading === 'balance' ? 'Testing...' : 'Test unexpected balance field'}
          </button>
        </div>

        {error && (
          <div role="alert" className="mt-4 rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900">
            {error}
          </div>
        )}

        {result && (
          <div
            role="status"
            className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-5 text-xs"
          >
            {result.test === 'corrupted_byte_mirror_fallback' ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-md border border-rose-200 bg-white p-4">
                  <div className="flex items-center gap-2 font-semibold text-rose-800">
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    Primary copy rejected
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-700">{result.primary_reason}</p>
                </div>
                <div className="rounded-md border border-teal-200 bg-white p-4">
                  <div className="flex items-center gap-2 font-semibold text-teal-800">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Mirror copy recovered
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-700">{result.mirror_reason}</p>
                </div>
              </div>
            ) : result.validation ? (
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono font-semibold text-rose-800">
                    HTTP {result.validation.httpStatus} · {result.validation.code}
                  </span>
                  <span className="text-slate-600">
                    Test: {result.test.replace(/_/g, ' ')}
                  </span>
                </div>
                <ul className="mt-2.5 list-disc space-y-1 pl-5 text-slate-700">
                  {result.validation.errors.map((errMsg, i) => (
                    <li key={i} className="leading-relaxed">
                      {errMsg}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
};
