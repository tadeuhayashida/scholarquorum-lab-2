/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { sha256Hex } from './jcs';
import { isLoopbackHost, loadSecurityConfig, validateUrlForSsrf } from './security';
import { validateWorkerManifest } from './validation';
import type { WorkerManifest } from './types';

export interface WorkerArtifactPayload {
  role: 'series' | 'scores' | 'merged_scores' | 'plot_data' | 'details';
  bytes: number;
  sha256: string;
  base64: string;
}

export interface WorkerJobResponse {
  job_id: string;
  operation: WorkerManifest['operation'];
  compat_sha256: string;
  duration_ms: number;
  artifacts: WorkerArtifactPayload[];
  details?: Record<string, unknown>;
}

export interface VerifiedArtifactRead {
  digest: string;
  bytes: number;
  data: Buffer;
  source: 'primary' | 'mirror';
  fallbackUsed: boolean;
  failures: string[];
}

async function fetchGcpAccessToken(): Promise<string> {
  const metaUrl =
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
  const res = await fetch(metaUrl, {
    headers: { 'Metadata-Flavor': 'Google' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch GCP access token from metadata server (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new Error('Metadata server response missing access_token.');
  }
  return json.access_token;
}

function parseGcsBucketUrl(baseUrl: string): string | null {
  try {
    const u = new URL(baseUrl);
    if (u.protocol !== 'https:' || u.hostname !== 'storage.googleapis.com') return null;
    const seg = u.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
    if (!seg || !/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(seg)) return null;
    return seg;
  } catch {
    return null;
  }
}

async function fetchOidcToken(audience: string): Promise<string> {
  // Cloud Run metadata server endpoint for audience-bound OIDC ID tokens.
  const metaUrl = `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(
    audience
  )}`;
  const res = await fetch(metaUrl, {
    headers: { 'Metadata-Flavor': 'Google' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch OIDC token from metadata server (HTTP ${res.status}).`);
  }
  return (await res.text()).trim();
}

export class WorkerClient {
  private readonly cfg = loadSecurityConfig();

  getWorkerAuthMode(): 'oidc' | 'bearer' | 'none' {
    const mode = (process.env.WORKER_AUTH_MODE || 'oidc').trim().toLowerCase();
    if (mode === 'bearer' || mode === 'none' || mode === 'oidc') return mode;
    return 'oidc';
  }

  private async buildAuthHeaders(targetUrl: string): Promise<Record<string, string>> {
    const mode = this.getWorkerAuthMode();
    if (mode === 'oidc') {
      const origin = new URL(targetUrl).origin;
      const token = await fetchOidcToken(origin);
      return { Authorization: `Bearer ${token}` };
    }
    if (mode === 'bearer') {
      const token = process.env.WORKER_BEARER_TOKEN?.trim();
      if (!token) {
        throw new Error('WORKER_AUTH_MODE=bearer requires WORKER_BEARER_TOKEN.');
      }
      return { Authorization: `Bearer ${token}` };
    }
    const hostname = new URL(targetUrl).hostname;
    if (!isLoopbackHost(hostname)) {
      throw new Error(
        `WORKER_AUTH_MODE=none is permitted only on localhost (refused for "${hostname}").`
      );
    }
    return {};
  }

  async checkWorkerHealth(baseUrl: string | undefined): Promise<{
    configured: boolean;
    reachable: boolean;
    detail: string;
    auth_mode: string;
  }> {
    const authMode = this.getWorkerAuthMode();
    if (!baseUrl) {
      return {
        configured: false,
        reachable: false,
        detail: 'Unconfigured (set WORKER_BASE_URL or REPLAY_WORKER_URL).',
        auth_mode: authMode,
      };
    }
    const clean = baseUrl.replace(/\/+$/, '');
    try {
      const headers = await this.buildAuthHeaders(clean);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(`${clean}/health`, {
          method: 'GET',
          headers,
          redirect: 'error',
          signal: controller.signal,
        });
        if (!res.ok) {
          return {
            configured: true,
            reachable: false,
            detail: `HTTP ${res.status} from worker /health.`,
            auth_mode: authMode,
          };
        }
        return {
          configured: true,
          reachable: true,
          detail: `Connected (${clean}).`,
          auth_mode: authMode,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return {
        configured: true,
        reachable: false,
        detail: err instanceof Error ? err.message : 'Worker unreachable.',
        auth_mode: authMode,
      };
    }
  }

  async dispatchJob(
    baseUrl: string,
    rawManifest: WorkerManifest,
    extraPayload?: { series_base64?: string; prior_scores_base64?: string }
  ): Promise<{ response: WorkerJobResponse; decodedArtifacts: Map<string, Buffer> }> {
    const validation = validateWorkerManifest(rawManifest);
    if (!validation.valid || !validation.manifest) {
      throw new Error(`Invalid worker manifest rejected: ${validation.errors.join(' ')}`);
    }

    const cleanBase = baseUrl.replace(/\/+$/, '');
    const allowlist = new Set([new URL(cleanBase).origin]);
    const ssrf = validateUrlForSsrf(`${cleanBase}/v1/jobs`, {
      hostedDemo: this.cfg.hostedDemo && !isLoopbackHost(new URL(cleanBase).hostname),
      allowlistOrigins: allowlist,
      allowLoopbackInDev: true,
    });
    if (!ssrf.allowed || !ssrf.url) {
      throw new Error(`Blocked worker URL: ${ssrf.reason}`);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(await this.buildAuthHeaders(cleanBase)),
    };

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      validation.manifest.limits.timeout_seconds * 1000
    );

    const inputs: Record<string, string> = {};
    if (extraPayload?.series_base64) inputs.series_b64 = extraPayload.series_base64;
    if (extraPayload?.prior_scores_base64) inputs.prior_scores_b64 = extraPayload.prior_scores_base64;

    let res: Response;
    try {
      res = await fetch(ssrf.url.toString(), {
        method: 'POST',
        headers,
        redirect: 'error',
        body: JSON.stringify({
          manifest: validation.manifest,
          ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Worker POST /v1/jobs failed (${res.status}): ${errText}`);
    }

    const rawJob = (await res.json()) as {
      job_id?: string;
      operation: WorkerManifest['operation'];
      compat_sha256: string;
      duration_ms?: number;
      timings?: { bls_seconds?: number; total_seconds?: number };
      artifacts?:
        | Array<{
            role: WorkerArtifactPayload['role'];
            bytes: number;
            sha256: string;
            base64?: string;
            content_b64?: string;
          }>
        | Record<
            string,
            {
              role?: WorkerArtifactPayload['role'];
              bytes: number;
              sha256: string;
              base64?: string;
              content_b64?: string;
            }
          >;
      details?: Record<string, unknown>;
    };

    const rawArtifacts: WorkerArtifactPayload[] = [];
    if (Array.isArray(rawJob.artifacts)) {
      for (const art of rawJob.artifacts) {
        const b64 = art.base64 ?? art.content_b64 ?? '';
        rawArtifacts.push({
          role: art.role,
          bytes: art.bytes,
          sha256: art.sha256,
          base64: b64,
        });
      }
    } else if (rawJob.artifacts && typeof rawJob.artifacts === 'object') {
      for (const [key, art] of Object.entries(rawJob.artifacts)) {
        const b64 = art.base64 ?? art.content_b64 ?? '';
        rawArtifacts.push({
          role: (art.role ?? key) as WorkerArtifactPayload['role'],
          bytes: art.bytes,
          sha256: art.sha256,
          base64: b64,
        });
      }
    }

    if (rawArtifacts.length === 0) {
      throw new Error('Worker returned zero artifacts.');
    }

    const job: WorkerJobResponse = {
      job_id: rawJob.job_id || 'worker-job',
      operation: rawJob.operation,
      compat_sha256: rawJob.compat_sha256,
      duration_ms:
        typeof rawJob.duration_ms === 'number'
          ? rawJob.duration_ms
          : Math.round((rawJob.timings?.bls_seconds ?? 0) * 1000),
      artifacts: rawArtifacts,
      details: rawJob.details,
    };

    let totalBytes = 0;
    const decoded = new Map<string, Buffer>();
    for (const art of job.artifacts) {
      const buf = Buffer.from(art.base64, 'base64');
      totalBytes += buf.byteLength;
      if (totalBytes > validation.manifest.limits.max_output_bytes) {
        throw new Error(
          `Worker output exceeded manifest max_output_bytes (${validation.manifest.limits.max_output_bytes}).`
        );
      }
      if (buf.byteLength !== art.bytes) {
        throw new Error(
          `Artifact "${art.role}" byte length mismatch: expected ${art.bytes}, got ${buf.byteLength}.`
        );
      }
      const computed = sha256Hex(buf);
      if (computed !== art.sha256) {
        throw new Error(
          `Artifact "${art.role}" SHA-256 mismatch: expected ${art.sha256}, computed ${computed}.`
        );
      }
      decoded.set(art.role, buf);
    }

    return { response: job, decodedArtifacts: decoded };
  }

  /**
   * Stores a content-addressed artifact to configured Primary and Mirror stores
   * via PUT /sha256/{digest}, verifying digest locally first.
   */
  async storeArtifact(
    digest: string,
    data: Buffer
  ): Promise<{ primaryOk: boolean; mirrorOk: boolean; failures: string[] }> {
    if (!/^[0-9a-f]{64}$/.test(digest)) {
      throw new Error('Artifact digest must be a 64-character lowercase hex SHA-256 string.');
    }
    const actual = sha256Hex(data);
    if (actual !== digest) {
      throw new Error(`Refusing to store artifact: expected SHA-256 ${digest}, got ${actual}.`);
    }
    const primaryBase = process.env.ARTIFACT_PRIMARY_URL?.trim()?.replace(/\/+$/, '');
    const mirrorBase = process.env.ARTIFACT_MIRROR_URL?.trim()?.replace(/\/+$/, '');
    const failures: string[] = [];
    let primaryOk = false;
    let mirrorOk = false;

    const putOne = async (label: 'primary' | 'mirror', baseUrl: string): Promise<boolean> => {
      try {
        const gcsBucket = parseGcsBucketUrl(baseUrl);
        if (gcsBucket) {
          const token = await fetchGcpAccessToken();
          const uploadUrl = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(
            gcsBucket
          )}/o?uploadType=media&name=${encodeURIComponent(
            `sha256/${digest}`
          )}&ifGenerationMatch=0`;
          const res = await fetch(uploadUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/octet-stream',
            },
            body: new Uint8Array(data),
            redirect: 'error',
          });
          // 412 Precondition Failed with ifGenerationMatch=0 means the immutable object already exists.
          if (res.ok || res.status === 412) {
            return true;
          }
          failures.push(`${label} GCS upload returned HTTP ${res.status}.`);
          return false;
        }
        const res = await fetch(`${baseUrl}/sha256/${digest}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: new Uint8Array(data),
          redirect: 'error',
        });
        if (!res.ok) {
          failures.push(`${label} PUT returned HTTP ${res.status}.`);
          return false;
        }
        return true;
      } catch (err) {
        failures.push(
          `${label} PUT failed: ${err instanceof Error ? err.message : 'unknown error'}.`
        );
        return false;
      }
    };

    if (primaryBase) primaryOk = await putOne('primary', primaryBase);
    if (mirrorBase) mirrorOk = await putOne('mirror', mirrorBase);
    return { primaryOk, mirrorOk, failures };
  }

  /**
   * Reads a content-addressed artifact by SHA-256 digest from primary store,
   * falling back to mirror on error, byte-length mismatch, or SHA-256 corruption.
   */
  async readVerifiedArtifact(
    digest: string,
    expectedBytes?: number,
    options?: { simulatePrimaryCorruption?: boolean }
  ): Promise<VerifiedArtifactRead> {
    if (!/^[0-9a-f]{64}$/.test(digest)) {
      throw new Error('Artifact digest must be a 64-character lowercase hex SHA-256 string.');
    }

    const primaryBase = process.env.ARTIFACT_PRIMARY_URL?.trim()?.replace(/\/+$/, '');
    const mirrorBase = process.env.ARTIFACT_MIRROR_URL?.trim()?.replace(/\/+$/, '');
    const failures: string[] = [];

    const candidates: Array<{ source: 'primary' | 'mirror'; url: string }> = [];
    if (primaryBase) candidates.push({ source: 'primary', url: `${primaryBase}/sha256/${digest}` });
    if (mirrorBase) candidates.push({ source: 'mirror', url: `${mirrorBase}/sha256/${digest}` });

    if (candidates.length === 0) {
      throw new Error('No artifact store configured (set ARTIFACT_PRIMARY_URL / ARTIFACT_MIRROR_URL).');
    }

    for (const c of candidates) {
      try {
        const res = await fetch(c.url, { method: 'GET', redirect: 'error' });
        if (!res.ok) {
          failures.push(`${c.source} (${c.url}) returned HTTP ${res.status}.`);
          continue;
        }
        const raw = Buffer.from(await res.arrayBuffer());
        const buf =
          c.source === 'primary' && options?.simulatePrimaryCorruption && raw.length > 0
            ? Buffer.from(raw.map((b, i) => (i === 0 ? b ^ 0xff : b)))
            : raw;

        if (expectedBytes !== undefined && buf.byteLength !== expectedBytes) {
          failures.push(
            `${c.source} byte-length mismatch: expected ${expectedBytes}, got ${buf.byteLength}.`
          );
          continue;
        }
        const actualDigest = sha256Hex(buf);
        if (actualDigest !== digest) {
          failures.push(
            `${c.source} SHA-256 mismatch: expected ${digest}, computed ${actualDigest}.`
          );
          continue;
        }
        return {
          digest,
          bytes: buf.byteLength,
          data: buf,
          source: c.source,
          fallbackUsed: c.source === 'mirror' && failures.length > 0,
          failures,
        };
      } catch (err) {
        failures.push(
          `${c.source} fetch failed: ${err instanceof Error ? err.message : 'unknown error'}.`
        );
      }
    }

    throw new Error(`All artifact copies failed verification. ${failures.join(' | ')}`);
  }

  async checkArtifactStoreHealth(baseUrl: string | undefined): Promise<{
    configured: boolean;
    reachable: boolean;
    detail: string;
  }> {
    if (!baseUrl) {
      return {
        configured: false,
        reachable: false,
        detail: 'Unconfigured.',
      };
    }
    const clean = baseUrl.replace(/\/+$/, '');
    try {
      const gcsBucket = parseGcsBucketUrl(clean);
      if (gcsBucket) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        try {
          let headers: Record<string, string> = {};
          try {
            const token = await fetchGcpAccessToken();
            headers = { Authorization: `Bearer ${token}` };
          } catch {
            // Fall back to unauthenticated bucket check when not running on GCP metadata.
          }
          const res = await fetch(
            `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(gcsBucket)}`,
            {
              method: 'GET',
              headers,
              redirect: 'error',
              signal: controller.signal,
            }
          );
          return {
            configured: true,
            reachable: res.ok,
            detail: res.ok
              ? `Connected GCS bucket (${gcsBucket}).`
              : `HTTP ${res.status} checking GCS bucket (${gcsBucket}).`,
          };
        } finally {
          clearTimeout(timer);
        }
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        const res = await fetch(`${clean}/health`, {
          method: 'GET',
          redirect: 'error',
          signal: controller.signal,
        });
        return {
          configured: true,
          reachable: res.ok,
          detail: res.ok ? `Connected (${clean}).` : `HTTP ${res.status} (${clean}).`,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return {
        configured: true,
        reachable: false,
        detail: err instanceof Error ? err.message : 'Unreachable.',
      };
    }
  }
}
