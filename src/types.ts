/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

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
    warning?: boolean;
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

export interface DagNode {
  key: string;
  height: number;
  label: string;
  event_id: string;
  tx_hash: string;
  type: 'source' | 'run' | 'claim' | 'reuse' | 'review' | 'challenge' | 'correction' | 'withdrawal';
  actor_role: string;
  actor: string;
  operator: string;
  request_id: string;
  parents: Array<{ rel: string; id: string; key: string }>;
  summary: string;
  affected_by_correction: boolean;
  is_contract_verified_fixture: boolean;
  body: Record<string, unknown>;
  receipt_status: 'submitted' | 'committed' | 'proof_ready';
  result_anchor_height?: string;
  block_id_hash?: string;
  event_index?: number;
  chain_id?: string;
  genesis_sha256?: string;
}

export interface ReferenceArtifactRow {
  name: string;
  role: string;
  bytes: number;
  sha256: string;
}

export interface FixturesBundle {
  fixture_notice: string;
  reference_digests: {
    genesis_sha256: string;
    compat_sha256: string;
    source_event_id: string;
    source_tx_hash: string;
    run_a_event_id: string;
    run_a_tx_hash: string;
  };
  genesis: Record<string, unknown>;
  compat_manifest: Record<string, unknown>;
  source_event: Record<string, unknown>;
  run_a_event: Record<string, unknown>;
  reuse_body_example: Record<string, unknown>;
  receipt_example: {
    network: { chain_id: string; genesis_sha256: string };
    event_id: string;
    tx_hash: string;
    request_id: string;
    height: string;
    block_id: { hash: string; parts: { total: number; hash: string } };
    event_index: number;
    application: { accepted: boolean; code: number };
    inclusion: { status: 'submitted' | 'committed' | 'proof_ready'; committed: boolean; result_anchor_height?: string };
    proofs: { block: string; commit: string; execution: string; anchor?: string };
  };
  invalid_transfer_event: Record<string, unknown>;
  invalid_balance_event: Record<string, unknown>;
  paper_excerpt: {
    citation: string;
    doi: string;
    arxiv: string;
    date: string;
    locator: string;
    bytes: number;
    sha256: string;
    excerpt: string;
  };
  artifacts_table: ReferenceArtifactRow[];
  benchmarks: {
    agent_a: {
      lo: number;
      hi: number;
      evaluations: number;
      peak_index: number;
      period_days: number;
      peak_score: string;
      fitted_epoch_days: number;
      fitted_duration_days: number;
      fitted_duration_hours: number;
      requested_duration_hours: number;
      local_bls_median_s: number;
    };
    agent_b: {
      lo: number;
      hi: number;
      evaluations: number;
      reused_count: number;
      combined_count: number;
      peak_index: number;
      period_days: number;
      peak_score: string;
      fitted_epoch_days: number;
      fitted_duration_days: number;
      fitted_duration_hours: number;
      requested_duration_hours: number;
      local_bls_median_s: number;
    };
    full_replay: {
      lo: number;
      hi: number;
      evaluations: number;
      peak_index: number;
      period_days: number;
      peak_score: string;
      fitted_epoch_days: number;
      fitted_duration_days: number;
      fitted_duration_hours: number;
      local_bls_median_s: number;
      max_abs_diff: number;
    };
    total_artifact_bytes: number;
    reusable_subset_bytes: number;
  };
  offline_dag: DagNode[];
}

export interface TraceStep {
  id: string;
  timestamp: string;
  agent: 'system' | 'bootstrap' | 'agent_a' | 'agent_b' | 'replay';
  phase: string;
  title: string;
  detail: string;
  status: 'pending' | 'running' | 'ok' | 'warning' | 'error';
}

export interface LiveInvestigation {
  id: string;
  status: 'running' | 'completed' | 'failed';
  error?: string;
  operator: string;
  agents: {
    a?: { actor: string };
    b?: { actor: string };
  };
  trace: TraceStep[];
  usage: {
    model: string;
    calls: number;
    retries: number;
    input_tokens: number;
    output_tokens: number;
    thinking_tokens: number;
    estimated_usd: number;
  };
  timings: {
    bls_compute_ms: number;
    artifact_io_ms: number;
    sha256_verify_ms: number;
    block_confirm_ms: number;
    gemini_inference_ms: number;
    total_end_to_end_ms: number;
  };
  grid_accounting: {
    agent_a_evals: number;
    agent_b_evals: number;
    reused_count: number;
    combined_count: number;
    saved_b_alone_pct: number;
    saved_ab_vs_repeat_pct: number;
  };
  events: Array<{
    event: {
      event_id: string;
      signature: string;
      payload: {
        type: DagNode['type'];
        actor: string;
        operator: string;
        request_id: string;
        chain_id: string;
        parents: Array<{ rel: string; id: string }>;
        body: Record<string, unknown>;
      };
    };
    receipt: {
      network: { chain_id: string; genesis_sha256: string };
      event_id: string;
      tx_hash: string;
      height: string;
      event_index: number;
      block_id: { hash: string; parts: { total: number; hash: string } };
      application: { accepted: boolean; code: number };
      inclusion: {
        status: 'submitted' | 'committed' | 'proof_ready';
        committed: boolean;
        result_anchor_height?: string;
      };
      proofs: { block: string; commit: string; execution: string; anchor?: string };
    };
  }>;
}

export interface ReplayResponse {
  status: 'matched' | 'mismatch';
  job_id: string;
  replay_bls_ms: number;
  compat_sha256: string;
  artifact_source: 'primary' | 'mirror';
  fallback_used: boolean;
  comparison: {
    passed: boolean;
    comparedCount: number;
    maxAbsDiff: number;
    firstMismatchIndex: number | null;
    peakIndexMatch: boolean;
    mergedPeakIndex: number;
    replayPeakIndex: number;
  };
}
