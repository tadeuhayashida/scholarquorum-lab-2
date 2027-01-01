/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const KEPLER_PUBLISHED_PERIOD_DAYS = 0.837495;
export const KEPLER_RECOVERY_TOLERANCE_DAYS = 0.0001;
export const DOUBLE_PERIOD_TOLERANCE_DAYS = 0.0002;
export const KEPLER_SCALE = 10000;

export interface IntegerRange {
  lo: number;
  hi: number;
}

/**
 * Computes exact missing integer intervals in [target.lo, target.hi] not covered by existing.
 * Rejects invalid bounds or non-integers.
 */
export function computeMissingGridGaps(
  target: IntegerRange,
  existing: IntegerRange
): IntegerRange[] {
  if (
    !Number.isInteger(target.lo) ||
    !Number.isInteger(target.hi) ||
    !Number.isInteger(existing.lo) ||
    !Number.isInteger(existing.hi)
  ) {
    throw new Error('Grid bounds must be integers.');
  }
  if (target.lo > target.hi) {
    throw new Error(`Invalid target range [${target.lo}, ${target.hi}].`);
  }
  if (existing.lo > existing.hi) {
    throw new Error(`Invalid existing range [${existing.lo}, ${existing.hi}].`);
  }

  // No overlap
  if (existing.hi < target.lo || existing.lo > target.hi) {
    return [{ lo: target.lo, hi: target.hi }];
  }

  const gaps: IntegerRange[] = [];
  if (existing.lo > target.lo) {
    gaps.push({ lo: target.lo, hi: existing.lo - 1 });
  }
  if (existing.hi < target.hi) {
    gaps.push({ lo: existing.hi + 1, hi: target.hi });
  }
  return gaps;
}

export interface ScoreSegment {
  lo: number;
  hi: number;
  scores: Float64Array;
}

export interface MergeScoresResult {
  lo: number;
  hi: number;
  scores: Float64Array;
  peakIndex: number;
  peakScore: number;
  peakPeriodDays: number;
}

export function decodeFloat64LE(buf: Buffer): Float64Array {
  if (buf.byteLength % 8 !== 0) {
    throw new Error(`float64le buffer byte length (${buf.byteLength}) must be a multiple of 8.`);
  }
  const count = buf.byteLength / 8;
  const out = new Float64Array(count);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let i = 0; i < count; i++) {
    out[i] = view.getFloat64(i * 8, true);
  }
  return out;
}

export function encodeFloat64LE(values: Float64Array): Buffer {
  const buf = Buffer.allocUnsafe(values.length * 8);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let i = 0; i < values.length; i++) {
    view.setFloat64(i * 8, values[i], true);
  }
  return buf;
}

/**
 * Merges disjoint, contiguous float64le score segments into [targetLo, targetHi].
 * Rejects overlaps, gaps, length mismatches, and non-finite values (NaN / Infinity).
 * Tie-breaker: highest finite score; lowest integer index wins exact ties.
 */
export function mergeScoreSegments(
  segments: ScoreSegment[],
  targetLo: number,
  targetHi: number,
  scale = KEPLER_SCALE
): MergeScoresResult {
  if (!Number.isInteger(targetLo) || !Number.isInteger(targetHi) || targetLo > targetHi) {
    throw new Error(`Invalid target grid [${targetLo}, ${targetHi}].`);
  }
  if (segments.length === 0) {
    throw new Error('At least one score segment is required.');
  }

  const sorted = [...segments].sort((a, b) => a.lo - b.lo);
  let cursor = targetLo;
  const totalLen = targetHi - targetLo + 1;
  const merged = new Float64Array(totalLen);

  for (const seg of sorted) {
    if (!Number.isInteger(seg.lo) || !Number.isInteger(seg.hi) || seg.lo > seg.hi) {
      throw new Error(`Invalid segment bounds [${seg.lo}, ${seg.hi}].`);
    }
    const expectedLen = seg.hi - seg.lo + 1;
    if (seg.scores.length !== expectedLen) {
      throw new Error(
        `Segment [${seg.lo}, ${seg.hi}] length mismatch: expected ${expectedLen}, got ${seg.scores.length}.`
      );
    }
    if (seg.lo < cursor) {
      throw new Error(
        `Overlapping segment detected: [${seg.lo}, ${seg.hi}] overlaps cursor ${cursor}.`
      );
    }
    if (seg.lo > cursor) {
      throw new Error(
        `Gap detected before segment [${seg.lo}, ${seg.hi}]: missing [${cursor}, ${seg.lo - 1}].`
      );
    }
    for (let i = 0; i < seg.scores.length; i++) {
      const val = seg.scores[i];
      if (!Number.isFinite(val)) {
        throw new Error(`Non-finite score detected at index ${seg.lo + i}: ${val}.`);
      }
      merged[seg.lo - targetLo + i] = val;
    }
    cursor = seg.hi + 1;
  }

  if (cursor - 1 !== targetHi) {
    throw new Error(`Incomplete coverage: ended at ${cursor - 1}, expected ${targetHi}.`);
  }

  const peak = findPeakScore(merged, targetLo, scale);
  return {
    lo: targetLo,
    hi: targetHi,
    scores: merged,
    ...peak,
  };
}

