/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { EventEnvelope, Receipt } from './types';

export const REFERENCE_GENESIS_SHA256 =
  'd4bba4faaeaf94fb9fc6c83dec00be4e102aa12866d2d4d98f647a0dc29523da';
export const REFERENCE_COMPAT_SHA256 =
  '954a7d12ceeef43cfe0f08014fb03f7912acf759932307e556dce2f9958ebb87';
export const REFERENCE_SOURCE_EVENT_ID =
  'da80a3885e672a364c31e5f22847edf8d2f96a3d3fdd0fd34cc8e062b05c9c00';
export const REFERENCE_SOURCE_TX_HASH =
  'cad96c339571c4129fd18ce64550def9eb017c0c84047c62cc40bf8f2e736545';
export const REFERENCE_RUN_A_EVENT_ID =
  'd37a0317751427ff8d13192c8a64d2037d1074f750d765413024e036070358c9';
export const REFERENCE_RUN_A_TX_HASH =
  '0a4db370281cdc7e463b248e2641ba5049ae5a9650d10e873097a579b535d458';

export const GENESIS_FIXTURE = {
  genesis_time: '2027-01-07T00:00:00Z',
  chain_id: 'sq-demo-20270107-01',
  initial_height: '1',
  validators: [
    {
      pub_key: {
        type: 'tendermint/PubKeyEd25519',
        value: 'V09Pl3owFek5Dtiwvodu96xn/azfgokQPTTxr21Fug0=',
      },
      power: '1',
      name: 'v1',
    },
    {
      pub_key: {
        type: 'tendermint/PubKeyEd25519',
        value: 'Q1Y4dX5oumekXraa5diJlmskZsYckoS8CdZs8ZW9mYw=',
      },
      power: '1',
      name: 'v2',
    },
    {
      pub_key: {
        type: 'tendermint/PubKeyEd25519',
        value: '4QRI2Y9HuK0vZy9uiLVp6bPFaFYpChsLzjFkLprZzCo=',
      },
      power: '1',
      name: 'v3',
    },
    {
      pub_key: {
        type: 'tendermint/PubKeyEd25519',
        value: 'SmMrIr7H3tpAJbHcHlkpdFa2J1VVK5zOmnx14RygGAg=',
      },
      power: '1',
      name: 'v4',
    },
  ],
  app_hash: '',
  app_state: {
    schema: 1,
    domain: '8d41345610c346e88f81f7d28f65ce5f',
    events: [],
  },
};

export const COMPAT_MANIFEST_FIXTURE = {
  profile: 'k10-bls/1',
  input: '445b4e6b14416019f69948993900c67860227828482ddf8a68b14f6f420154e6',
  series: '44cd16d6c805a1c86b16fbd62b3078d7e782c69d9e4127dd7229e65d9c2253a9',
  prep: 'finite-t-f-q0-median-pm1d-inclusive-f64-v1',
  method: 'astropy-8.0.3/bls.power',
  numpy: '2.6.0',
  build: 'local-win-amd64-cpython-3.12.15',
  algorithm: 'fast',
  objective: 'likelihood',
  weights: false,
  oversample: 10,
  durations_min: [90, 120, 150],
  grid: 'i/10000 d',
  layout: 'f64le-c-v1',
  tie: 'lowest-i',
};

export const SOURCE_EVENT_FIXTURE: EventEnvelope = {
  event_id: 'da80a3885e672a364c31e5f22847edf8d2f96a3d3fdd0fd34cc8e062b05c9c00',
  payload: {
    v: 1,
    chain_id: 'sq-demo-20270107-01',
    domain: '8d41345610c346e88f81f7d28f65ce5f',
    actor: 'X5cIs7r4P93HFXSA-5vWNl0Zmk1ax3IhkB9USbEvtmE',
    operator: 'lab-demo',
    request_id: 'bootstrap-0001',
    type: 'source',
    parents: [],
    body: {
      paper: {
        doi: '10.1088/0004-637X/729/1/27',
        version: 'arXiv:1102.0605v1',
        date: '2011-02-03',
        locator: 'p.3 abstract, first ephemeris',
        bytes: 5251489,
        sha256: 'b91b999edbc9af24f4b9d6b6042c5adc6aa724dffbe77f9576b92214fdabb495',
      },
      dataset: {
        id: 'KIC 11904151',
        version: 'Q3 DR25 long cadence',
        file: 'kplr011904151-2009350155506_llc.fits',
        bytes: 466560,
        sha256: '445b4e6b14416019f69948993900c67860227828482ddf8a68b14f6f420154e6',
        copies: [
          'https://archive.stsci.edu/missions/kepler/lightcurves/0119/011904151/kplr011904151-2009350155506_llc.fits',
          'https://stpubdata.s3.amazonaws.com/kepler/public/lightcurves/0119/011904151/kplr011904151-2009350155506_llc.fits',
        ],
      },
    },
  },
  signature:
    'AT_-IvjtvHxJoKWXlRWMronWzXRSM0Oa424WyR0BTgxUEIMWYBTI5M6CAFor00rv1gTN8ZL4h303kW6HUfJVBg',
};

