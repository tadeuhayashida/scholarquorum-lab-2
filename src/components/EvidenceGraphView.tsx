/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { DagNode } from '../types';
import { shortDigest } from '../utils/format';

interface EvidenceGraphViewProps {
  nodes: DagNode[];
  isOfflineFixture: boolean;
  heightCursor: number;
  onHeightChange: (h: number) => void;
  selectedEventId: string | null;
  onSelectNode: (node: DagNode) => void;
}

const NODE_POSITIONS: Record<string, { x: number; y: number }> = {
  S: { x: 80, y: 165 },
  RA: { x: 245, y: 95 },
  CA: { x: 425, y: 95 },
  RB: { x: 245, y: 240 },
  U: { x: 425, y: 240 },
  X: { x: 615, y: 165 },
  K: { x: 785, y: 165 },
};

const TYPE_STYLE: Record<
  DagNode['type'],
  { label: string; border: string; bg: string; text: string }
> = {
  source: {
    label: 'Input Source',
    border: 'border-slate-300',
    bg: 'bg-slate-50',
    text: 'text-slate-800',
  },
  run: {
    label: 'Computation',
    border: 'border-teal-300',
    bg: 'bg-teal-50/60',
    text: 'text-teal-900',
  },
  reuse: {
    label: 'Verified Reuse',
    border: 'border-teal-500',
    bg: 'bg-teal-50',
    text: 'text-teal-950',
  },
  claim: {
    label: 'Assertion',
    border: 'border-amber-300',
    bg: 'bg-amber-50/70',
    text: 'text-amber-950',
  },
  challenge: {
    label: 'Critique',
    border: 'border-amber-500',
    bg: 'bg-amber-50',
    text: 'text-amber-950',
  },
  correction: {
    label: 'Correction',
    border: 'border-teal-600',
    bg: 'bg-teal-50',
    text: 'text-teal-950',
  },
  review: {
    label: 'Replay Review',
    border: 'border-sky-400',
    bg: 'bg-sky-50',
    text: 'text-sky-950',
  },
  withdrawal: {
    label: 'Withdrawal',
    border: 'border-rose-300',
    bg: 'bg-rose-50',
    text: 'text-rose-950',
  },
};

