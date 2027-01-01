/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import type { EventEnvelope, InvestigationRecord, Receipt } from './types';

interface OutboxRecord {
  request_id: string;
  actor: string;
  chain_id: string;
  envelope: EventEnvelope;
  receipt?: Receipt;
  created_at: string;
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR || '.scholarquorum-data');

/**
 * Lightweight durable outbox & investigation record store.
 * Note: On Cloud Run, local filesystem storage is ephemeral per instance revision.
 * Private keys are NEVER persisted to disk or serialized to API responses.
 */
export class InvestigationStore {
  private readonly baseDir: string;
  private readonly investigations = new Map<string, InvestigationRecord>();
  private readonly outbox: OutboxRecord[] = [];
  private loaded = false;

  constructor(baseDir = DEFAULT_DATA_DIR) {
    this.baseDir = path.resolve(baseDir);
  }

  private safeFile(filename: string): string {
    const resolved = path.resolve(this.baseDir, filename);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new Error('Blocked path traversal outside DATA_DIR.');
    }
    return resolved;
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const invFile = this.safeFile('investigations.json');
      if (fs.existsSync(invFile)) {
        const list = JSON.parse(fs.readFileSync(invFile, 'utf8')) as InvestigationRecord[];
        for (const item of list) {
          this.investigations.set(item.id, item);
        }
      }
      const outboxFile = this.safeFile('outbox.json');
      if (fs.existsSync(outboxFile)) {
        const list = JSON.parse(fs.readFileSync(outboxFile, 'utf8')) as OutboxRecord[];
        this.outbox.push(...list);
      }
    } catch {
      // Ephemeral filesystem or corrupt cache; start clean in memory.
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(this.baseDir, { recursive: true });
      fs.writeFileSync(
        this.safeFile('investigations.json'),
        JSON.stringify(Array.from(this.investigations.values()), null, 2),
        'utf8'
      );
      fs.writeFileSync(
        this.safeFile('outbox.json'),
        JSON.stringify(this.outbox, null, 2),
        'utf8'
      );
    } catch {
      // Best-effort persistence on ephemeral serverless runtimes.
    }
  }

  saveInvestigation(record: InvestigationRecord): void {
    this.ensureLoaded();
    this.investigations.set(record.id, record);
    this.persist();
  }

  getInvestigation(id: string): InvestigationRecord | undefined {
    this.ensureLoaded();
    return this.investigations.get(id);
  }

  listInvestigations(): InvestigationRecord[] {
    this.ensureLoaded();
    return Array.from(this.investigations.values()).sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
  }

  appendOutbox(entry: OutboxRecord): void {
    this.ensureLoaded();
    this.outbox.push(entry);
    this.persist();
  }

  listOutbox(): OutboxRecord[] {
    this.ensureLoaded();
    return [...this.outbox];
  }
}