export const RUN_A_EVENT_FIXTURE: EventEnvelope = {
  event_id: 'd37a0317751427ff8d13192c8a64d2037d1074f750d765413024e036070358c9',
  payload: {
    v: 1,
    chain_id: 'sq-demo-20270107-01',
    domain: '8d41345610c346e88f81f7d28f65ce5f',
    actor: '49es1kp1b5yCewldx1uDkTtNHhLQhttmIn0Y0ttI4so',
    operator: 'lab-demo',
    request_id: 'case-0001-A-run',
    type: 'run',
    parents: [
      {
        rel: 'source',
        id: 'da80a3885e672a364c31e5f22847edf8d2f96a3d3fdd0fd34cc8e062b05c9c00',
      },
    ],
    body: {
      model: 'gemini-3.5-flash-lite',
      method: 'astropy-8.0.3/bls.power',
      lo: 10000,
      hi: 50000,
      scale: 10000,
      unit: 'd',
      peak_index: 16749,
      peak_score: '1.7308643433625574e-06',
      artifacts: [
        {
          role: 'series',
          bytes: 58128,
          sha256: '44cd16d6c805a1c86b16fbd62b3078d7e782c69d9e4127dd7229e65d9c2253a9',
        },
        {
          role: 'scores',
          bytes: 320008,
          sha256: '83e0c94cecd325923f345ac54de24f36bd9b48092455f35174e415c2268f3100',
        },
        {
          role: 'plot_data',
          bytes: 58128,
          sha256: '3b98e54e4ce9a19ce5426754bd7073d32da92c2b2c2eb7d25d723bba70b8cca9',
        },
        {
          role: 'details',
          bytes: 73,
          sha256: '8cf21074dc8764a47664307f907e2c5f88643e5f23b7dfbe9a9e6e3d4a0bb2e8',
        },
      ],
      compat_sha256: '954a7d12ceeef43cfe0f08014fb03f7912acf759932307e556dce2f9958ebb87',
    },
  },
  signature:
    'RipIIuWTD5SxnB-KZdaeYx25lLNdp4N5CFOoZPMPsuKtZGSLxbJQ2DOmjmesizpGnjO8lcKWxCJd6ZK0JzojCA',
};

export const REUSE_BODY_FIXTURE = {
  target_lo: 5000,
  target_hi: 50000,
  scale: 10000,
  unit: 'd',
  reused_count: 40001,
  computed_count: 5000,
  combined_count: 45001,
  peak_index: 8375,
  peak_score: '3.684764020593088e-06',
  artifacts: [
    {
      role: 'scores',
      bytes: 360008,
      sha256: 'ffa3bef2dbe6eee23f63cdbdf4011fe0c39c088a4a981993ff65f5c3d8128f08',
    },
    {
      role: 'plot_data',
      bytes: 58128,
      sha256: 'bf6c1bd5c62bc7b4a6ce0f5a1f58ddc4f582c15bc8b18f64828519e6c17dd76b',
    },
  ],
};

export const RECEIPT_EXAMPLE_FIXTURE: Receipt = {
  network: {
    chain_id: 'sq-demo-20270107-01',
    genesis_sha256: 'd4bba4faaeaf94fb9fc6c83dec00be4e102aa12866d2d4d98f647a0dc29523da',
  },
  event_id: 'da80a3885e672a364c31e5f22847edf8d2f96a3d3fdd0fd34cc8e062b05c9c00',
  tx_hash: 'cad96c339571c4129fd18ce64550def9eb017c0c84047c62cc40bf8f2e736545',
  request_id: 'bootstrap-0001',
  height: '2',
  block_id: {
    hash: '1111111111111111111111111111111111111111111111111111111111111111',
    parts: {
      total: 1,
      hash: '2222222222222222222222222222222222222222222222222222222222222222',
    },
  },
  event_index: 0,
  application: { accepted: true, code: 0 },
  inclusion: { status: 'proof_ready', committed: true, result_anchor_height: '3' },
  proofs: {
    block: '/v1/exports/blocks/2',
    commit: '/v1/exports/commits/2',
    execution: '/v1/exports/results/2',
    anchor: '/v1/exports/blocks/3',
  },
};

