/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ALLOWED_EVENT_TYPES,
  type EventEnvelope,
  type EventPayload,
  type EventType,
  type WorkerManifest,
} from './types';
import { canonicalizeJCS, verifyEventEnvelopeSignature } from './jcs';

const FORBIDDEN_KEYS = new Set([
  'balance',
  'balances',
  'coin',
  'coins',
  'token',
  'tokens',
  'transfer',
  'amount',
  'fee',
  'fees',
  'reward',
  'rewards',
  'stake',
  'staking',
  'wallet',
  'account',
  'accounts',
  'gas',
  'price',
  'credit',
]);

const ALLOWED_ENVELOPE_KEYS = new Set(['event_id', 'payload', 'signature']);
const ALLOWED_PAYLOAD_KEYS = new Set([
  'v',
  'chain_id',
  'domain',
  'actor',
  'operator',
  'request_id',
  'type',
  'parents',
  'body',
]);
const ALLOWED_PARENT_KEYS = new Set(['rel', 'id']);
const ALLOWED_ARTIFACT_KEYS = new Set(['role', 'bytes', 'sha256']);

const ALLOWED_BODY_KEYS: Record<EventType, Set<string>> = {
  source: new Set(['paper', 'dataset']),
  run: new Set([
    'model',
    'method',
    'lo',
    'hi',
    'scale',
    'unit',
    'peak_index',
    'peak_score',
    'artifacts',
    'compat_sha256',
  ]),
  claim: new Set([
    'period_days',
    'peak_index',
    'lo',
    'hi',
    'scale',
    'unit',
    'statement',
    'limitation',
    'model',
  ]),
  reuse: new Set([
    'target_lo',
    'target_hi',
    'scale',
    'unit',
    'reused_count',
    'computed_count',
    'combined_count',
    'peak_index',
    'peak_score',
    'artifacts',
    'compat_sha256',
  ]),
  review: new Set([
    'verdict',
    'compared_count',
    'max_abs_diff',
    'peak_index_match',
    'replay_peak_index',
    'replay_peak_score',
    'artifacts',
    'compat_sha256',
    'notes',
  ]),
  challenge: new Set([
    'kind',
    'claim_period_days',
    'observed_period_days',
    'double_period_delta_days',
    'tolerance_days',
    'reason',
    'model',
  ]),
  correction: new Set([
    'supersedes_id',
    'previous_period_days',
    'corrected_period_days',
    'reference_period_days',
    'delta_from_reference_days',
    'peak_index',
    'peak_score',
    'statement',
    'model',
  ]),
  withdrawal: new Set(['reason', 'target_id']),
};

const HEX64 = /^[0-9a-f]{64}$/;
const ACTOR_RE = /^[A-Za-z0-9_-]{43}$/;
const SIG_RE = /^[A-Za-z0-9_-]{86}$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function scanForbiddenEconomicKeys(value: unknown, path: string): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = scanForbiddenEconomicKeys(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k.toLowerCase())) {
        return `Forbidden economic-layer field "${k}" at ${path}.${k}.`;
      }
      const hit = scanForbiddenEconomicKeys(v, `${path}.${k}`);
      if (hit) return hit;
    }
  }
  return null;
}

export interface ValidationResult {
  valid: boolean;
  httpStatus: 200 | 400 | 422;
  code: string;
  errors: string[];
}

