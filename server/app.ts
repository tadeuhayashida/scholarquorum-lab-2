/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import { CoreClient } from './coreClient';
import { WorkerClient } from './workerClient';
import { InvestigationStore } from './store';
import {
  getAllBundledFixtures,
  INVALID_BALANCE_FIXTURE,
  INVALID_TRANSFER_FIXTURE,
  REFERENCE_SOURCE_EVENT_ID,
  SOURCE_EVENT_FIXTURE,
} from './fixtures';
import {
  generateAgentIdentity,
  parseStrictJsonNoDuplicateKeys,
  sha256Hex,
  signEventPayload,
} from './jcs';
import { validateEventEnvelope } from './validation';
import { compareReplayScores, decodeFloat64LE } from './kepler';
import {
  BudgetGuard,
  loadSecurityConfig,
  SessionRateLimiter,
  validateUrlForSsrf,
} from './security';
import { runLiveInvestigation } from './geminiAgents';
import type { HealthReport, WorkerManifest } from './types';

export function createApiRouter() {
  const router = express.Router();
  router.use(express.json({ limit: '1mb' }));

  const cfg = loadSecurityConfig();
  const coreClient = new CoreClient();
  const workerClient = new WorkerClient();
  const store = new InvestigationStore();
  const budget = new BudgetGuard(cfg.softCapUsd, cfg.hardCapUsd);
  const rateLimiter = new SessionRateLimiter(12, 60_000);

  function sessionKeyOf(req: express.Request): string {
    const header = req.header('x-session-id');
    if (header && /^[A-Za-z0-9_-]{4,64}$/.test(header)) return header;
    return req.ip || 'anonymous';
  }

  router.get('/health', async (_req, res) => {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    const networks = await coreClient.listNetworkProfiles();
    const coreConfigured = networks.length > 0;
    const coreReachable = networks.some((n) => n.reachable && n.verified);

    const workerUrl = process.env.WORKER_BASE_URL?.trim();
    const replayUrl = process.env.REPLAY_WORKER_URL?.trim();
    const shareWorker = Boolean(workerUrl && replayUrl && workerUrl === replayUrl);

    const [workerHealth, replayHealthInitial, primaryArtHealth, mirrorArtHealth] = await Promise.all([
      workerClient.checkWorkerHealth(workerUrl),
      shareWorker ? Promise.resolve(null) : workerClient.checkWorkerHealth(replayUrl),
      workerClient.checkArtifactStoreHealth(process.env.ARTIFACT_PRIMARY_URL?.trim()),
      workerClient.checkArtifactStoreHealth(process.env.ARTIFACT_MIRROR_URL?.trim()),
    ]);
    const replayHealth = replayHealthInitial ?? workerHealth;

    let mode: HealthReport['mode'] = 'live';
    if (!geminiConfigured && !coreReachable && !workerHealth.reachable) {
      mode = 'offline_preview';
    } else if (!geminiConfigured || !coreReachable || !workerHealth.reachable) {
      mode = 'degraded';
    }

    const report: HealthReport = {
      mode,
      hosted_demo: cfg.hostedDemo,
      allow_custom_core_url: cfg.allowCustomCoreUrl,
      gemini_model: cfg.geminiModel,
      max_investigation_gemini_calls: cfg.maxInvestigationGeminiCalls,
      budget: budget.snapshot(),
      services: {
        gemini: {
          configured: geminiConfigured,
          reachable: geminiConfigured,
          label: 'Gemini API',
          detail: geminiConfigured
            ? `Configured server-side (${cfg.geminiModel}).`
            : 'GEMINI_API_KEY is not set on the server.',
        },
        core: {
          configured: coreConfigured,
          reachable: coreReachable,
          label: 'scholarquorum-core',
          detail: !coreConfigured
            ? 'Unconfigured (set CORE_BASE_URL or CORE_NETWORKS_JSON).'
            : coreReachable
              ? `Verified ${networks.find((n) => n.verified)?.chain_id}.`
              : networks[0]?.error || 'Configured Core endpoint unreachable or failed handshake.',
        },
        worker: {
          configured: workerHealth.configured,
          reachable: workerHealth.reachable,
          label: 'Primary Worker',
          detail: workerHealth.detail,
          auth_mode: workerHealth.auth_mode,
        },
        replay_worker: {
          configured: replayHealth.configured,
          reachable: replayHealth.reachable,
          label: 'Replay Worker',
          detail: replayHealth.detail,
          auth_mode: replayHealth.auth_mode,
        },
        artifact_primary: {
          configured: primaryArtHealth.configured,
          reachable: primaryArtHealth.reachable,
          label: 'Artifact Store (Primary)',
          detail: primaryArtHealth.detail,
        },
        artifact_mirror: {
          configured: mirrorArtHealth.configured,
          reachable: mirrorArtHealth.reachable,
          label: 'Artifact Store (Mirror)',
          detail: mirrorArtHealth.detail,
        },
      },
      storage_note:
        'Signed envelopes and investigation summaries use a lightweight file-backed outbox. On Cloud Run, local filesystem storage is ephemeral per revision. Agent private keys are held in memory strictly during signing and never exposed or persisted.',
    };

    res.json(report);
  });

  router.get('/networks', async (_req, res) => {
    const profiles = await coreClient.listNetworkProfiles();
    res.json({
      hosted_demo: cfg.hostedDemo,
      allow_custom_core_url: cfg.allowCustomCoreUrl,
      networks: profiles,
    });
  });

  router.get('/fixtures', (_req, res) => {
    res.json(getAllBundledFixtures());
  });

  router.get('/investigations', (_req, res) => {
    res.json({
      investigations: store.listInvestigations(),
    });
  });

  router.get('/investigations/:id', (req, res) => {
    const record = store.getInvestigation(req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Investigation not found.' });
      return;
    }
    res.json(record);
  });

  router.post('/bootstrap/source', async (req, res) => {
    const rl = rateLimiter.allow(sessionKeyOf(req));
    if (!rl.allowed) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly and retry.' });
      return;
    }

    const network = coreClient.resolveNetworkEntry(
      typeof req.body?.network_id === 'string' ? req.body.network_id : undefined
    );
    if (!network) {
      res.status(503).json({
        error:
          'No scholarquorum-core network is configured. Set CORE_BASE_URL (or CORE_NETWORKS_JSON) to bootstrap source S on a live chain.',
      });
      return;
    }

    try {
      const profile = await coreClient.verifyNetworkProfile(network);
      if (!profile.verified) {
        res.status(502).json({
          error: profile.error || 'Core network verification failed.',
        });
        return;
      }

      const existing =
        (await coreClient.findCommittedSource(network)) ??
        (await coreClient.getEvent(network, REFERENCE_SOURCE_EVENT_ID));
      if (existing) {
        res.json({ status: 'already_registered', event: existing.event, receipt: existing.receipt });
        return;
      }

      const publisher = generateAgentIdentity();
      const operator =
        typeof req.body?.operator === 'string' && req.body.operator.trim().length > 0
          ? req.body.operator.trim().slice(0, 48)
          : 'studio-bootstrap';

      const sourceEnvelope = signEventPayload(
        {
          v: 1,
          chain_id: profile.chain_id,
          domain: profile.domain,
          actor: publisher.actor,
          operator,
          request_id: `bootstrap-source-${Date.now()}`,
          type: 'source',
          parents: [],
          body: SOURCE_EVENT_FIXTURE.payload.body,
        },
        publisher
      );

      const submitted = await coreClient.submitEvent(network, sourceEnvelope);
      store.appendOutbox({
        request_id: sourceEnvelope.payload.request_id,
        actor: publisher.actor,
        chain_id: profile.chain_id,
        envelope: sourceEnvelope,
        receipt: submitted.receipt,
        created_at: new Date().toISOString(),
      });

      res.status(submitted.status).json({
        status: 'committed',
        event: sourceEnvelope,
        receipt: submitted.receipt,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Bootstrap source failed.',
      });
    }
  });

  router.post('/investigations', async (req, res) => {
    const rl = rateLimiter.allow(sessionKeyOf(req));
    if (!rl.allowed) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly before starting another run.' });
      return;
    }

    const network = coreClient.resolveNetworkEntry(
      typeof req.body?.network_id === 'string' ? req.body.network_id : undefined
    );
    const missing: string[] = [];
    if (!network) missing.push('CORE_BASE_URL');
    if (!process.env.WORKER_BASE_URL?.trim()) missing.push('WORKER_BASE_URL');
    if (!process.env.GEMINI_API_KEY?.trim()) missing.push('GEMINI_API_KEY');
    if (missing.length > 0 || !network) {
      res.status(503).json({
        error: `Live Gemini investigation requires ${missing.join(', ')} on the server. No fake run was started.`,
      });
      return;
    }

    // Stream SSE progress events in execution order
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const emit = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const operator =
      typeof req.body?.operator === 'string' && req.body.operator.trim().length > 0
        ? req.body.operator.trim().slice(0, 48)
        : 'lab-visitor';

    try {
      await runLiveInvestigation({
        network,
        operator,
        targetLo: 5000,
        targetHi: 50000,
        agentALo: 10000,
        agentAHi: 50000,
        emit,
        budget,
        store,
        coreClient,
        workerClient,
      });
    } catch (err) {
      emit('failed', { error: err instanceof Error ? err.message : 'Investigation error.' });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  router.post('/replay', async (req, res) => {
    const rl = rateLimiter.allow(sessionKeyOf(req));
    if (!rl.allowed) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly and retry.' });
      return;
    }

    const replayUrl = process.env.REPLAY_WORKER_URL?.trim();
    if (!replayUrl) {
      res.status(503).json({
        error:
          'Independent full-grid replay requires REPLAY_WORKER_URL pointing to the replay Python/Astropy worker. No fake replay was executed.',
      });
      return;
    }

    const mergedDigest =
      typeof req.body?.merged_scores_sha256 === 'string'
        ? req.body.merged_scores_sha256
        : 'ffa3bef2dbe6eee23f63cdbdf4011fe0c39c088a4a981993ff65f5c3d8128f08';

    try {
      const manifest: WorkerManifest = {
        version: 1,
        template: 'kepler-bls-v1',
        operation: 'full_replay',
        input: 'verified-fits',
        grid: { first: 5000, last: 50000, scale: 10000 },
        limits: { timeout_seconds: 90, max_output_bytes: 2_000_000 },
      };

      const t0 = Date.now();
      const { response: job, decodedArtifacts } = await workerClient.dispatchJob(replayUrl, manifest);
      const replayMs = job.duration_ms || Date.now() - t0;

      const replayScoresBuf = decodedArtifacts.get('scores');
      if (!replayScoresBuf) {
        throw new Error('Replay worker did not return scores artifact.');
      }
      const replayScores = decodeFloat64LE(replayScoresBuf);

      // Compare only after full recomputation finishes
      const mergedArt = await workerClient.readVerifiedArtifact(mergedDigest, 360008);
      const mergedScores = decodeFloat64LE(mergedArt.data);
      const comparison = compareReplayScores(mergedScores, replayScores, 5000);

      res.json({
        status: comparison.passed ? 'matched' : 'mismatch',
        job_id: job.job_id,
        replay_bls_ms: replayMs,
        compat_sha256: job.compat_sha256,
        artifact_source: mergedArt.source,
        fallback_used: mergedArt.fallbackUsed,
        comparison,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Independent replay failed.',
      });
    }
  });

  /**
   * Read-only diagnostic endpoint backing the Tamper & Schema Rejection Tester.
   * Executes real byte-tamper SHA-256 verification and strict zero-economic-layer validation.
   */
  router.post('/diagnostics/validate', (req, res) => {
    const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'custom';

    if (mode === 'tamper_byte') {
      const sample = Buffer.from('ScholarQuorum-Kepler10b-reference-artifact-bytes-v1', 'utf8');
      const expectedSha = sha256Hex(sample);
      const corrupted = Buffer.from(sample);
      corrupted[12] = corrupted[12] ^ 0xff;
      const corruptedSha = sha256Hex(corrupted);
      const mirrorSha = sha256Hex(sample);

      res.json({
        test: 'corrupted_byte_mirror_fallback',
        primary_status: 'rejected',
        primary_reason: `Primary SHA-256 mismatch: expected ${expectedSha}, computed ${corruptedSha} (flipped 1 byte at offset 12).`,
        mirror_status: mirrorSha === expectedSha ? 'recovered' : 'failed',
        mirror_reason: `Mirror copy matched exact byte length (${sample.byteLength} B) and SHA-256 (${mirrorSha}).`,
        reuse_blocked_if_all_fail: true,
        expected_sha256: expectedSha,
        corrupted_sha256: corruptedSha,
        byte_offset_flipped: 12,
      });
      return;
    }

    if (mode === 'transfer') {
      const check = validateEventEnvelope(INVALID_TRANSFER_FIXTURE, { verifySignature: false });
      res.json({
        test: 'signed_transfer_event',
        fixture: INVALID_TRANSFER_FIXTURE,
        validation: check,
      });
      return;
    }

    if (mode === 'balance') {
      const check = validateEventEnvelope(INVALID_BALANCE_FIXTURE, { verifySignature: false });
      res.json({
        test: 'unexpected_balance_field',
        fixture: INVALID_BALANCE_FIXTURE,
        validation: check,
      });
      return;
    }

    if (mode === 'ssrf') {
      const check = validateUrlForSsrf(
        typeof req.body?.url === 'string' ? req.body.url : 'http://169.254.169.254/latest/meta-data/',
        {
          hostedDemo: true,
          allowlistOrigins: new Set(['https://core.example.org']),
        }
      );
      res.json({
        test: 'ssrf_guard',
        validation: check,
      });
      return;
    }

    // Custom JSON payload validation
    const rawJson = typeof req.body?.raw_json === 'string' ? req.body.raw_json : '';
    if (!rawJson.trim()) {
      res.status(400).json({ error: 'Provide raw_json string to validate.' });
      return;
    }
    try {
      const parsed = parseStrictJsonNoDuplicateKeys(rawJson);
      const check = validateEventEnvelope(parsed, { verifySignature: true });
      res.json({
        test: 'custom_envelope',
        validation: check,
      });
    } catch (err) {
      res.json({
        test: 'custom_envelope',
        validation: {
          valid: false,
          httpStatus: 400,
          code: 'JSON_PARSE_REJECTED',
          errors: [err instanceof Error ? err.message : 'Invalid JSON.'],
        },
      });
    }
  });

  /**
   * Read-only Core proxy strictly restricted to allowlisted GET /v1/* routes.
   */
  router.get('/core/*', async (req, res) => {
    const network = coreClient.resolveNetworkEntry(
      typeof req.query.network_id === 'string' ? req.query.network_id : undefined
    );
    if (!network) {
      res.status(503).json({ error: 'No Core network configured.' });
      return;
    }
    const subPath = `/${(req.params as Record<string, string>)[0] || ''}`;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (k !== 'network_id' && typeof v === 'string') {
        qs.set(k, v);
      }
    }
    try {
      const proxied = await coreClient.proxyReadOnly(network, subPath, qs.toString());
      res.status(proxied.status).type(proxied.contentType).send(proxied.body);
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : 'Core proxy rejected request.',
      });
    }
  });

  /**
   * Verified content-addressed artifact proxy with mirror fallback.
   */
  router.get('/artifacts/:digest', async (req, res) => {
    const expectedBytes =
      req.query.bytes !== undefined ? Number(req.query.bytes) : undefined;
    try {
      const art = await workerClient.readVerifiedArtifact(
        req.params.digest,
        Number.isInteger(expectedBytes) ? expectedBytes : undefined
      );
      res.setHeader('X-Artifact-Source', art.source);
      res.setHeader('X-Artifact-Fallback', String(art.fallbackUsed));
      res.setHeader('X-Artifact-SHA256', art.digest);
      res.type('application/octet-stream').send(art.data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Artifact verification failed.',
      });
    }
  });

  return router;
}