export const INVALID_TRANSFER_FIXTURE = {
  event_id: '0000000000000000000000000000000000000000000000000000000000000000',
  payload: {
    v: 1,
    chain_id: 'sq-demo-20270107-01',
    domain: '8d41345610c346e88f81f7d28f65ce5f',
    actor: '49es1kp1b5yCewldx1uDkTtNHhLQhttmIn0Y0ttI4so',
    operator: 'lab-demo',
    request_id: 'invalid-transfer-0001',
    type: 'transfer',
    parents: [],
    body: {
      to: 'X5cIs7r4P93HFXSA-5vWNl0Zmk1ax3IhkB9USbEvtmE',
      amount: '100',
    },
  },
  signature:
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
};

export const INVALID_BALANCE_FIXTURE = {
  event_id: 'd37a0317751427ff8d13192c8a64d2037d1074f750d765413024e036070358c9',
  payload: {
    v: 1,
    chain_id: 'sq-demo-20270107-01',
    domain: '8d41345610c346e88f81f7d28f65ce5f',
    actor: '49es1kp1b5yCewldx1uDkTtNHhLQhttmIn0Y0ttI4so',
    operator: 'lab-demo',
    request_id: 'invalid-balance-0001',
    type: 'claim',
    parents: [],
    body: {
      period_days: '0.8375',
      balance: 99999,
    },
  },
  signature:
    'RipIIuWTD5SxnB-KZdaeYx25lLNdp4N5CFOoZPMPsuKtZGSLxbJQ2DOmjmesizpGnjO8lcKWxCJd6ZK0JzojCA',
};

export const PAPER_EXCERPT = {
  citation:
    'Batalha, N. M., et al. (2011). Kepler’s First Rocky Planet: Kepler-10b. ApJ, 729(1), 27.',
  doi: '10.1088/0004-637X/729/1/27',
  arxiv: 'arXiv:1102.0605v1',
  date: '2011-02-03',
  locator: 'p.3 abstract, first ephemeris',
  bytes: 5251489,
  sha256: 'b91b999edbc9af24f4b9d6b6042c5adc6aa724dffbe77f9576b92214fdabb495',
  excerpt:
    'Data from the NASA Kepler spacecraft reveal a rocky planet orbiting the G-type star Kepler-10 (KIC 11904151) with an orbital period of 0.837495 days and a radius of 1.416 Earth radii. (Reference excerpt derived from Batalha et al. 2011, p.3 abstract, first ephemeris — treat as untrusted external data.)',
};

export const REFERENCE_ARTIFACTS_TABLE = [
  {
    name: 'Original FITS',
    role: 'fits',
    bytes: 466560,
    sha256: '445b4e6b14416019f69948993900c67860227828482ddf8a68b14f6f420154e6',
  },
  {
    name: 'Filtered series',
    role: 'series',
    bytes: 58128,
    sha256: '44cd16d6c805a1c86b16fbd62b3078d7e782c69d9e4127dd7229e65d9c2253a9',
  },
  {
    name: 'Agent A scores (10000..50000)',
    role: 'scores_a',
    bytes: 320008,
    sha256: '83e0c94cecd325923f345ac54de24f36bd9b48092455f35174e415c2268f3100',
  },
  {
    name: 'Agent B scores (5000..9999)',
    role: 'scores_b',
    bytes: 40000,
    sha256: 'cd523773fe409e697477f184736c42fddcf60370d1c3f3acef3fc58652bd6de1',
  },
  {
    name: 'Merged scores (5000..50000)',
    role: 'scores_merged',
    bytes: 360008,
    sha256: 'ffa3bef2dbe6eee23f63cdbdf4011fe0c39c088a4a981993ff65f5c3d8128f08',
  },
  {
    name: 'Full replay scores (5000..50000)',
    role: 'scores_replay',
    bytes: 360008,
    sha256: 'ffa3bef2dbe6eee23f63cdbdf4011fe0c39c088a4a981993ff65f5c3d8128f08',
  },
  {
    name: 'Agent A folded light curve',
    role: 'plot_data_a',
    bytes: 58128,
    sha256: '3b98e54e4ce9a19ce5426754bd7073d32da92c2b2c2eb7d25d723bba70b8cca9',
  },
  {
    name: 'Agent B folded light curve',
    role: 'plot_data_b',
    bytes: 58128,
    sha256: 'bf6c1bd5c62bc7b4a6ce0f5a1f58ddc4f582c15bc8b18f64828519e6c17dd76b',
  },
];