export function validateEventEnvelope(
  rawEnvelope: unknown,
  options: {
    expectedChainId?: string;
    expectedDomain?: string;
    knownParentIds?: Set<string>;
    verifySignature?: boolean;
  } = {}
): ValidationResult {
  const errors: string[] = [];

  if (!isPlainObject(rawEnvelope)) {
    return {
      valid: false,
      httpStatus: 400,
      code: 'MALFORMED_ENVELOPE',
      errors: ['Event envelope must be a JSON object.'],
    };
  }

  for (const key of Object.keys(rawEnvelope)) {
    if (!ALLOWED_ENVELOPE_KEYS.has(key)) {
      errors.push(`Unknown envelope field "${key}".`);
    }
  }

  if (isPlainObject(rawEnvelope.payload) && rawEnvelope.payload.type === 'transfer') {
    const econDetail = scanForbiddenEconomicKeys(rawEnvelope, 'envelope');
    return {
      valid: false,
      httpStatus: 400,
      code: 'FORBIDDEN_EVENT_TYPE',
      errors: [
        'Event type "transfer" is rejected by the zero-economic-layer rule.',
        ...(econDetail ? [econDetail] : []),
      ],
    };
  }

  const econHit = scanForbiddenEconomicKeys(rawEnvelope, 'envelope');
  if (econHit) {
    return {
      valid: false,
      httpStatus: 400,
      code: 'FORBIDDEN_ECONOMIC_LAYER',
      errors: [econHit],
    };
  }

  const { event_id, payload, signature } = rawEnvelope;
  if (typeof event_id !== 'string' || !HEX64.test(event_id)) {
    errors.push('event_id must be a 64-character lowercase hex SHA-256 digest.');
  }
  if (typeof signature !== 'string' || !SIG_RE.test(signature)) {
    errors.push('signature must be an 86-character unpadded base64url Ed25519 signature.');
  }
  if (!isPlainObject(payload)) {
    return {
      valid: false,
      httpStatus: 400,
      code: 'MALFORMED_PAYLOAD',
      errors: [...errors, 'payload must be a JSON object.'],
    };
  }

  for (const key of Object.keys(payload)) {
    if (!ALLOWED_PAYLOAD_KEYS.has(key)) {
      errors.push(`Unknown payload field "${key}".`);
    }
  }

  if (payload.v !== 1) {
    errors.push('payload.v must be integer 1.');
  }
  if (typeof payload.chain_id !== 'string' || payload.chain_id.length === 0) {
    errors.push('payload.chain_id must be a non-empty string.');
  }
  if (typeof payload.domain !== 'string' || payload.domain.length === 0) {
    errors.push('payload.domain must be a non-empty string.');
  }
  if (typeof payload.actor !== 'string' || !ACTOR_RE.test(payload.actor)) {
    errors.push('payload.actor must be a 43-character unpadded base64url Ed25519 public key.');
  }
  if (typeof payload.operator !== 'string' || payload.operator.length === 0) {
    errors.push('payload.operator must be a non-empty string.');
  }
  if (typeof payload.request_id !== 'string' || payload.request_id.length === 0) {
    errors.push('payload.request_id must be a non-empty string.');
  }

  const eventType = payload.type;
  if (typeof eventType !== 'string' || !ALLOWED_EVENT_TYPES.includes(eventType as EventType)) {
    return {
      valid: false,
      httpStatus: 400,
      code: eventType === 'transfer' ? 'FORBIDDEN_EVENT_TYPE' : 'INVALID_EVENT_TYPE',
      errors: [
        ...errors,
        `Event type "${String(eventType)}" is rejected. Allowed types: ${ALLOWED_EVENT_TYPES.join(', ')}.`,
      ],
    };
  }

  if (!Array.isArray(payload.parents)) {
    errors.push('payload.parents must be an array.');
  } else {
    for (let i = 0; i < payload.parents.length; i++) {
      const p = payload.parents[i];
      if (!isPlainObject(p)) {
        errors.push(`payload.parents[${i}] must be an object.`);
        continue;
      }
      for (const k of Object.keys(p)) {
        if (!ALLOWED_PARENT_KEYS.has(k)) {
          errors.push(`Unknown field "${k}" in payload.parents[${i}].`);
        }
      }
      if (typeof p.rel !== 'string' || p.rel.length === 0) {
        errors.push(`payload.parents[${i}].rel must be a non-empty string.`);
      }
      if (typeof p.id !== 'string' || !HEX64.test(p.id)) {
        errors.push(`payload.parents[${i}].id must be a 64-char hex event_id.`);
      } else if (options.knownParentIds && !options.knownParentIds.has(p.id)) {
        return {
          valid: false,
          httpStatus: 422,
          code: 'MISSING_PARENT',
          errors: [`Missing parent event ${p.id} for relation "${String(p.rel)}".`],
        };
      }
    }
  }

  if (!isPlainObject(payload.body)) {
    errors.push('payload.body must be an object.');
  } else {
    const allowedBody = ALLOWED_BODY_KEYS[eventType as EventType];
    for (const k of Object.keys(payload.body)) {
      if (!allowedBody.has(k)) {
        errors.push(`Unknown field "${k}" in ${eventType} event body.`);
      }
    }
    if (eventType === 'source') {
      const paper = payload.body.paper;
      const dataset = payload.body.dataset;
      if (isPlainObject(paper)) {
        const allowedPaper = new Set(['doi', 'version', 'date', 'locator', 'bytes', 'sha256']);
        for (const k of Object.keys(paper)) {
          if (!allowedPaper.has(k)) errors.push(`Unknown field "${k}" in source.body.paper.`);
        }
      } else {
        errors.push('source.body.paper must be an object.');
      }
      if (isPlainObject(dataset)) {
        const allowedDs = new Set(['id', 'version', 'file', 'bytes', 'sha256', 'copies']);
        for (const k of Object.keys(dataset)) {
          if (!allowedDs.has(k)) errors.push(`Unknown field "${k}" in source.body.dataset.`);
        }
      } else {
        errors.push('source.body.dataset must be an object.');
      }
    }
    if (eventType === 'run' || eventType === 'reuse') {
      if ('peak_score' in payload.body && typeof payload.body.peak_score !== 'string') {
        errors.push('peak_score must be encoded as a decimal string for canonical precision.');
      }
      if ('artifacts' in payload.body) {
        if (!Array.isArray(payload.body.artifacts)) {
          errors.push('body.artifacts must be an array.');
        } else {
          for (let i = 0; i < payload.body.artifacts.length; i++) {
            const a = payload.body.artifacts[i];
            if (!isPlainObject(a)) {
              errors.push(`body.artifacts[${i}] must be an object.`);
              continue;
            }
            for (const k of Object.keys(a)) {
              if (!ALLOWED_ARTIFACT_KEYS.has(k)) {
                errors.push(`Unknown field "${k}" in body.artifacts[${i}].`);
              }
            }
            if (typeof a.sha256 !== 'string' || !HEX64.test(a.sha256)) {
              errors.push(`body.artifacts[${i}].sha256 must be 64-char hex.`);
            }
            if (!Number.isInteger(a.bytes) || (a.bytes as number) < 0) {
              errors.push(`body.artifacts[${i}].bytes must be a non-negative integer.`);
            }
          }
        }
      }
    }
  }

  if (errors.length > 0) {
    return {
      valid: false,
      httpStatus: 400,
      code: 'SCHEMA_REJECTED',
      errors,
    };
  }

  const typedPayload = payload as unknown as EventPayload;
  if (options.expectedChainId && typedPayload.chain_id !== options.expectedChainId) {
    return {
      valid: false,
      httpStatus: 422,
      code: 'CHAIN_ID_MISMATCH',
      errors: [
        `chain_id mismatch: expected "${options.expectedChainId}", got "${typedPayload.chain_id}".`,
      ],
    };
  }
  if (options.expectedDomain && typedPayload.domain !== options.expectedDomain) {
    return {
      valid: false,
      httpStatus: 422,
      code: 'DOMAIN_MISMATCH',
      errors: [
        `domain mismatch: expected "${options.expectedDomain}", got "${typedPayload.domain}".`,
      ],
    };
  }

  if (options.verifySignature !== false) {
    const sigCheck = verifyEventEnvelopeSignature(rawEnvelope as unknown as EventEnvelope);
    if (!sigCheck.valid) {
      return {
        valid: false,
        httpStatus: 422,
        code: 'INVALID_SIGNATURE',
        errors: [sigCheck.reason ?? 'Invalid signature.'],
      };
    }
  }

  return {
    valid: true,
    httpStatus: 200,
    code: 'VALID',
    errors: [],
  };
}