export const EvidenceGraphView: React.FC<EvidenceGraphViewProps> = ({
  nodes,
  isOfflineFixture,
  heightCursor,
  onHeightChange,
  selectedEventId,
  onSelectNode,
}) => {
  const heights = nodes.map((n) => n.height);
  const minH = heights.length > 0 ? Math.min(...heights) : 2;
  const maxH = heights.length > 0 ? Math.max(...heights) : 8;
  const visibleNodes = nodes.filter((n) => n.height <= heightCursor);
  const visibleIds = new Set(visibleNodes.map((n) => n.event_id));
  const correctionCommitted = visibleNodes.some((n) => n.type === 'correction');

  // Dynamic fallback positions if a live graph has custom keys
  const posOf = (node: DagNode, idx: number) =>
    NODE_POSITIONS[node.key] ?? {
      x: 90 + (idx % 4) * 210,
      y: idx < 4 ? 100 : 230,
    };

  const nodeById = new Map(nodes.map((n) => [n.event_id, n]));
  const edges: Array<{ from: DagNode; to: DagNode; rel: string; active: boolean }> = [];
  for (const target of nodes) {
    for (const p of target.parents) {
      const from = nodeById.get(p.id);
      if (from) {
        edges.push({
          from,
          to: target,
          rel: p.rel,
          active: visibleIds.has(from.event_id) && visibleIds.has(target.event_id),
        });
      }
    }
  }

  return (
    <section
      id="evidence-graph"
      aria-labelledby="evidence-graph-heading"
      className="border-b border-slate-200 bg-[#f8fafc] py-10"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">
              {isOfflineFixture
                ? 'Reference fixture (offline — not a live run)'
                : 'Live committed events from scholarquorum-core'}
            </p>
            <h2
              id="evidence-graph-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
            >
              Typed Evidence Graph &amp; Block-Height Time Travel
            </h2>
          </div>

          <div className="flex flex-col gap-1.5 rounded-md border border-slate-200 bg-white px-4 py-3 sm:min-w-[300px]">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="block-height-slider" className="font-semibold text-slate-700">
                Inspect at block height
              </label>
              <span className="font-mono tabular-nums font-semibold text-teal-800">
                H = {heightCursor} ({visibleNodes.length}/{nodes.length} events)
              </span>
            </div>
            <input
              id="block-height-slider"
              type="range"
              min={minH}
              max={maxH}
              step={1}
              value={heightCursor}
              onChange={(e) => onHeightChange(Number(e.target.value))}
              className="h-2 w-full cursor-pointer accent-teal-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
            />
            <div className="flex justify-between font-mono text-[11px] tabular-nums text-slate-500">
              <span>H={minH} (source)</span>
              <span>H={maxH} (correction)</span>
            </div>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600">
          <span>
            <strong className="font-semibold text-slate-800">Node lanes:</strong>{' '}
            Computational inputs (run, reuse)
          </span>
          <span aria-hidden="true">·</span>
          <span>Assertions (claim)</span>
          <span aria-hidden="true">·</span>
          <span>Critiques (challenge, correction)</span>
          <span aria-hidden="true">·</span>
          <span>Click any event to inspect receipt &amp; proof links</span>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-4">
          <svg
            viewBox="0 0 880 325"
            className="h-auto w-full min-w-[680px]"
            role="img"
            aria-label="Typed scientific evidence DAG connecting source, Agent A run and claim, Agent B gap run, reuse merge, challenge, and correction."
          >
            <defs>
              <marker
                id="arrow-active"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <path d="M0,0 L8,3 L0,6 Z" fill="#0f766e" />
              </marker>
              <marker
                id="arrow-muted"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <path d="M0,0 L8,3 L0,6 Z" fill="#cbd5e1" />
              </marker>
              <marker
                id="arrow-amber"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <path d="M0,0 L8,3 L0,6 Z" fill="#b45309" />
              </marker>
            </defs>

            {/* Subtle horizontal lane labels */}
            <text x="16" y="42" className="fill-slate-400 text-[10px] font-medium">
              Agent A (restricted 10000..50000)
            </text>
            <line x1="16" y1="165" x2="864" y2="165" stroke="#f1f5f9" strokeWidth="1" />
            <text x="16" y="306" className="fill-slate-400 text-[10px] font-medium">
              Agent B (incremental gap 5000..9999 + verified reuse)
            </text>

            {/* Edges — cleanly routed around intermediate nodes */}
            {edges.map((edge, idx) => {
              const p1 = posOf(edge.from, nodes.indexOf(edge.from));
              const p2 = posOf(edge.to, nodes.indexOf(edge.to));
              const isChallengeEdge = edge.rel === 'target' || edge.rel === 'supersedes';
              const stroke = !edge.active
                ? '#e2e8f0'
                : isChallengeEdge
                  ? '#b45309'
                  : '#0f766e';
              const marker = !edge.active
                ? 'url(#arrow-muted)'
                : isChallengeEdge
                  ? 'url(#arrow-amber)'
                  : 'url(#arrow-active)';

              let d: string;
              if (edge.from.key === 'RA' && edge.to.key === 'RB') {
                // Vertical drop from bottom of RA to top of RB
                d = `M ${p1.x} ${p1.y + 34} L ${p2.x} ${p2.y - 38}`;
              } else if (edge.from.key === 'CA' && edge.to.key === 'K') {
                // Arch above Challenge (X)
                d = `M ${p1.x} ${p1.y - 34} C ${p1.x + 80} 20, ${p2.x - 80} 20, ${p2.x} ${p2.y - 38}`;
              } else if (edge.from.key === 'U' && edge.to.key === 'K') {
                // Arch below Challenge (X)
                d = `M ${p1.x} ${p1.y + 34} C ${p1.x + 80} 302, ${p2.x - 80} 302, ${p2.x} ${p2.y + 38}`;
              } else if (edge.from.key === 'RA' && edge.to.key === 'U') {
                // Diagonal through middle horizontal gutter
                const x1 = p1.x + 62;
                const y1 = p1.y + 18;
                const x2 = p2.x - 66;
                const y2 = p2.y - 18;
                d = `M ${x1} ${y1} C ${x1 + 36} ${y1 + 26}, ${x2 - 36} ${y2 - 26}, ${x2} ${y2}`;
              } else {
                const x1 = p1.x + 62;
                const y1 = p1.y;
                const x2 = p2.x - 66;
                const y2 = p2.y;
                const mx = (x1 + x2) / 2;
                d = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
              }

              return (
                <path
                  key={`${edge.from.key}-${edge.to.key}-${idx}`}
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={edge.active ? 1.75 : 1.2}
                  strokeDasharray={isChallengeEdge ? '5 4' : undefined}
                  markerEnd={marker}
                />
              );
            })}

            {/* Nodes */}
            {nodes.map((node, idx) => {
              const pos = posOf(node, idx);
              const visible = node.height <= heightCursor;
              const isSelected = selectedEventId === node.event_id;
              const isAffected = node.affected_by_correction && correctionCommitted;

              const fill = !visible
                ? '#f8fafc'
                : isAffected
                  ? '#fffbeb'
                  : node.type === 'run' || node.type === 'reuse' || node.type === 'correction'
                    ? '#f0fdfa'
                    : node.type === 'challenge' || node.type === 'claim'
                      ? '#fffbeb'
                      : '#f8fafc';

              const stroke = isSelected
                ? '#0f172a'
                : !visible
                  ? '#cbd5e1'
                  : isAffected || node.type === 'challenge'
                    ? '#b45309'
                    : node.type === 'run' || node.type === 'reuse' || node.type === 'correction'
                      ? '#0f766e'
                      : '#64748b';

              return (
                <g
                  key={node.event_id}
                  transform={`translate(${pos.x - 62}, ${pos.y - 34})`}
                  opacity={visible ? 1 : 0.4}
                >
                  <rect
                    width="124"
                    height="68"
                    rx="7"
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isSelected ? 2.5 : 1.4}
                    strokeDasharray={!visible ? '3 3' : undefined}
                  />
                  <text
                    x="10"
                    y="19"
                    className="fill-slate-500 font-mono text-[10px] font-medium"
                  >
                    H={node.height} · {node.type}
                  </text>
                  <text
                    x="10"
                    y="38"
                    className="fill-slate-900 text-[12px] font-semibold"
                  >
                    {node.label}
                  </text>
                  <text
                    x="10"
                    y="55"
                    className={
                      isAffected
                        ? 'fill-amber-800 text-[10px] font-semibold'
                        : 'fill-slate-500 font-mono text-[9.5px]'
                    }
                  >
                    {isAffected ? 'Superseded (kept)' : shortDigest(node.event_id, 8, 4)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Accessible interactive event cards mirroring the DAG */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {nodes.map((node) => {
            const visible = node.height <= heightCursor;
            const style = TYPE_STYLE[node.type];
            const isSelected = selectedEventId === node.event_id;
            const isAffected = node.affected_by_correction && correctionCommitted;
            const spanWide = node.key === 'K' && nodes.length === 7;
            return (
              <button
                key={node.event_id}
                type="button"
                onClick={() => onSelectNode(node)}
                className={`flex h-full flex-col items-start justify-between rounded-md border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer ${
                  spanWide ? 'sm:col-span-2 lg:col-span-2' : ''
                } ${
                  isSelected
                    ? 'border-slate-900 bg-white ring-1 ring-slate-900'
                    : visible
                      ? `${style.border} bg-white hover:border-slate-400`
                      : 'border-slate-200 bg-slate-50/70 opacity-60 hover:opacity-100'
                }`}
              >
                <div className="w-full">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
                    <span>
                      H={node.height} · {style.label}
                    </span>
                    <span className="font-semibold text-slate-700">{node.actor_role.replace(' Publisher', '')}</span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-semibold text-slate-900">{node.label}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{node.summary}</p>
                </div>

                <div className="mt-3 flex w-full items-center justify-between border-t border-slate-100 pt-2 text-[11px]">
                  <span
                    className={`font-medium ${
                      isAffected ? 'text-amber-800' : 'text-teal-800'
                    }`}
                  >
                    {isAffected
                      ? 'Superseded (preserved)'
                      : visible
                        ? node.receipt_status
                        : 'Pending height'}
                  </span>
                  <span className="font-mono text-slate-500">
                    Inspect receipt →
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