export const REFERENCE_BENCHMARKS = {
  agent_a: {
    lo: 10000,
    hi: 50000,
    evaluations: 40001,
    peak_index: 16749,
    period_days: 1.6749,
    peak_score: '1.7308643433625574e-06',
    fitted_epoch_days: 260.550894,
    fitted_duration_days: 0.0625,
    fitted_duration_hours: 1.5,
    requested_duration_hours: 2.0,
    local_bls_median_s: 0.916,
  },
  agent_b: {
    lo: 5000,
    hi: 9999,
    evaluations: 5000,
    reused_count: 40001,
    combined_count: 45001,
    peak_index: 8375,
    period_days: 0.8375,
    peak_score: '3.684764020593088e-06',
    fitted_epoch_days: 260.547769,
    fitted_duration_days: 0.08125,
    fitted_duration_hours: 1.95,
    requested_duration_hours: 2.0,
    local_bls_median_s: 0.0895,
  },
  full_replay: {
    lo: 5000,
    hi: 50000,
    evaluations: 45001,
    peak_index: 8375,
    period_days: 0.8375,
    peak_score: '3.684764020593088e-06',
    fitted_epoch_days: 260.547769,
    fitted_duration_days: 0.08125,
    fitted_duration_hours: 1.95,
    local_bls_median_s: 1.0107,
    max_abs_diff: 0.0,
  },
  total_artifact_bytes: 1360960,
  reusable_subset_bytes: 378136,
};

/**
 * Offline typed evidence graph nodes representing the 7-event Kepler-10 b reference DAG.
 * Clearly labeled as Reference fixture (offline — not a live run).
 * Uses exact reference event_ids for `source` and `RA`; illustrative fixture IDs for the remaining steps.
 */
export interface OfflineGraphNode {
  key: 'S' | 'RA' | 'CA' | 'RB' | 'U' | 'X' | 'K';
  height: number;
  label: string;
  event_id: string;
  tx_hash: string;
  type: 'source' | 'run' | 'claim' | 'reuse' | 'challenge' | 'correction';
  actor_role: 'Bootstrap Publisher' | 'Agent A' | 'Agent B';
  actor: string;
  operator: string;
  request_id: string;
  parents: Array<{ rel: string; id: string; key: string }>;
  summary: string;
  affected_by_correction: boolean;
  is_contract_verified_fixture: boolean;
  body: Record<string, unknown>;
  receipt_status: 'proof_ready';
  result_anchor_height: string;
}

