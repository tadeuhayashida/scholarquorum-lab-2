/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeJCS,
  computeEventId,
  computeTxHash,
  generateAgentIdentity,
  parseStrictJsonNoDuplicateKeys,
  sha256Hex,
  signEventPayload,
  verifyEventEnvelopeSignature,
} from './jcs';
import {
  COMPAT_MANIFEST_FIXTURE,
  GENESIS_FIXTURE,
  INVALID_BALANCE_FIXTURE,
  INVALID_TRANSFER_FIXTURE,
  REFERENCE_COMPAT_SHA256,
  REFERENCE_GENESIS_SHA256,
  REFERENCE_RUN_A_EVENT_ID,
  REFERENCE_RUN_A_TX_HASH,
  REFERENCE_SOURCE_EVENT_ID,
  REFERENCE_SOURCE_TX_HASH,
  RUN_A_EVENT_FIXTURE,
  SOURCE_EVENT_FIXTURE,
} from './fixtures';
import {
  IdempotencyRegistry,
  validateEventEnvelope,
  validateWorkerManifest,
} from './validation';
import {
  checkDoublePeriodRelation,
  checkRecoveryTolerance,
  compareReplayScores,
  computeMissingGridGaps,
  decodeFloat64LE,
  encodeFloat64LE,
  findPeakScore,
  mergeScoreSegments,
} from './kepler';
import { validateUrlForSsrf } from './security';

test('genesis.json canonical JCS SHA-256 matches pinned reference d4bba4fa...', () => {
  const hash = sha256Hex(Buffer.from(canonicalizeJCS(GENESIS_FIXTURE), 'utf8'));
  assert.equal(hash, REFERENCE_GENESIS_SHA256);
});

test('compat_manifest.json canonical JCS SHA-256 matches pinned reference 954a7d12...', () => {
  const hash = sha256Hex(Buffer.from(canonicalizeJCS(COMPAT_MANIFEST_FIXTURE), 'utf8'));
  assert.equal(hash, REFERENCE_COMPAT_SHA256);
});

test('source_event.json event_id, tx_hash, canonical bytes, and Ed25519 signature match reference', () => {
  const txBytes = Buffer.from(canonicalizeJCS(SOURCE_EVENT_FIXTURE), 'utf8');
  assert.equal(txBytes.byteLength, 1084);
  assert.equal(computeEventId(SOURCE_EVENT_FIXTURE.payload), REFERENCE_SOURCE_EVENT_ID);
  assert.equal(computeTxHash(SOURCE_EVENT_FIXTURE), REFERENCE_SOURCE_TX_HASH);
  const sigCheck = verifyEventEnvelopeSignature(SOURCE_EVENT_FIXTURE);
  assert.equal(sigCheck.valid, true, sigCheck.reason);
});

test('run_a_event.json event_id, tx_hash, canonical bytes, and Ed25519 signature match reference', () => {
  const txBytes = Buffer.from(canonicalizeJCS(RUN_A_EVENT_FIXTURE), 'utf8');
  assert.equal(txBytes.byteLength, 1207);
  assert.equal(computeEventId(RUN_A_EVENT_FIXTURE.payload), REFERENCE_RUN_A_EVENT_ID);
  assert.equal(computeTxHash(RUN_A_EVENT_FIXTURE), REFERENCE_RUN_A_TX_HASH);
  const sigCheck = verifyEventEnvelopeSignature(RUN_A_EVENT_FIXTURE);
  assert.equal(sigCheck.valid, true, sigCheck.reason);
});

test('server Ed25519 key generation produces valid 43-char actor and round-trips sign/verify', () => {
  const id = generateAgentIdentity();
  assert.equal(id.actor.length, 43);
  const signed = signEventPayload(
    {
      v: 1,
      chain_id: 'sq-demo-20270107-01',
      domain: '8d41345610c346e88f81f7d28f65ce5f',
      actor: id.actor,
      operator: 'unit-test',
      request_id: 'req-001',
      type: 'claim',
      parents: [{ rel: 'source', id: REFERENCE_SOURCE_EVENT_ID }],
      body: { period_days: '0.8375', statement: 'Test claim' },
    },
    id
  );
  assert.equal(verifyEventEnvelopeSignature(signed).valid, true);
  assert.equal(validateEventEnvelope(signed).valid, true);
});

test('duplicate JSON keys are rejected strictly', () => {
  assert.throws(() => parseStrictJsonNoDuplicateKeys('{"a":1,"a":2}'), /Duplicate JSON key/);
});

test('integer grid gap math computes [5000, 9999] from [5000, 50000] \\ [10000, 50000]', () => {
  const gaps = computeMissingGridGaps({ lo: 5000, hi: 50000 }, { lo: 10000, hi: 50000 });
  assert.deepEqual(gaps, [{ lo: 5000, hi: 9999 }]);
  assert.equal(gaps[0].hi - gaps[0].lo + 1, 5000);
});

