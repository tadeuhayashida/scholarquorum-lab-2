/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { CoreClient } from './coreClient';
import { WorkerClient } from './workerClient';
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
  // Allowlisted RFC-1918 VPC origin (Direct VPC egress to Core) is permitted; metadata is never permitted.
  const vpcAllow = new Set(['http://10.42.0.2:8080', 'http://169.254.169.254']);
  assert.equal(
    validateUrlForSsrf('http://10.42.0.2:8080/v1/status', {
      hostedDemo: true,
      allowlistOrigins: vpcAllow,
    }).allowed,
    true
  );
  assert.equal(
    validateUrlForSsrf('http://169.254.169.254/computeMetadata/v1/', {
      hostedDemo: true,
      allowlistOrigins: vpcAllow,
    }).allowed,
    false
  );
});

test('CoreClient.findRuns parses { height, items } returned by scholarquorum-core', async () => {
  const server = http.createServer((req, res) => {
    if (req.url?.startsWith('/v1/runs')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          height: '3',
          items: [
            {
              event: RUN_A_EVENT_FIXTURE,
              receipt: {
                network: { chain_id: 'sq-demo-20270107-01', genesis_sha256: REFERENCE_GENESIS_SHA256 },
                event_id: REFERENCE_RUN_A_EVENT_ID,
                tx_hash: REFERENCE_RUN_A_TX_HASH,
                request_id: 'case-0001-A-run',
                height: '3',
                block_id: { hash: 'a'.repeat(64), parts: { total: 1, hash: 'b'.repeat(64) } },
                event_index: 0,
                application: { accepted: true, code: 0 },
                inclusion: { status: 'committed', committed: true },
                proofs: { block: '/v1/exports/blocks/3', commit: '/v1/exports/commits/3', execution: '/v1/exports/results/3' },
              },
            },
          ],
        })
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const prevHosted = process.env.HOSTED_DEMO;
  process.env.HOSTED_DEMO = 'false';
  try {
    const client = new CoreClient();
    const res = await client.findRuns(
      {
        id: 'test',
        label: 'Test Core',
        base_url: `http://127.0.0.1:${addr.port}`,
        chain_id: 'sq-demo-20270107-01',
        genesis_sha256: REFERENCE_GENESIS_SHA256,
      },
      { compat_sha256: REFERENCE_COMPAT_SHA256, lo: 5000, hi: 50000 }
    );
    assert.equal(res.runs.length, 1);
    assert.equal(res.runs[0].event.event_id, REFERENCE_RUN_A_EVENT_ID);
  } finally {
    if (prevHosted === undefined) delete process.env.HOSTED_DEMO;
    else process.env.HOSTED_DEMO = prevHosted;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('WorkerClient normalizes object-map content_b64 artifacts and verifies digests', async () => {
  const scoresBuf = Buffer.from(new Float64Array([1.0, 2.0, 3.0]).buffer);
  const scoresSha = sha256Hex(scoresBuf);
  let capturedBody: Record<string, unknown> | null = null;

  const server = http.createServer((req, res) => {
    if (req.url === '/v1/jobs' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        capturedBody = JSON.parse(body) as Record<string, unknown>;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ok',
            operation: 'extend_grid',
            compat_sha256: REFERENCE_COMPAT_SHA256,
            timings: { bls_seconds: 0.0895, total_seconds: 0.1 },
            artifacts: {
              scores: {
                role: 'scores',
                bytes: scoresBuf.byteLength,
                sha256: scoresSha,
                content_b64: scoresBuf.toString('base64'),
              },
            },
          })
        );
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const prevAuth = process.env.WORKER_AUTH_MODE;
  const prevHosted = process.env.HOSTED_DEMO;
  process.env.WORKER_AUTH_MODE = 'none';
  process.env.HOSTED_DEMO = 'false';
  try {
    const client = new WorkerClient();
    const { response, decodedArtifacts } = await client.dispatchJob(
      `http://127.0.0.1:${addr.port}`,
      {
        version: 1,
        template: 'kepler-bls-v1',
        operation: 'extend_grid',
        input: 'verified-series',
        reuse: 'verified-restricted-run',
        grid: { first: 5000, last: 9999, scale: 10000 },
        limits: { timeout_seconds: 30, max_output_bytes: 2_000_000 },
      },
      { series_base64: Buffer.from('abc').toString('base64') }
    );
    assert.ok(capturedBody && 'inputs' in capturedBody);
    assert.equal(response.duration_ms, 90);
    assert.equal(response.artifacts.length, 1);
    assert.equal(decodedArtifacts.get('scores')?.byteLength, scoresBuf.byteLength);
  } finally {
    if (prevAuth === undefined) delete process.env.WORKER_AUTH_MODE;
    else process.env.WORKER_AUTH_MODE = prevAuth;
    if (prevHosted === undefined) delete process.env.HOSTED_DEMO;
    else process.env.HOSTED_DEMO = prevHosted;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('WorkerClient storeArtifact and readVerifiedArtifact recover from 1-byte Primary corruption via Mirror', async () => {
  const payload = Buffer.from('ScholarQuorum-mirror-recovery-test-bytes');
  const digest = sha256Hex(payload);
  const primaryStore = new Map<string, Buffer>();
  const mirrorStore = new Map<string, Buffer>();

  const makeStoreServer = (storeMap: Map<string, Buffer>) =>
    http.createServer((req, res) => {
      const m = req.url?.match(/^\/sha256\/([0-9a-f]{64})$/);
      if (!m) {
        res.writeHead(404);
        res.end();
        return;
      }
      const key = m[1];
      if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          storeMap.set(key, Buffer.concat(chunks));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ digest: key }));
        });
        return;
      }
      if (req.method === 'GET') {
        const data = storeMap.get(key);
        if (!data) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.end(data);
        return;
      }
      res.writeHead(405);
      res.end();
    });

  const s1 = makeStoreServer(primaryStore);
  const s2 = makeStoreServer(mirrorStore);
  await Promise.all([
    new Promise<void>((r) => s1.listen(0, '127.0.0.1', r)),
    new Promise<void>((r) => s2.listen(0, '127.0.0.1', r)),
  ]);
  const p1 = (s1.address() as { port: number }).port;
  const p2 = (s2.address() as { port: number }).port;
  const prevPrimary = process.env.ARTIFACT_PRIMARY_URL;
  const prevMirror = process.env.ARTIFACT_MIRROR_URL;
  process.env.ARTIFACT_PRIMARY_URL = `http://127.0.0.1:${p1}`;
  process.env.ARTIFACT_MIRROR_URL = `http://127.0.0.1:${p2}`;
  try {
    const client = new WorkerClient();
    const putRes = await client.storeArtifact(digest, payload);
    assert.equal(putRes.primaryOk, true);
    assert.equal(putRes.mirrorOk, true);

    // Flip 1 byte in Primary
    const corrupted = Buffer.from(primaryStore.get(digest)!);
    corrupted[0] ^= 0xff;
    primaryStore.set(digest, corrupted);

    const read = await client.readVerifiedArtifact(digest, payload.byteLength);
    assert.equal(read.source, 'mirror');
    assert.equal(read.fallbackUsed, true);
    assert.equal(read.data.equals(payload), true);
  } finally {
    if (prevPrimary === undefined) delete process.env.ARTIFACT_PRIMARY_URL;
    else process.env.ARTIFACT_PRIMARY_URL = prevPrimary;
    if (prevMirror === undefined) delete process.env.ARTIFACT_MIRROR_URL;
    else process.env.ARTIFACT_MIRROR_URL = prevMirror;
    await Promise.all([
      new Promise<void>((r) => s1.close(() => r())),
      new Promise<void>((r) => s2.close(() => r())),
    ]);
  }
});