/**
 * In-memory / reusable idempotency tracker keyed by (chain_id, actor, request_id).
 */
export interface IdempotencyDecision {
  status: 201 | 200 | 409;
  reason: string;
  existingEventId?: string;
}

export class IdempotencyRegistry {
  private readonly entries = new Map<string, { payloadCanonical: string; eventId: string }>();

  private keyOf(chainId: string, actor: string, requestId: string): string {
    return `${chainId}\u0000${actor}\u0000${requestId}`;
  }

  checkAndRegister(envelope: EventEnvelope): IdempotencyDecision {
    const key = this.keyOf(
      envelope.payload.chain_id,
      envelope.payload.actor,
      envelope.payload.request_id
    );
    const canonical = canonicalizeJCS(envelope.payload);
    const existing = this.entries.get(key);
    if (!existing) {
      this.entries.set(key, { payloadCanonical: canonical, eventId: envelope.event_id });
      return { status: 201, reason: 'First submission accepted.' };
    }
    if (existing.payloadCanonical === canonical) {
      return {
        status: 200,
        reason: 'Idempotent replay with identical payload; returning existing receipt.',
        existingEventId: existing.eventId,
      };
    }
    return {
      status: 409,
      reason:
        'Idempotency conflict: (chain_id, actor, request_id) was already used with a different payload.',
      existingEventId: existing.eventId,
    };
  }
}

