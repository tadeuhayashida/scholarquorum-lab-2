/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { EventEnvelope, EventPayload } from './types';

export const SIGNING_PREFIX = Buffer.from('ScholarQuorum/event/v1\n', 'utf8');

/**
 * RFC 8785 JSON Canonicalization Scheme (JCS) serializer.
 * Handles plain JSON objects, arrays, strings, finite numbers, booleans, and null.
 */
export function canonicalizeJCS(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  const type = typeof value;
  if (type === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (type === 'number') {
    if (!Number.isFinite(value as number)) {
      throw new Error('JCS does not allow non-finite numbers (NaN or Infinity).');
    }
    if (Object.is(value, -0)) {
      return '0';
    }
    return JSON.stringify(value);
  }
  if (type === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => canonicalizeJCS(item));
    return `[${items.join(',')}]`;
  }
  if (type === 'object') {
    const obj = value as Record<string, unknown>;
    // RFC 8785 orders object property names by UTF-16 code units.
    // Standard JS string comparison (< / >) compares UTF-16 code units.
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJCS(obj[k])}`);
    return `{${entries.join(',')}}`;
  }
  throw new Error(`Unsupported JCS value type: ${type}`);
}

export function sha256Hex(input: Buffer | Uint8Array | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function base64UrlNoPadEncode(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf).toString('base64url');
}

export function base64UrlNoPadDecode(input: string): Buffer {
  if (!/^[A-Za-z0-9_-]*$/.test(input)) {
    throw new Error('Invalid unpadded base64url encoding.');
  }
  return Buffer.from(input, 'base64url');
}

export function computeSigningMessage(payload: EventPayload): Buffer {
  const canonical = Buffer.from(canonicalizeJCS(payload), 'utf8');
  return Buffer.concat([SIGNING_PREFIX, canonical]);
}

export function computeEventId(payload: EventPayload): string {
  return sha256Hex(computeSigningMessage(payload));
}

export function computeTxHash(envelope: EventEnvelope): string {
  const txBytes = Buffer.from(
    canonicalizeJCS({
      event_id: envelope.event_id,
      payload: envelope.payload,
      signature: envelope.signature,
    }),
    'utf8'
  );
  return sha256Hex(txBytes);
}

/**
 * Generates an Ed25519 identity strictly on the server.
 * Actor is the raw 32-byte public key encoded as unpadded base64url (43 chars).
 */
export interface ServerAgentIdentity {
  actor: string;
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
}

export function generateAgentIdentity(): ServerAgentIdentity {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  // RFC 8410 Ed25519 SPKI DER ends with the 32-byte raw public key.
  const rawPub = spkiDer.subarray(spkiDer.length - 32);
  if (rawPub.length !== 32) {
    throw new Error('Unexpected Ed25519 raw public key length.');
  }
  return {
    actor: base64UrlNoPadEncode(rawPub),
    privateKey,
    publicKey,
  };
}

export function publicKeyFromActor(actor: string): crypto.KeyObject {
  const raw = base64UrlNoPadDecode(actor);
  if (raw.length !== 32) {
    throw new Error(`Expected 32-byte Ed25519 actor key, got ${raw.length} bytes.`);
  }
  // Ed25519 SubjectPublicKeyInfo DER prefix (RFC 8410)
  const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
  return crypto.createPublicKey({
    key: Buffer.concat([spkiPrefix, raw]),
    format: 'der',
    type: 'spki',
  });
}

export function signEventPayload(
  payload: EventPayload,
  identity: ServerAgentIdentity
): EventEnvelope {
  if (payload.actor !== identity.actor) {
    throw new Error('Payload actor does not match signing identity.');
  }
  const message = computeSigningMessage(payload);
  const event_id = sha256Hex(message);
  const sigBytes = crypto.sign(null, message, identity.privateKey);
  return {
    event_id,
    payload,
    signature: base64UrlNoPadEncode(sigBytes),
  };
}

export function verifyEventEnvelopeSignature(envelope: EventEnvelope): {
  valid: boolean;
  reason?: string;
} {
  try {
    const message = computeSigningMessage(envelope.payload);
    const expectedEventId = sha256Hex(message);
    if (envelope.event_id !== expectedEventId) {
      return {
        valid: false,
        reason: `event_id mismatch: expected ${expectedEventId}, got ${envelope.event_id}`,
      };
    }
    const pubKey = publicKeyFromActor(envelope.payload.actor);
    const sigBytes = base64UrlNoPadDecode(envelope.signature);
    if (sigBytes.length !== 64) {
      return {
        valid: false,
        reason: `Invalid Ed25519 signature length: expected 64 bytes, got ${sigBytes.length}`,
      };
    }
    const ok = crypto.verify(null, message, pubKey, sigBytes);
    if (!ok) {
      return { valid: false, reason: 'Ed25519 signature verification failed.' };
    }
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : 'Signature verification error.',
    };
  }
}

/**
 * Strict UTF-8 JSON parser that rejects duplicate keys at every nesting level.
 */
export function parseStrictJsonNoDuplicateKeys(raw: string): unknown {
  let i = 0;
  const len = raw.length;

  function skipWs() {
    while (i < len && (raw[i] === ' ' || raw[i] === '\t' || raw[i] === '\n' || raw[i] === '\r')) {
      i++;
    }
  }

  function parseString(): string {
    if (raw[i] !== '"') {
      throw new Error(`Expected '"' at index ${i}.`);
    }
    const start = i;
    i++;
    while (i < len) {
      const ch = raw[i];
      if (ch === '\\') {
        i += 2;
      } else if (ch === '"') {
        i++;
        return JSON.parse(raw.slice(start, i)) as string;
      } else if (ch.charCodeAt(0) < 0x20) {
        throw new Error(`Unescaped control character in string at index ${i}.`);
      } else {
        i++;
      }
    }
    throw new Error('Unterminated JSON string.');
  }

  function parseNumber(): number {
    const match = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/.exec(raw.slice(i));
    if (!match) {
      throw new Error(`Invalid number at index ${i}.`);
    }
    i += match[0].length;
    const num = Number(match[0]);
    if (!Number.isFinite(num)) {
      throw new Error(`Non-finite number at index ${i}.`);
    }
    return num;
  }

  function parseValue(depth: number): unknown {
    if (depth > 32) {
      throw new Error('JSON nesting depth exceeded.');
    }
    skipWs();
    if (i >= len) {
      throw new Error('Unexpected end of JSON input.');
    }
    const ch = raw[i];
    if (ch === '{') {
      i++;
      skipWs();
      const obj: Record<string, unknown> = Object.create(null);
      const seen = new Set<string>();
      if (raw[i] === '}') {
        i++;
        return { ...obj };
      }
      while (true) {
        skipWs();
        const key = parseString();
        if (seen.has(key)) {
          throw new Error(`Duplicate JSON key detected: "${key}".`);
        }
        seen.add(key);
        skipWs();
        if (raw[i] !== ':') {
          throw new Error(`Expected ':' after key "${key}" at index ${i}.`);
        }
        i++;
        obj[key] = parseValue(depth + 1);
        skipWs();
        if (raw[i] === '}') {
          i++;
          return { ...obj };
        }
        if (raw[i] !== ',') {
          throw new Error(`Expected ',' or '}' at index ${i}.`);
        }
        i++;
      }
    }
    if (ch === '[') {
      i++;
      skipWs();
      const arr: unknown[] = [];
      if (raw[i] === ']') {
        i++;
        return arr;
      }
      while (true) {
        arr.push(parseValue(depth + 1));
        skipWs();
        if (raw[i] === ']') {
          i++;
          return arr;
        }
        if (raw[i] !== ',') {
          throw new Error(`Expected ',' or ']' at index ${i}.`);
        }
        i++;
      }
    }
    if (ch === '"') {
      return parseString();
    }
    if (ch === 't' && raw.startsWith('true', i)) {
      i += 4;
      return true;
    }
    if (ch === 'f' && raw.startsWith('false', i)) {
      i += 5;
      return false;
    }
    if (ch === 'n' && raw.startsWith('null', i)) {
      i += 4;
      return null;
    }
    return parseNumber();
  }

  const parsed = parseValue(0);
  skipWs();
  if (i !== len) {
    throw new Error(`Unexpected trailing characters at index ${i}.`);
  }
  return parsed;
}