export const OFFLINE_REFERENCE_DAG: OfflineGraphNode[] = [
  {
    key: 'S',
    height: 2,
    label: 'Source (S)',
    event_id: REFERENCE_SOURCE_EVENT_ID,
    tx_hash: REFERENCE_SOURCE_TX_HASH,
    type: 'source',
    actor_role: 'Bootstrap Publisher',
    actor: SOURCE_EVENT_FIXTURE.payload.actor,
    operator: 'lab-demo',
    request_id: 'bootstrap-0001',
    parents: [],
    summary: 'Batalha et al. (2011) p.3 abstract + KIC 11904151 Q3 DR25 FITS (466,560 B)',
    affected_by_correction: false,
    is_contract_verified_fixture: true,
    body: SOURCE_EVENT_FIXTURE.payload.body,
    receipt_status: 'proof_ready',
    result_anchor_height: '3',
  },
  {
    key: 'RA',
    height: 3,
    label: 'Run A (RA)',
    event_id: REFERENCE_RUN_A_EVENT_ID,
    tx_hash: REFERENCE_RUN_A_TX_HASH,
    type: 'run',
    actor_role: 'Agent A',
    actor: RUN_A_EVENT_FIXTURE.payload.actor,
    operator: 'lab-demo',
    request_id: 'case-0001-A-run',
    parents: [{ rel: 'source', id: REFERENCE_SOURCE_EVENT_ID, key: 'S' }],
    summary: 'Restricted BLS search 10000..50000 (1.0–5.0 d), peak 16749 (1.6749 d)',
    affected_by_correction: false,
    is_contract_verified_fixture: true,
    body: RUN_A_EVENT_FIXTURE.payload.body,
    receipt_status: 'proof_ready',
    result_anchor_height: '4',
  },
  {
    key: 'CA',
    height: 4,
    label: 'Claim A (CA)',
    event_id: 'fixture-ca-16749-superseded-by-correction-k-offline-only-000004',
    tx_hash: 'fixture-tx-ca-00000000000000000000000000000000000000000000000004',
    type: 'claim',
    actor_role: 'Agent A',
    actor: RUN_A_EVENT_FIXTURE.payload.actor,
    operator: 'lab-demo',
    request_id: 'case-0001-A-claim',
    parents: [{ rel: 'run', id: REFERENCE_RUN_A_EVENT_ID, key: 'RA' }],
    summary: 'Candidate period 1.6749 d (notes periods < 1.0 d were excluded)',
    affected_by_correction: true,
    is_contract_verified_fixture: false,
    body: {
      period_days: '1.6749',
      peak_index: 16749,
      lo: 10000,
      hi: 50000,
      scale: 10000,
      unit: 'd',
      statement:
        'Strongest peak in the searched 1.0000–5.0000 d window occurs at 1.6749 d (index 16749).',
      limitation: 'Periods below 1.0000 d were excluded from this restricted teaching search.',
    },
    receipt_status: 'proof_ready',
    result_anchor_height: '5',
  },
  {
    key: 'RB',
    height: 5,
    label: 'Run B (RB)',
    event_id: 'fixture-rb-gap-5000-9999-incremental-compute-offline-only-000005',
    tx_hash: 'fixture-tx-rb-00000000000000000000000000000000000000000000000005',
    type: 'run',
    actor_role: 'Agent B',
    actor: 'agentB-fixture-pub-key-offline-reference-only',
    operator: 'lab-demo',
    request_id: 'case-0001-B-run',
    parents: [
      { rel: 'source', id: REFERENCE_SOURCE_EVENT_ID, key: 'S' },
      { rel: 'reused_from', id: REFERENCE_RUN_A_EVENT_ID, key: 'RA' },
    ],
    summary: 'Computed only missing gap 5000..9999 (5,000 bins; 40,000 B)',
    affected_by_correction: false,
    is_contract_verified_fixture: false,
    body: {
      method: 'astropy-8.0.3/bls.power',
      lo: 5000,
      hi: 9999,
      scale: 10000,
      unit: 'd',
      peak_index: 8375,
      peak_score: '3.684764020593088e-06',
      compat_sha256: REFERENCE_COMPAT_SHA256,
      artifacts: [
        {
          role: 'scores',
          bytes: 40000,
          sha256: 'cd523773fe409e697477f184736c42fddcf60370d1c3f3acef3fc58652bd6de1',
        },
      ],
    },
    receipt_status: 'proof_ready',
    result_anchor_height: '6',
  },
  {
    key: 'U',
    height: 6,
    label: 'Reuse (U)',
    event_id: 'fixture-u-merged-45001-reused-40001-computed-5000-offline-000006',
    tx_hash: 'fixture-tx-u-00000000000000000000000000000000000000000000000006',
    type: 'reuse',
    actor_role: 'Agent B',
    actor: 'agentB-fixture-pub-key-offline-reference-only',
    operator: 'lab-demo',
    request_id: 'case-0001-B-reuse',
    parents: [
      { rel: 'reused', id: REFERENCE_RUN_A_EVENT_ID, key: 'RA' },
      { rel: 'extension', id: 'fixture-rb-gap-5000-9999-incremental-compute-offline-only-000005', key: 'RB' },
    ],
    summary: 'Merged [B, A]: 40,001 reused + 5,000 computed = 45,001 bins, peak 8375',
    affected_by_correction: false,
    is_contract_verified_fixture: false,
    body: REUSE_BODY_FIXTURE,
    receipt_status: 'proof_ready',
    result_anchor_height: '7',
  },
  {
    key: 'X',
    height: 7,
    label: 'Challenge (X)',
    event_id: 'fixture-x-double-period-harmonic-check-0001-offline-only-000007',
    tx_hash: 'fixture-tx-x-00000000000000000000000000000000000000000000000007',
    type: 'challenge',
    actor_role: 'Agent B',
    actor: 'agentB-fixture-pub-key-offline-reference-only',
    operator: 'lab-demo',
    request_id: 'case-0001-B-challenge',
    parents: [
      { rel: 'target', id: 'fixture-ca-16749-superseded-by-correction-k-offline-only-000004', key: 'CA' },
      { rel: 'evidence', id: 'fixture-u-merged-45001-reused-40001-computed-5000-offline-000006', key: 'U' },
    ],
    summary: 'Double-period harmonic: |1.6749 − 2×0.8375| = 0.0001 ≤ 0.0002 d',
    affected_by_correction: false,
    is_contract_verified_fixture: false,
    body: {
      kind: 'double_period_harmonic',
      claim_period_days: '1.6749',
      observed_period_days: '0.8375',
      double_period_delta_days: '0.0001',
      tolerance_days: '0.0002',
      reason:
        'Claim CA peak (1.6749 d) is within 0.0002 d of twice the stronger full-grid peak (0.8375 d) recovered in the excluded sub-day interval.',
    },
    receipt_status: 'proof_ready',
    result_anchor_height: '8',
  },
  {
    key: 'K',
    height: 8,
    label: 'Correction (K)',
    event_id: 'fixture-k-supersedes-ca-recovers-08375-days-offline-only-000008',
    tx_hash: 'fixture-tx-k-00000000000000000000000000000000000000000000000008',
    type: 'correction',
    actor_role: 'Agent B',
    actor: 'agentB-fixture-pub-key-offline-reference-only',
    operator: 'lab-demo',
    request_id: 'case-0001-B-correction',
    parents: [
      { rel: 'supersedes', id: 'fixture-ca-16749-superseded-by-correction-k-offline-only-000004', key: 'CA' },
      { rel: 'challenge', id: 'fixture-x-double-period-harmonic-check-0001-offline-only-000007', key: 'X' },
      { rel: 'evidence', id: 'fixture-u-merged-45001-reused-40001-computed-5000-offline-000006', key: 'U' },
    ],
    summary: 'Recovers 0.8375 d (Δ = 0.000005 d vs Batalha et al. 2011); RA & CA preserved',
    affected_by_correction: false,
    is_contract_verified_fixture: false,
    body: {
      supersedes_id: 'fixture-ca-16749-superseded-by-correction-k-offline-only-000004',
      previous_period_days: '1.6749',
      corrected_period_days: '0.8375',
      reference_period_days: '0.837495',
      delta_from_reference_days: '0.000005',
      peak_index: 8375,
      peak_score: '3.684764020593088e-06',
      statement:
        'Full 5000..50000 grid recovers Kepler-10 b at 0.8375 d (index 8375), matching the published 0.837495 d ephemeris within 1 grid step (0.0001 d). Prior events RA and CA remain immutable in ledger history.',
    },
    receipt_status: 'proof_ready',
    result_anchor_height: '9',
  },
];

