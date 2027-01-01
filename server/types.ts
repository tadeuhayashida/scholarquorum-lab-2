/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const ALLOWED_EVENT_TYPES = [
  'source',
  'run',
  'claim',
  'reuse',
  'review',
  'challenge',
  'correction',
  'withdrawal',
] as const;

export type EventType = (typeof ALLOWED_EVENT_TYPES)[number];

export interface EventParent {
  rel: string;
  id: string;
}

export interface ArtifactRef {
  role: 'series' | 'scores' | 'plot_data' | 'details' | 'merged_scores';
  bytes: number;
  sha256: string;
}

export interface EventPayload {
  v: 1;
  chain_id: string;
  domain: string;
  actor: string;
  operator: string;
  request_id: string;
  type: EventType;
  parents: EventParent[];
  body: Record<string, unknown>;
}

export interface EventEnvelope {
  event_id: string;
  payload: EventPayload;
  signature: string;
}

export type InclusionStatus = 'submitted' | 'committed' | 'proof_ready';

export interface Receipt {
  network: {
    chain_id: string;
    genesis_sha256: string;
  };
  event_id: string;
  tx_hash: string;
  request_id: string;
  height: string;
  block_id: {
    hash: string;
    parts: {
      total: number;
      hash: string;
    };
  };
  event_index: number;
  application: {
    accepted: boolean;
    code: number;
    message?: string;
  };
  inclusion: {
    status: InclusionStatus;
    committed: boolean;
    result_anchor_height?: string;
  };
  proofs: {
    block: string;
    commit: string;
    execution: string;
    anchor?: string;
  };
}

export interface NetworkProfile {
  id: string;
  label: string;
  base_url: string;
  chain_id: string;
  domain: string;
  genesis_sha256: string;
  verified: boolean;
  reachable: boolean;
  error?: string;
  status?: {
    chain_id: string;
    genesis_sha256: string;
    api_version: string;
    schema_version: number;
    committed_height: string;
    catching_up: boolean;
    validators_count: number;
    commit_threshold: number;
  };
}

export interface WorkerManifest {
  version: 1;
  template: 'kepler-bls-v1';
  operation: 'restricted_search' | 'extend_grid' | 'full_replay';
  input: string;
  reuse?: string;
  grid: {
    first: number;
    last: number;
    scale: 10000;
  };
  limits: {
    timeout_seconds: number;
    max_output_bytes: number;
  };
}

export interface ServiceReadiness {
  configured: boolean;
  reachable: boolean;
  label: string;
  detail: string;
  auth_mode?: string;
}

export interface HealthReport {
  mode: 'live' | 'degraded' | 'offline_preview';
  hosted_demo: boolean;
  allow_custom_core_url: boolean;
  gemini_model: string;
  max_investigation_gemini_calls: number;
  budget: {
    soft_cap_usd: number;
    hard_cap_usd: number;
    reserved_or_spent_usd: number;
    blocked: boolean;
  };
  services: {
    gemini: ServiceReadiness;
    core: ServiceReadiness;
    worker: ServiceReadiness;
    replay_worker: ServiceReadiness;
    artifact_primary: ServiceReadiness;
    artifact_mirror: ServiceReadiness;
  };
  storage_note: string;
}

export interface GeminiUsageRecord {
  model: string;
  calls: number;
  retries: number;
  input_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  estimated_usd: number;
}

export interface TimingBreakdown {
  bls_compute_ms: number;
  artifact_io_ms: number;
  sha256_verify_ms: number;
  block_confirm_ms: number;
  gemini_inference_ms: number;
  total_end_to_end_ms: number;
}

export interface TraceStep {
  id: string;
  timestamp: string;
  agent: 'system' | 'bootstrap' | 'agent_a' | 'agent_b' | 'replay';
  phase: string;
  title: string;
  detail: string;
  status: 'pending' | 'running' | 'ok' | 'warning' | 'error';
  data?: Record<string, unknown>;
}

export interface InvestigationRecord {
  id: string;
  created_at: string;
  updated_at: string;
  network_id: string;
  status: 'running' | 'completed' | 'failed';
  error?: string;
  operator: string;
  agents: {
    a?: { actor: string; public_key_pem?: never };
    b?: { actor: string; public_key_pem?: never };
  };
  events: Array<{
    event: EventEnvelope;
    receipt: Receipt;
  }>;
  trace: TraceStep[];
  usage: GeminiUsageRecord;
  timings: TimingBreakdown;
  grid_accounting: {
    agent_a_evals: number;
    agent_b_evals: number;
    reused_count: number;
    combined_count: number;
    saved_b_alone_pct: number;
    saved_ab_vs_repeat_pct: number;
  };
  replay?: {
    status: 'idle' | 'running' | 'matched' | 'mismatch' | 'failed';
    compared_count?: number;
    max_abs_diff?: number;
    peak_index_match?: boolean;
    replay_peak_index?: number;
    replay_bls_ms?: number;
    error?: string;
  };
}