/**
 * Finds highest finite score; lowest integer index breaks exact ties.
 */
export function findPeakScore(
  scores: Float64Array,
  startIndex: number,
  scale = KEPLER_SCALE
): { peakIndex: number; peakScore: number; peakPeriodDays: number } {
  if (scores.length === 0) {
    throw new Error('Cannot find peak of empty scores array.');
  }
  let bestIdx = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < scores.length; i++) {
    const val = scores[i];
    if (!Number.isFinite(val)) {
      throw new Error(`Non-finite score at index ${startIndex + i}.`);
    }
    // Strict '>' ensures lowest integer index wins exact ties.
    if (val > bestScore) {
      bestScore = val;
      bestIdx = startIndex + i;
    }
  }
  return {
    peakIndex: bestIdx,
    peakScore: bestScore,
    peakPeriodDays: bestIdx / scale,
  };
}

export interface ReplayComparisonResult {
  passed: boolean;
  comparedCount: number;
  maxAbsDiff: number;
  firstMismatchIndex: number | null;
  peakIndexMatch: boolean;
  mergedPeakIndex: number;
  replayPeakIndex: number;
}

/**
 * Checks element-wise tolerance: abs(merged[i] - replay[i]) <= 1e-12 + 1e-8 * abs(replay[i])
 * and identical winning index.
 */
export function compareReplayScores(
  merged: Float64Array,
  replay: Float64Array,
  startIndex = 5000
): ReplayComparisonResult {
  if (merged.length !== replay.length) {
    throw new Error(`Length mismatch: merged=${merged.length}, replay=${replay.length}.`);
  }
  let maxAbsDiff = 0;
  let firstMismatchIndex: number | null = null;
  for (let i = 0; i < merged.length; i++) {
    const m = merged[i];
    const r = replay[i];
    if (!Number.isFinite(m) || !Number.isFinite(r)) {
      return {
        passed: false,
        comparedCount: merged.length,
        maxAbsDiff: Number.POSITIVE_INFINITY,
        firstMismatchIndex: startIndex + i,
        peakIndexMatch: false,
        mergedPeakIndex: -1,
        replayPeakIndex: -1,
      };
    }
    const diff = Math.abs(m - r);
    if (diff > maxAbsDiff) {
      maxAbsDiff = diff;
    }
    const tol = 1e-12 + 1e-8 * Math.abs(r);
    if (diff > tol && firstMismatchIndex === null) {
      firstMismatchIndex = startIndex + i;
    }
  }

  const mergedPeak = findPeakScore(merged, startIndex);
  const replayPeak = findPeakScore(replay, startIndex);
  const peakIndexMatch = mergedPeak.peakIndex === replayPeak.peakIndex;

  return {
    passed: firstMismatchIndex === null && peakIndexMatch,
    comparedCount: merged.length,
    maxAbsDiff,
    firstMismatchIndex,
    peakIndexMatch,
    mergedPeakIndex: mergedPeak.peakIndex,
    replayPeakIndex: replayPeak.peakIndex,
  };
}

export function checkDoublePeriodRelation(peakADays: number, peakBDays: number): {
  isDoublePeriod: boolean;
  deltaDays: number;
  toleranceDays: number;
} {
  const delta = Math.abs(peakADays - 2 * peakBDays);
  return {
    isDoublePeriod: Number(delta.toFixed(10)) <= DOUBLE_PERIOD_TOLERANCE_DAYS,
    deltaDays: Number(delta.toFixed(10)),
    toleranceDays: DOUBLE_PERIOD_TOLERANCE_DAYS,
  };
}

export function checkRecoveryTolerance(
  periodDays: number,
  referenceDays = KEPLER_PUBLISHED_PERIOD_DAYS
): {
  withinTolerance: boolean;
  deltaDays: number;
  toleranceDays: number;
} {
  const delta = Math.abs(periodDays - referenceDays);
  return {
    withinTolerance: Number(delta.toFixed(10)) <= KEPLER_RECOVERY_TOLERANCE_DAYS,
    deltaDays: Number(delta.toFixed(10)),
    toleranceDays: KEPLER_RECOVERY_TOLERANCE_DAYS,
  };
}

/**
 * Python-compatible IEEE remainder((time - epoch)/period + 0.5, 1.0) - 0.5
 */
export function computeFoldedPhase(time: number, epoch: number, period: number): number {
  const raw = (time - epoch) / period + 0.5;
  const mod = ((raw % 1) + 1) % 1;
  return mod - 0.5;
}
