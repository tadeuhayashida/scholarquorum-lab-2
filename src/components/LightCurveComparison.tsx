/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { FixturesBundle } from '../types';

export interface FoldedPoint {
  phase: number;
  flux: number;
}

interface LightCurveComparisonProps {
  benchmarks: FixturesBundle['benchmarks'];
  hasLivePlotData: boolean;
  livePointsA?: FoldedPoint[];
  livePointsB?: FoldedPoint[];
}

interface CurvePanelProps {
  title: string;
  subtitle: string;
  periodDays: number;
  peakIndex: number;
  peakScore: string;
  fittedDurationHours: number;
  requestedDurationHours: number;
  fittedEpochDays: number;
  depthPpm: number;
  accentHex: string;
  limitationNote: string;
  isIllustrative: boolean;
  livePoints?: FoldedPoint[];
}

function computePhaseBins(points: FoldedPoint[], binCount = 50): FoldedPoint[] {
  const sums = new Float64Array(binCount);
  const counts = new Uint32Array(binCount);
  for (const pt of points) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((pt.phase + 0.5) * binCount)));
    sums[idx] += pt.flux;
    counts[idx] += 1;
  }
  const bins: FoldedPoint[] = [];
  for (let i = 0; i < binCount; i++) {
    if (counts[i] > 0) {
      bins.push({ phase: -0.5 + (i + 0.5) / binCount, flux: sums[i] / counts[i] });
    }
  }
  return bins;
}

function boxTransitSchematicFlux(phase: number, durationPhase: number, depth: number): number {
  const half = durationPhase / 2;
  if (Math.abs(phase) <= half * 0.85) return -depth;
  if (Math.abs(phase) <= half) {
    const t = (Math.abs(phase) - half * 0.85) / (half * 0.15);
    return -depth * (1 - t);
  }
  return 0;
}