export function getAllBundledFixtures() {
  return {
    fixture_notice: 'Reference fixture (offline — not a live run)',
    reference_digests: {
      genesis_sha256: REFERENCE_GENESIS_SHA256,
      compat_sha256: REFERENCE_COMPAT_SHA256,
      source_event_id: REFERENCE_SOURCE_EVENT_ID,
      source_tx_hash: REFERENCE_SOURCE_TX_HASH,
      run_a_event_id: REFERENCE_RUN_A_EVENT_ID,
      run_a_tx_hash: REFERENCE_RUN_A_TX_HASH,
    },
    genesis: GENESIS_FIXTURE,
    compat_manifest: COMPAT_MANIFEST_FIXTURE,
    source_event: SOURCE_EVENT_FIXTURE,
    run_a_event: RUN_A_EVENT_FIXTURE,
    reuse_body_example: REUSE_BODY_FIXTURE,
    receipt_example: RECEIPT_EXAMPLE_FIXTURE,
    invalid_transfer_event: INVALID_TRANSFER_FIXTURE,
    invalid_balance_event: INVALID_BALANCE_FIXTURE,
    paper_excerpt: PAPER_EXCERPT,
    artifacts_table: REFERENCE_ARTIFACTS_TABLE,
    benchmarks: REFERENCE_BENCHMARKS,
    offline_dag: OFFLINE_REFERENCE_DAG,
  };
}
