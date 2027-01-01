/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import dns from 'node:dns/promises';
import net from 'node:net';
import { URL } from 'node:url';
import type { NetworkProfile } from './types';

export interface SecurityConfig {
  hostedDemo: boolean;
  allowCustomCoreUrl: boolean;
  maxInvestigationGeminiCalls: number;
  softCapUsd: number;
  hardCapUsd: number;
  geminiModel: string;
}

export function loadSecurityConfig(): SecurityConfig {
  const hostedDemo = process.env.HOSTED_DEMO !== 'false';
  const allowCustomCoreUrl = process.env.ALLOW_CUSTOM_CORE_URL === 'true';
  const maxInvestigationGeminiCalls = clampInt(
    process.env.MAX_INVESTIGATION_GEMINI_CALLS,
    8,
    1,
    16
  );
  const softCapUsd = clampFloat(process.env.PROJECT_SOFT_CAP_USD, 35, 1, 1000);
  const hardCapUsd = clampFloat(process.env.PROJECT_HARD_CAP_USD, 40, softCapUsd, 1000);
  const geminiModel = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';

  return {
    hostedDemo,
    allowCustomCoreUrl,
    maxInvestigationGeminiCalls,
    softCapUsd,
    hardCapUsd,
    geminiModel,
  };
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function clampFloat(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export interface RawNetworkEntry {
  id: string;
  label: string;
  base_url: string;
  chain_id: string;
  domain?: string;
  genesis_sha256: string;
}

export function loadConfiguredNetworks(): RawNetworkEntry[] {
  const jsonEnv = process.env.CORE_NETWORKS_JSON?.trim();
  if (jsonEnv) {
    try {
      const parsed = JSON.parse(jsonEnv) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is RawNetworkEntry =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as RawNetworkEntry).base_url === 'string' &&
            typeof (item as RawNetworkEntry).chain_id === 'string' &&
            typeof (item as RawNetworkEntry).genesis_sha256 === 'string'
        );
      }
    } catch {
      return [];
    }
  }

  const baseUrl = process.env.CORE_BASE_URL?.trim();
  const chainId = process.env.CORE_CHAIN_ID?.trim() || 'sq-demo-20270107-01';
  const genesisSha =
    process.env.CORE_GENESIS_SHA256?.trim() ||
    'd4bba4faaeaf94fb9fc6c83dec00be4e102aa12866d2d4d98f647a0dc29523da';
  const domain = process.env.CORE_DOMAIN?.trim() || '8d41345610c346e88f81f7d28f65ce5f';

  if (baseUrl) {
    return [
      {
        id: 'primary',
        label: `Configured Core (${chainId})`,
        base_url: baseUrl.replace(/\/+$/, ''),
        chain_id: chainId,
        domain,
        genesis_sha256: genesisSha,
      },
    ];
  }
  return [];
}

function isRfc1918Ipv4(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (!net.isIPv4(clean)) return false;
  const [a, b] = clean.split('.').map(Number);
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function isAlwaysBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 0 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80:')) return true;
    return false;
  }
  return true;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  if (isAlwaysBlockedIp(ip)) return true;
  if (isRfc1918Ipv4(ip)) return true;
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    return false;
  }
  return true;
}

export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
}

export function validateUrlForSsrf(
  rawUrl: string,
  options: {
    hostedDemo: boolean;
    allowlistOrigins?: Set<string>;
    allowLoopbackInDev?: boolean;
  }
): { allowed: boolean; url?: URL; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: 'Invalid URL syntax.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: `Disallowed URL scheme "${parsed.protocol}".` };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, reason: 'URLs containing embedded credentials are disallowed.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  const explicitlyAllowlisted = Boolean(options.allowlistOrigins?.has(parsed.origin));

  if (options.hostedDemo) {
    if (options.allowlistOrigins && !explicitlyAllowlisted) {
      return {
        allowed: false,
        reason: `Origin "${parsed.origin}" is not in the server-configured allowlist.`,
      };
    }
    if (isLoopbackHost(hostname) || hostname === 'metadata.google.internal') {
      return {
        allowed: false,
        reason: `Host "${hostname}" is blocked in hosted demo mode.`,
      };
    }
    if (net.isIP(hostname)) {
      if (isAlwaysBlockedIp(hostname)) {
        return {
          allowed: false,
          reason: `Private/reserved IP "${hostname}" is blocked in hosted demo mode.`,
        };
      }
      // Permit server-configured RFC-1918 VPC origins (e.g. Direct VPC egress to Core) only when explicitly allowlisted.
      if (isPrivateOrReservedIp(hostname) && !(explicitlyAllowlisted && isRfc1918Ipv4(hostname))) {
        return {
          allowed: false,
          reason: `Private/reserved IP "${hostname}" is blocked in hosted demo mode.`,
        };
      }
    }
  } else if (!options.allowLoopbackInDev) {
    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
      return { allowed: false, reason: `Private/reserved IP "${hostname}" is blocked.` };
    }
  }

  return { allowed: true, url: parsed };
}