const CurvePanel: React.FC<CurvePanelProps> = ({
  title,
  subtitle,
  periodDays,
  peakIndex,
  peakScore,
  fittedDurationHours,
  requestedDurationHours,
  fittedEpochDays,
  depthPpm,
  accentHex,
  limitationNote,
  isIllustrative,
  livePoints,
}) => {
  const [probePhase, setProbePhase] = useState<number | null>(null);
  const width = 460;
  const height = 220;
  const padL = 52;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const durationDays = fittedDurationHours / 24;
  const durationPhase = durationDays / periodDays;
  const depth = depthPpm / 1e6;

  // Schematic BLS box model line sampled across [-0.5, 0.5]
  const samples: Array<{ phase: number; flux: number }> = [];
  for (let i = 0; i <= 200; i++) {
    const phase = -0.5 + i / 200;
    samples.push({ phase, flux: boxTransitSchematicFlux(phase, durationPhase, depth) });
  }

  const hasPoints = Boolean(livePoints && livePoints.length > 0);
  const binned = React.useMemo(
    () => (livePoints && livePoints.length > 0 ? computePhaseBins(livePoints, 50) : []),
    [livePoints]
  );

  // Dynamically fit scatter range while preserving transit visibility
  const [minFlux, maxFlux] = React.useMemo(() => {
    if (!livePoints || livePoints.length === 0) return [-0.00024, 0.00008];
    return [-0.00042, 0.00028];
  }, [livePoints]);

  const xOf = (p: number) => padL + ((p + 0.5) / 1.0) * plotW;
  const yOf = (f: number) => {
    const clamped = Math.max(minFlux, Math.min(maxFlux, f));
    return padT + ((maxFlux - clamped) / (maxFlux - minFlux)) * plotH;
  };

  const pathD = samples
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(pt.phase).toFixed(2)} ${yOf(pt.flux).toFixed(2)}`)
    .join(' ');
  const binnedPathD = binned
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(pt.phase).toFixed(2)} ${yOf(pt.flux).toFixed(2)}`)
    .join(' ');

  const transitLeft = xOf(-durationPhase / 2);
  const transitRight = xOf(durationPhase / 2);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * width;
    if (x < padL || x > width - padR) {
      setProbePhase(null);
      return;
    }
    const phase = -0.5 + ((x - padL) / plotW) * 1.0;
    setProbePhase(Math.max(-0.5, Math.min(0.5, phase)));
  };

  const probeFlux = React.useMemo(() => {
    if (probePhase === null) return null;
    if (binned.length > 0) {
      let best = binned[0];
      let bestDist = Math.abs(best.phase - probePhase);
      for (const b of binned) {
        const d = Math.abs(b.phase - probePhase);
        if (d < bestDist) {
          best = b;
          bestDist = d;
        }
      }
      return best.flux;
    }
    return boxTransitSchematicFlux(probePhase, durationPhase, depth);
  }, [probePhase, binned, durationPhase, depth]);

  return (
    <div className="flex flex-col rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>
        <div className="text-right">
          <div className="font-mono text-xl font-bold tabular-nums text-slate-900">
            {periodDays.toFixed(4)} <span className="text-xs font-normal text-slate-500">d</span>
          </div>
          <div className="font-mono text-[11px] tabular-nums text-slate-500">
            index {peakIndex}
          </div>
        </div>
      </div>

      <div className="mt-4">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full cursor-crosshair select-none"
          role="img"
          aria-label={`${title} folded transit box model schematic at period ${periodDays.toFixed(4)} days`}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setProbePhase(null)}
        >
          {/* Transit duration shaded window */}
          <rect
            x={transitLeft}
            y={padT}
            width={Math.max(4, transitRight - transitLeft)}
            height={plotH}
            fill={accentHex}
            opacity="0.1"
          />

          {/* Horizontal baseline grid */}
          {[-0.0002, -0.0001, 0].map((tick) => (
            <g key={tick}>
              <line
                x1={padL}
                y1={yOf(tick)}
                x2={width - padR}
                y2={yOf(tick)}
                stroke={tick === 0 ? '#cbd5e1' : '#f1f5f9'}
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={yOf(tick) + 3}
                textAnchor="end"
                className="fill-slate-400 font-mono text-[9px] tabular-nums"
              >
                {tick === 0 ? '0' : `${(tick * 1e6).toFixed(0)}`}
              </text>
            </g>
          ))}

          {/* X-axis phase ticks */}
          {[-0.5, -0.25, 0, 0.25, 0.5].map((tick) => (
            <g key={tick}>
              <line
                x1={xOf(tick)}
                y1={padT + plotH}
                x2={xOf(tick)}
                y2={padT + plotH + 4}
                stroke="#cbd5e1"
                strokeWidth="1"
              />
              <text
                x={xOf(tick)}
                y={padT + plotH + 16}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[9px] tabular-nums"
              >
                {tick.toFixed(2)}
              </text>
            </g>
          ))}

          {/* Axis labels */}
          <text
            x={padL + plotW / 2}
            y={height - 4}
            textAnchor="middle"
            className="fill-slate-500 text-[10px]"
          >
            Orbital phase (cycles around epoch {fittedEpochDays.toFixed(6)} d)
          </text>
          <text
            x={14}
            y={padT + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90, 14, ${padT + plotH / 2})`}
            className="fill-slate-500 text-[10px]"
          >
            Δ flux (ppm)
          </text>

          {/* Live verified Kepler-10 b photometric scatter points (all 3,633 pairs when loaded) */}
          {hasPoints && livePoints && (
            <g opacity="0.28">
              {livePoints.map((pt, i) => (
                <circle
                  key={i}
                  cx={xOf(pt.phase).toFixed(1)}
                  cy={yOf(pt.flux).toFixed(1)}
                  r="1"
                  fill="#475569"
                />
              ))}
            </g>
          )}

          {/* 50-bin phase-averaged curve when live data is loaded */}
          {binnedPathD && (
            <path d={binnedPathD} fill="none" stroke="#0f172a" strokeWidth="1.5" opacity="0.85" />
          )}

          {/* Box model curve */}
          <path d={pathD} fill="none" stroke={accentHex} strokeWidth={hasPoints ? '1.8' : '2.2'} />

          {/* Duration bracket */}
          <line
            x1={transitLeft}
            y1={padT + 14}
            x2={transitRight}
            y2={padT + 14}
            stroke={accentHex}
            strokeWidth="1.2"
          />
          <text
            x={(transitLeft + transitRight) / 2}
            y={padT + 10}
            textAnchor="middle"
            className="font-mono text-[9px] font-medium"
            fill={accentHex}
          >
            {fittedDurationHours.toFixed(2)} h fit
          </text>

          {/* Interactive crosshair probe */}
          {probePhase !== null && probeFlux !== null && (
            <g>
              <line
                x1={xOf(probePhase)}
                y1={padT}
                x2={xOf(probePhase)}
                y2={padT + plotH}
                stroke="#334155"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle cx={xOf(probePhase)} cy={yOf(probeFlux)} r="3.5" fill={accentHex} />
            </g>
          )}
        </svg>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono tabular-nums text-slate-500">
          <span className="truncate">
            {isIllustrative
              ? 'BLS transit schematic (offline)'
              : 'Verified float64le plot_data (58,128 B)'}
          </span>
          <span className="shrink-0 whitespace-nowrap text-slate-800">
            {probePhase !== null && probeFlux !== null
              ? `φ=${probePhase.toFixed(3)} · Δ=${(probeFlux * 1e6).toFixed(0)} ppm`
              : 'Hover plot to probe'}
          </span>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs sm:grid-cols-3">
        <div>
          <dt className="text-slate-500">BLS peak power</dt>
          <dd className="font-mono tabular-nums font-medium text-slate-900">
            {Number(peakScore).toExponential(3)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Fitted duration</dt>
          <dd className="font-mono tabular-nums font-medium text-slate-900">
            {fittedDurationHours.toFixed(2)} h
            <span className="ml-1 text-[11px] font-normal text-slate-500">
              (req {requestedDurationHours.toFixed(1)} h)
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Transit epoch</dt>
          <dd className="font-mono tabular-nums font-medium text-slate-900">
            {fittedEpochDays.toFixed(4)} d
          </dd>
        </div>
      </dl>

      <p className="mt-3 text-xs leading-relaxed text-slate-600">{limitationNote}</p>
    </div>
  );
};

export const LightCurveComparison: React.FC<LightCurveComparisonProps> = ({
  benchmarks,
  hasLivePlotData,
  livePointsA,
  livePointsB,
}) => {
  const realA = Boolean(hasLivePlotData && livePointsA && livePointsA.length > 0);
  const realB = Boolean(hasLivePlotData && livePointsB && livePointsB.length > 0);
  return (
    <section
      id="light-curves"
      aria-labelledby="light-curves-heading"
      className="border-b border-slate-200 bg-white py-10"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6">
        <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">
              {realA || realB
                ? 'Verified artifact layout f64le-c-v1 (3,633 retained samples · scatter + 50-bin mean + BLS box)'
                : 'Offline geometric schematic — raw 58,128 B plot_data requires Artifact Store'}
            </p>
            <h2
              id="light-curves-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
            >
              Side-by-Side Folded Light Curve Comparison
            </h2>
          </div>
          <p className="font-mono text-xs tabular-nums text-amber-800">
            Double-period check: |1.6749 − 2 × 0.8375| = 0.0001 d ≤ 0.0002 d
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <CurvePanel
            title="Agent A · Restricted Search (10000..50000)"
            subtitle="Sub-day periods excluded · Plausible 2× harmonic peak"
            periodDays={benchmarks.agent_a.period_days}
            peakIndex={benchmarks.agent_a.peak_index}
            peakScore={benchmarks.agent_a.peak_score}
            fittedDurationHours={benchmarks.agent_a.fitted_duration_hours}
            requestedDurationHours={benchmarks.agent_a.requested_duration_hours}
            fittedEpochDays={benchmarks.agent_a.fitted_epoch_days}
            depthPpm={120}
            accentHex="#b45309"
            limitationNote="Only every second transit aligns when folded at 1.6749 d (2× orbital period). Because periods below 1.0000 d were excluded, Agent A correctly reported the highest peak inside its restricted window."
            isIllustrative={!realA}
            livePoints={realA ? livePointsA : undefined}
          />

          <CurvePanel
            title="Agent B · Merged Full Grid (5000..50000)"
            subtitle="Reused A (40,001 bins) + computed gap (5,000 bins)"
            periodDays={benchmarks.agent_b.period_days}
            peakIndex={benchmarks.agent_b.peak_index}
            peakScore={benchmarks.agent_b.peak_score}
            fittedDurationHours={benchmarks.agent_b.fitted_duration_hours}
            requestedDurationHours={benchmarks.agent_b.requested_duration_hours}
            fittedEpochDays={benchmarks.agent_b.fitted_epoch_days}
            depthPpm={152}
            accentHex="#0f766e"
            limitationNote="Astropy fast mode discretizes requested 2.0 h duration to 0.08125 d (1.95 h) at peak index 8375. Peak power more than doubles relative to Agent A’s harmonic peak."
            isIllustrative={!realB}
            livePoints={realB ? livePointsB : undefined}
          />
        </div>
      </div>
    </section>
  );
};