const ALLOWED_MANIFEST_KEYS = new Set([
  'version',
  'template',
  'operation',
  'input',
  'reuse',
  'grid',
  'limits',
]);
const ALLOWED_GRID_KEYS = new Set(['first', 'last', 'scale']);
const ALLOWED_LIMITS_KEYS = new Set(['timeout_seconds', 'max_output_bytes']);
const ALLOWED_OPERATIONS = new Set(['restricted_search', 'extend_grid', 'full_replay']);
const ALLOWED_INPUTS = new Set(['verified-fits', 'verified-series']);
const ALLOWED_REUSE_REFS = new Set(['verified-restricted-run']);

export const KEPLER_GRID_MIN = 5000;
export const KEPLER_GRID_MAX = 50000;
export const KEPLER_GRID_SCALE = 10000;

export function validateWorkerManifest(raw: unknown): {
  valid: boolean;
  manifest?: WorkerManifest;
  errors: string[];
} {
  const errors: string[] = [];
  if (!isPlainObject(raw)) {
    return { valid: false, errors: ['Worker manifest must be an object.'] };
  }

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_MANIFEST_KEYS.has(key)) {
      errors.push(`Unknown or disallowed manifest field "${key}".`);
    }
  }

  if (raw.version !== 1) {
    errors.push('manifest.version must be integer 1.');
  }
  if (raw.template !== 'kepler-bls-v1') {
    errors.push('manifest.template must be "kepler-bls-v1".');
  }
  if (typeof raw.operation !== 'string' || !ALLOWED_OPERATIONS.has(raw.operation)) {
    errors.push(
      'manifest.operation must be one of "restricted_search", "extend_grid", or "full_replay".'
    );
  }
  if (typeof raw.input !== 'string' || !ALLOWED_INPUTS.has(raw.input)) {
    errors.push(
      'manifest.input must be a closed identifier ("verified-fits" or "verified-series"), never an external URL or code.'
    );
  }
  if (raw.reuse !== undefined) {
    if (typeof raw.reuse !== 'string' || !ALLOWED_REUSE_REFS.has(raw.reuse)) {
      errors.push('manifest.reuse must be "verified-restricted-run" when provided.');
    }
  }
  if (raw.operation === 'full_replay' && raw.reuse !== undefined) {
    errors.push('full_replay must not reference a prior reuse artifact.');
  }
  if (raw.operation === 'full_replay' && raw.input !== 'verified-fits') {
    errors.push('full_replay must run from "verified-fits" only.');
  }
  if (raw.operation === 'extend_grid' && raw.reuse !== 'verified-restricted-run') {
    errors.push('extend_grid requires reuse: "verified-restricted-run".');
  }

  if (!isPlainObject(raw.grid)) {
    errors.push('manifest.grid must be an object.');
  } else {
    for (const k of Object.keys(raw.grid)) {
      if (!ALLOWED_GRID_KEYS.has(k)) {
        errors.push(`Unknown grid field "${k}".`);
      }
    }
    const { first, last, scale } = raw.grid;
    if (!Number.isInteger(first) || !Number.isInteger(last)) {
      errors.push('grid.first and grid.last must be integers.');
    } else {
      if ((first as number) < KEPLER_GRID_MIN || (last as number) > KEPLER_GRID_MAX) {
        errors.push(
          `grid range [${first}, ${last}] is out of bounds [${KEPLER_GRID_MIN}, ${KEPLER_GRID_MAX}].`
        );
      }
      if ((first as number) > (last as number)) {
        errors.push(`grid.first (${first}) must be <= grid.last (${last}).`);
      }
    }
    if (scale !== KEPLER_GRID_SCALE) {
      errors.push(`grid.scale must be ${KEPLER_GRID_SCALE}.`);
    }
  }

  if (!isPlainObject(raw.limits)) {
    errors.push('manifest.limits must be an object.');
  } else {
    for (const k of Object.keys(raw.limits)) {
      if (!ALLOWED_LIMITS_KEYS.has(k)) {
        errors.push(`Unknown limits field "${k}".`);
      }
    }
    const { timeout_seconds, max_output_bytes } = raw.limits;
    if (
      !Number.isInteger(timeout_seconds) ||
      (timeout_seconds as number) < 1 ||
      (timeout_seconds as number) > 120
    ) {
      errors.push('limits.timeout_seconds must be an integer between 1 and 120.');
    }
    if (
      !Number.isInteger(max_output_bytes) ||
      (max_output_bytes as number) < 1024 ||
      (max_output_bytes as number) > 5_000_000
    ) {
      errors.push('limits.max_output_bytes must be an integer between 1024 and 5000000.');
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true, manifest: raw as unknown as WorkerManifest, errors: [] };
}