test('float64le encode/decode + merge rejects overlap, gap, and NaN, and breaks ties by lowest index', () => {
  const bArr = new Float64Array([1.0, 5.0, 5.0, 2.0]); // 5000..5003 (tie at 5001 & 5002)
  const aArr = new Float64Array([3.0, 4.0, 1.5]); // 5004..5006
  const roundTrip = decodeFloat64LE(encodeFloat64LE(bArr));
  assert.deepEqual(Array.from(roundTrip), Array.from(bArr));

  const merged = mergeScoreSegments(
    [
      { lo: 5004, hi: 5006, scores: aArr },
      { lo: 5000, hi: 5003, scores: bArr },
    ],
    5000,
    5006,
    10000
  );
  assert.equal(merged.scores.length, 7);
  // Tie between index 5001 and 5002 -> lowest index (5001) wins
  assert.equal(merged.peakIndex, 5001);
  assert.equal(findPeakScore(bArr, 5000).peakIndex, 5001);

  // Overlap rejected
  assert.throws(
    () =>
      mergeScoreSegments(
        [
          { lo: 5000, hi: 5004, scores: new Float64Array(5) },
          { lo: 5004, hi: 5006, scores: new Float64Array(3) },
        ],
        5000,
        5006
      ),
    /Overlapping/
  );
  // Gap rejected
  assert.throws(
    () =>
      mergeScoreSegments(
        [
          { lo: 5000, hi: 5002, scores: new Float64Array(3) },
          { lo: 5004, hi: 5006, scores: new Float64Array(3) },
        ],
        5000,
        5006
      ),
    /Gap detected/
  );
  // NaN rejected
  assert.throws(
    () =>
      mergeScoreSegments(
        [{ lo: 5000, hi: 5001, scores: new Float64Array([1.0, Number.NaN]) }],
        5000,
        5001
      ),
    /Non-finite/
  );
});

test('replay tolerance check enforces 1e-12 + 1e-8 * abs(replay) and peak match', () => {
  const replay = new Float64Array([1e-6, 3.684764020593088e-6, 1.7308643433625574e-6]);
  const withinTol = new Float64Array([1e-6 + 5e-13, 3.684764020593088e-6, 1.7308643433625574e-6]);
  assert.equal(compareReplayScores(withinTol, replay, 8374).passed, true);

  const outsideTol = new Float64Array([1e-6 + 1e-10, 3.684764020593088e-6, 1.7308643433625574e-6]);
  assert.equal(compareReplayScores(outsideTol, replay, 8374).passed, false);

  assert.equal(checkDoublePeriodRelation(1.6749, 0.8375).isDoublePeriod, true);
  assert.equal(checkRecoveryTolerance(0.8375, 0.837495).withinTolerance, true);
});

test('idempotency registry returns 201, 200 on replay, 409 on payload conflict', () => {
  const reg = new IdempotencyRegistry();
  assert.equal(reg.checkAndRegister(SOURCE_EVENT_FIXTURE).status, 201);
  assert.equal(reg.checkAndRegister(SOURCE_EVENT_FIXTURE).status, 200);
  const altered = {
    ...SOURCE_EVENT_FIXTURE,
    payload: { ...SOURCE_EVENT_FIXTURE.payload, operator: 'different-operator' },
  };
  assert.equal(reg.checkAndRegister(altered).status, 409);
});

test('validator rejects transfer event and unexpected balance field', () => {
  const transferCheck = validateEventEnvelope(INVALID_TRANSFER_FIXTURE, { verifySignature: false });
  assert.equal(transferCheck.valid, false);
  assert.equal(transferCheck.httpStatus, 400);

  const balanceCheck = validateEventEnvelope(INVALID_BALANCE_FIXTURE, { verifySignature: false });
  assert.equal(balanceCheck.valid, false);
  assert.equal(balanceCheck.httpStatus, 400);
  assert.equal(balanceCheck.code, 'FORBIDDEN_ECONOMIC_LAYER');
});

test('worker manifest validator accepts closed extend_grid and rejects code/URLs/unknown/out-of-bounds', () => {
  const ok = validateWorkerManifest({
    version: 1,
    template: 'kepler-bls-v1',
    operation: 'extend_grid',
    input: 'verified-series',
    reuse: 'verified-restricted-run',
    grid: { first: 5000, last: 9999, scale: 10000 },
    limits: { timeout_seconds: 60, max_output_bytes: 2_000_000 },
  });
  assert.equal(ok.valid, true);

  const badCode = validateWorkerManifest({
    version: 1,
    template: 'kepler-bls-v1',
    operation: 'restricted_search',
    input: 'https://evil.example/script.py',
    command: 'rm -rf /',
    grid: { first: 10000, last: 50000, scale: 10000 },
    limits: { timeout_seconds: 60, max_output_bytes: 2_000_000 },
  });
  assert.equal(badCode.valid, false);

  const badBounds = validateWorkerManifest({
    version: 1,
    template: 'kepler-bls-v1',
    operation: 'restricted_search',
    input: 'verified-fits',
    grid: { first: 100, last: 99999, scale: 10000 },
    limits: { timeout_seconds: 60, max_output_bytes: 2_000_000 },
  });
  assert.equal(badBounds.valid, false);
});

test('SSRF guard blocks non-allowlisted URLs and private/metadata IPs in HOSTED_DEMO mode', () => {
  const allow = new Set(['https://core.scholarquorum.org']);
  assert.equal(
    validateUrlForSsrf('https://core.scholarquorum.org/v1/status', {
      hostedDemo: true,
      allowlistOrigins: allow,
    }).allowed,
    true
  );
  assert.equal(
    validateUrlForSsrf('http://169.254.169.254/computeMetadata/v1/', {
      hostedDemo: true,
      allowlistOrigins: allow,
    }).allowed,
    false
  );
  assert.equal(
    validateUrlForSsrf('http://10.0.0.5/v1/status', {
      hostedDemo: true,
      allowlistOrigins: allow,
    }).allowed,
    false
  );
  assert.equal(
    validateUrlForSsrf('https://other-host.example/v1/status', {
      hostedDemo: true,
      allowlistOrigins: allow,
    }).allowed,
    false
  );
});
