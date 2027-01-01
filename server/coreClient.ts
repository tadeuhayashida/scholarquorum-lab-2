/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { canonicalizeJCS, sha256Hex } from './jcs';
import {
  assertSafeResolvedHost,
  buildAllowlistOrigins,
  loadConfiguredNetworks,
  loadSecurityConfig,
  validateUrlForSsrf,
  type RawNetworkEntry,
} from './security';
import type { EventEnvelope, NetworkProfile, Receipt } from './types';

export interface CoreStatusResponse {
  chain_id: string;
  genesis_sha256: string;
  api_version: string;
  schema_version: number;
  committed_height: string;
  catching_up: boolean;
  validators_count: number;
  commit_threshold: number;
}

async function safeFetch(
  targetUrl: string,
  init: RequestInit,
  allowlistOrigins: Set<string>,
  hostedDemo: boolean,
  timeoutMs = 10_000
): Promise<Response> {
  const check = validateUrlForSsrf(targetUrl, {
    hostedDemo,
    allowlistOrigins: hostedDemo ? allowlistOrigins : undefined,
    allowLoopbackInDev: !hostedDemo,
  });
  if (!check.allowed || !check.url) {
    throw new Error(`Blocked Core URL: ${check.reason ?? 'disallowed target'}`);
  }
  await assertSafeResolvedHost(check.url, hostedDemo, hostedDemo ? allowlistOrigins : undefined);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(check.url.toString(), {
      ...init,
      redirect: 'error',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export class CoreClient {
  private readonly cfg = loadSecurityConfig();

  getConfiguredEntries(): RawNetworkEntry[] {
    return loadConfiguredNetworks();
  }

  getAllowlistOrigins(): Set<string> {
    return buildAllowlistOrigins(this.getConfiguredEntries());
  }

  resolveNetworkEntry(networkId?: string): RawNetworkEntry | null {
    const entries = this.getConfiguredEntries();
    if (entries.length === 0) return null;
    if (!networkId) return entries[0];
    return entries.find((e) => e.id === networkId) ?? null;
  }

  async verifyNetworkProfile(entry: RawNetworkEntry): Promise<NetworkProfile> {
    const allowlist = this.getAllowlistOrigins();
    const base = entry.base_url.replace(/\/+$/, '');
    try {
      const statusRes = await safeFetch(
        `${base}/v1/status`,
        { method: 'GET' },
        allowlist,
        this.cfg.hostedDemo,
        5000
      );
      if (!statusRes.ok) {
        return {
          id: entry.id,
          label: entry.label,
          base_url: base,
          chain_id: entry.chain_id,
          domain: entry.domain || '8d41345610c346e88f81f7d28f65ce5f',
          genesis_sha256: entry.genesis_sha256,
          verified: false,
          reachable: false,
          error: `GET /v1/status returned HTTP ${statusRes.status}.`,
        };
      }
      const status = (await statusRes.json()) as CoreStatusResponse;
      if (status.schema_version !== 1) {
        return {
          id: entry.id,
          label: entry.label,
          base_url: base,
          chain_id: entry.chain_id,
          domain: entry.domain || '8d41345610c346e88f81f7d28f65ce5f',
          genesis_sha256: entry.genesis_sha256,
          verified: false,
          reachable: true,
          status,
          error: `Unsupported schema_version ${status.schema_version} (expected 1).`,
        };
      }
      if (status.chain_id !== entry.chain_id) {
        return {
          id: entry.id,
          label: entry.label,
          base_url: base,
          chain_id: entry.chain_id,
          domain: entry.domain || '8d41345610c346e88f81f7d28f65ce5f',
          genesis_sha256: entry.genesis_sha256,
          verified: false,
          reachable: true,
          status,
          error: `chain_id mismatch: expected ${entry.chain_id}, got ${status.chain_id}.`,
        };
      }

      const genesisRes = await safeFetch(
        `${base}/v1/exports/genesis`,
        { method: 'GET' },
        allowlist,
        this.cfg.hostedDemo,
        5000
      );
      if (!genesisRes.ok) {
        return {
          id: entry.id,
          label: entry.label,
          base_url: base,
          chain_id: entry.chain_id,
          domain: entry.domain || '8d41345610c346e88f81f7d28f65ce5f',
          genesis_sha256: entry.genesis_sha256,
          verified: false,
          reachable: true,
          status,
          error: `GET /v1/exports/genesis returned HTTP ${genesisRes.status}.`,
        };
      }
      const genesisJson = (await genesisRes.json()) as {
        app_state?: { domain?: string };
      };
      const canonicalHash = sha256Hex(Buffer.from(canonicalizeJCS(genesisJson), 'utf8'));
      if (canonicalHash !== entry.genesis_sha256) {
        return {
          id: entry.id,
          label: entry.label,
          base_url: base,
          chain_id: entry.chain_id,
          domain: genesisJson.app_state?.domain || entry.domain || '8d41345610c346e88f81f7d28f65ce5f',
          genesis_sha256: entry.genesis_sha256,
          verified: false,
          reachable: true,
          status,
          error: `Genesis SHA-256 mismatch: expected ${entry.genesis_sha256}, computed ${canonicalHash}.`,
        };
      }

      return {
        id: entry.id,
        label: entry.label,
        base_url: base,
        chain_id: status.chain_id,
        domain: genesisJson.app_state?.domain || entry.domain || '8d41345610c346e88f81f7d28f65ce5f',
        genesis_sha256: canonicalHash,
        verified: true,
        reachable: true,
        status,
      };
    } catch (err) {
      return {
        id: entry.id,
        label: entry.label,
        base_url: base,
        chain_id: entry.chain_id,
        domain: entry.domain || '8d41345610c346e88f81f7d28f65ce5f',
        genesis_sha256: entry.genesis_sha256,
        verified: false,
        reachable: false,
        error: err instanceof Error ? err.message : 'Unable to reach Core endpoint.',
      };
    }
  }

  async listNetworkProfiles(): Promise<NetworkProfile[]> {
    const entries = this.getConfiguredEntries();
    if (entries.length === 0) return [];
    return Promise.all(entries.map((entry) => this.verifyNetworkProfile(entry)));
  }

  async proxyReadOnly(
    entry: RawNetworkEntry,
    subPath: string,
    queryString: string
  ): Promise<{ status: number; contentType: string; body: Buffer }> {
    // Strictly allow only read-only v1 endpoints
    const allowedPattern =
      /^\/v1\/(status|runs|events\/[0-9a-f]{64}|graph|exports\/(genesis|blocks\/\d+|commits\/\d+|results\/\d+|manifests\/[0-9a-f]{64}))$/;
    if (!allowedPattern.test(subPath)) {
      throw new Error(`Disallowed Core proxy path: ${subPath}`);
    }
    const base = entry.base_url.replace(/\/+$/, '');
    const target = `${base}${subPath}${queryString ? `?${queryString}` : ''}`;
    const res = await safeFetch(
      target,
      { method: 'GET', headers: { Accept: 'application/json' } },
      this.getAllowlistOrigins(),
      this.cfg.hostedDemo
    );
    const arrayBuf = await res.arrayBuffer();
    return {
      status: res.status,
      contentType: res.headers.get('content-type') || 'application/json',
      body: Buffer.from(arrayBuf),
    };
  }

  async submitEvent(
    entry: RawNetworkEntry,
    envelope: EventEnvelope
  ): Promise<{ status: number; receipt: Receipt }> {
    const base = entry.base_url.replace(/\/+$/, '');
    const res = await safeFetch(
      `${base}/v1/events`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': envelope.payload.request_id,
        },
        body: canonicalizeJCS(envelope),
      },
      this.getAllowlistOrigins(),
      this.cfg.hostedDemo,
      15_000
    );
    if (!res.ok && res.status !== 202 && res.status !== 200 && res.status !== 201) {
      const text = await res.text();
      throw new Error(`POST /v1/events failed (${res.status}): ${text}`);
    }
    const receipt = (await res.json()) as Receipt;
    return { status: res.status, receipt };
  }

  async getEvent(
    entry: RawNetworkEntry,
    eventId: string
  ): Promise<{ event: EventEnvelope; receipt: Receipt } | null> {
    if (!/^[0-9a-f]{64}$/.test(eventId)) return null;
    const base = entry.base_url.replace(/\/+$/, '');
    const res = await safeFetch(
      `${base}/v1/events/${eventId}`,
      { method: 'GET' },
      this.getAllowlistOrigins(),
      this.cfg.hostedDemo
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`GET /v1/events/${eventId} failed (${res.status}).`);
    }
    return (await res.json()) as { event: EventEnvelope; receipt: Receipt };
  }

  async findCommittedSource(
    entry: RawNetworkEntry
  ): Promise<{ event: EventEnvelope; receipt: Receipt } | null> {
    const base = entry.base_url.replace(/\/+$/, '');
    const res = await safeFetch(
      `${base}/v1/graph`,
      { method: 'GET', headers: { Accept: 'application/json' } },
      this.getAllowlistOrigins(),
      this.cfg.hostedDemo
    );
    if (!res.ok) {
      throw new Error(`GET /v1/graph failed (${res.status}).`);
    }
    const graph = (await res.json()) as {
      nodes?: Array<{ event_id?: string; type?: string }>;
    };
    const sourceNode = graph.nodes?.find(
      (n) => n.type === 'source' && typeof n.event_id === 'string' && /^[0-9a-f]{64}$/.test(n.event_id)
    );
    if (!sourceNode?.event_id) return null;
    return this.getEvent(entry, sourceNode.event_id);
  }

  async findRuns(
    entry: RawNetworkEntry,
    params: { compat_sha256: string; lo: number; hi: number; height?: string }
  ): Promise<{ runs: Array<{ event: EventEnvelope; receipt: Receipt }> }> {
    const qs = new URLSearchParams({
      compat_sha256: params.compat_sha256,
      lo: String(params.lo),
      hi: String(params.hi),
      include_reuse: 'true',
      limit: '25',
    });
    if (params.height) qs.set('height', params.height);
    const base = entry.base_url.replace(/\/+$/, '');
    const res = await safeFetch(
      `${base}/v1/runs?${qs.toString()}`,
      { method: 'GET' },
      this.getAllowlistOrigins(),
      this.cfg.hostedDemo
    );
    if (!res.ok) {
      throw new Error(`GET /v1/runs failed (${res.status}).`);
    }
    const data = (await res.json()) as
      | {
          items?: Array<{ event: EventEnvelope; receipt: Receipt }>;
          runs?: Array<{ event: EventEnvelope; receipt: Receipt }>;
        }
      | Array<{ event: EventEnvelope; receipt: Receipt }>;
    if (Array.isArray(data)) return { runs: data };
    return { runs: data.items ?? data.runs ?? [] };
  }
}