export async function assertSafeResolvedHost(
  url: URL,
  hostedDemo: boolean,
  allowlistOrigins?: Set<string>
): Promise<void> {
  if (!hostedDemo) return;
  const hostname = url.hostname.toLowerCase();
  const explicitlyAllowlisted = Boolean(allowlistOrigins?.has(url.origin));
  const checkIp = (ip: string) => {
    if (isAlwaysBlockedIp(ip)) {
      throw new Error(`Blocked private/reserved IP address: ${ip}`);
    }
    if (isPrivateOrReservedIp(ip) && !(explicitlyAllowlisted && isRfc1918Ipv4(ip))) {
      throw new Error(`Host "${hostname}" resolved to blocked private/reserved IP ${ip}.`);
    }
  };
  if (net.isIP(hostname)) {
    checkIp(hostname);
    return;
  }
  const records = await dns.lookup(hostname, { all: true });
  for (const r of records) {
    checkIp(r.address);
  }
}

export function buildAllowlistOrigins(networks: NetworkProfile[] | RawNetworkEntry[]): Set<string> {
  const origins = new Set<string>();
  for (const n of networks) {
    try {
      origins.add(new URL(n.base_url).origin);
    } catch {
      // skip invalid env entries
    }
  }
  return origins;
}

/**
 * Simple per-session sliding-window rate limiter.
 */
export class SessionRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number
  ) {}

  allow(sessionKey: string, nowMs = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const cutoff = nowMs - this.windowMs;
    const prev = this.buckets.get(sessionKey) ?? [];
    const active = prev.filter((t) => t > cutoff);
    if (active.length >= this.maxRequests) {
      const oldest = active[0] ?? nowMs;
      return { allowed: false, retryAfterMs: Math.max(0, oldest + this.windowMs - nowMs) };
    }
    active.push(nowMs);
    this.buckets.set(sessionKey, active);
    return { allowed: true, retryAfterMs: 0 };
  }
}

/**
 * Gross-spend reservation guard (soft cap warns, hard cap blocks live Gemini launches).
 */
export class BudgetGuard {
  private reservedOrSpentUsd = 0;

  constructor(
    private readonly softCapUsd: number,
    private readonly hardCapUsd: number
  ) {}

  snapshot() {
    return {
      soft_cap_usd: this.softCapUsd,
      hard_cap_usd: this.hardCapUsd,
      reserved_or_spent_usd: Number(this.reservedOrSpentUsd.toFixed(6)),
      warning: this.reservedOrSpentUsd >= this.softCapUsd,
      blocked: this.reservedOrSpentUsd >= this.hardCapUsd,
    };
  }

  reserve(amountUsd: number): { allowed: boolean; reason?: string } {
    if (this.reservedOrSpentUsd + amountUsd > this.hardCapUsd) {
      return {
        allowed: false,
        reason: `Budget hard cap ($${this.hardCapUsd.toFixed(2)}) reached.`,
      };
    }
    this.reservedOrSpentUsd += amountUsd;
    return { allowed: true };
  }

  reconcile(reservedUsd: number, actualUsd: number): void {
    this.reservedOrSpentUsd = Math.max(0, this.reservedOrSpentUsd - reservedUsd + actualUsd);
  }
}
