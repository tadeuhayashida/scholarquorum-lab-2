/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { X, Copy, Check } from 'lucide-react';
import type { DagNode } from '../types';

interface ReceiptDrawerProps {
  node: DagNode | null;
  isOfflineFixture: boolean;
  onClose: () => void;
  referenceGenesisSha: string;
}

export const ReceiptDrawer: React.FC<ReceiptDrawerProps> = ({
  node,
  isOfflineFixture,
  onClose,
  referenceGenesisSha,
}) => {
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  useEffect(() => {
    if (!node) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [node, onClose]);

  if (!node) return null;

  const copyText = (key: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1200);
  };

  const blockIdPlaceholder =
    node.block_id_hash ?? '1111111111111111111111111111111111111111111111111111111111111111';
  const anchorHeight = node.result_anchor_height ?? String(node.height + 1);
  const exportsBase = `/api/core/v1/exports`;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
      role="presentation"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-drawer-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-slate-200 bg-white shadow-xl"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <p className="font-mono text-xs text-slate-500">
              {isOfflineFixture
                ? 'Reference fixture (offline — not a live run)'
                : 'Committed Core v1 receipt'}
            </p>
            <h2 id="receipt-drawer-title" className="mt-0.5 text-lg font-bold text-slate-900">
              {node.label} · {node.type}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt drawer"
            className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-6 p-6 text-xs">
          <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 leading-relaxed text-amber-950">
            <strong className="font-semibold">Provenance, not truth:</strong> A verified receipt
            confirms who signed an event and that it was deterministically included in the ledger
            at block height <span className="font-mono">{node.height}</span> — it does{' '}
            <strong>not</strong> guarantee scientific truth.
          </div>

          <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {[
              { label: 'event_id', value: node.event_id, copy: true },
              { label: 'tx_hash', value: node.tx_hash, copy: true },
              { label: 'actor (Ed25519 pubkey)', value: node.actor, copy: true },
              { label: 'operator', value: node.operator },
              { label: 'request_id', value: node.request_id },
              { label: 'height / event_index', value: `${node.height} / ${node.event_index ?? 0}` },
              { label: 'block_id.hash', value: blockIdPlaceholder, copy: true },
              { label: 'application.accepted', value: 'true (code: 0)' },
              {
                label: 'inclusion.status',
                value: `${node.receipt_status} (committed: true, anchor: H=${anchorHeight})`,
              },
              {
                label: 'genesis_sha256',
                value: node.genesis_sha256 ?? referenceGenesisSha,
                copy: true,
              },
            ].map((row) => (
              <div key={row.label} className="flex flex-col gap-1 px-4 py-2.5">
                <dt className="font-mono text-[11px] text-slate-500">{row.label}</dt>
                <dd className="flex items-start justify-between gap-2 break-all font-mono text-[11.5px] text-slate-900">
                  <span>{row.value}</span>
                  {row.copy && (
                    <button
                      type="button"
                      onClick={() => copyText(row.label, row.value)}
                      aria-label={`Copy ${row.label}`}
                      className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                    >
                      {copiedKey === row.label ? (
                        <Check className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </dd>
              </div>
            ))}
          </dl>

          <div>
            <h3 className="text-xs font-semibold text-slate-900">Proof export endpoints</h3>
            <p className="mt-1 text-slate-600">
              {isOfflineFixture
                ? 'Requires a connected scholarquorum-core endpoint to download live proof JSON.'
                : 'Served read-only through the Studio Core proxy:'}
            </p>
            <ul className="mt-2 space-y-1.5 font-mono text-[11px]">
              {[
                { label: 'Block', path: `/v1/exports/blocks/${node.height}`, href: `${exportsBase}/blocks/${node.height}` },
                { label: 'Commits', path: `/v1/exports/commits/${node.height}`, href: `${exportsBase}/commits/${node.height}` },
                { label: 'Execution results', path: `/v1/exports/results/${node.height}`, href: `${exportsBase}/results/${node.height}` },
                { label: 'Anchor header', path: `/v1/exports/blocks/${anchorHeight}`, href: `${exportsBase}/blocks/${anchorHeight}` },
                { label: 'Genesis', path: `/v1/exports/genesis`, href: `${exportsBase}/genesis` },
              ].map((link) => (
                <li key={link.label} className="flex items-center justify-between gap-2 rounded border border-slate-100 bg-slate-50 px-3 py-1.5">
                  <span className="font-sans text-slate-700">{link.label}</span>
                  {isOfflineFixture ? (
                    <span className="text-slate-500">{link.path}</span>
                  ) : (
                    <a
                      href={link.href}
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal-800 underline underline-offset-2 hover:text-teal-600"
                    >
                      {link.path}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-slate-900">Canonical event body</h3>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-slate-900 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
              {JSON.stringify(node.body, null, 2)}
            </pre>
          </div>
        </div>
      </aside>
    </div>
  );
};
