# ScholarQuorum Core API & Signing Contract (v1)

Authoritative reference attachment for Google AI Studio Build Mode. Derived from `scholarquorum-core/api/openapi/v1.yaml` and `scholarquorum-core/testdata/fixtures/v1/`.

## 1. Boundaries & Zero-Economic-Layer Rule

`scholarquorum-core` is a domain-agnostic open scientific blockchain written in Go on top of unmodified, pinned **CometBFT v0.40.1** and a custom ABCI state machine.

- **Allowed event types (exactly 8):** `source`, `run`, `claim`, `reuse`, `review`, `challenge`, `correction`, `withdrawal`.
- **Forbidden (must be rejected):** coins, tokens, balances, transfers, financial accounts, wallets, staking, mining, fees, rewards, tradable reputation, general-purpose smart contracts, bridges, and any unknown field at any nesting level.
- **No domain runtime in Core:** no Python, Astropy, FITS parsing, Gemini SDK, or GCP dependency.

## 2. Network Initialization (`genesis.json`)

- Four fixed test validators with equal voting power (`power: "1"`). Three signatures commit a block; one offline validator permits progress; two offline validators halt new commits.
- `initial_height: "1"`. Height `0` represents the empty initialized state before block 1 (`InitChain`). **There is no committed block at height 0.**
- The first accepted scientific event (`source`) may land at height `>= 1` (CometBFT may produce an initial/proof block first).
- `genesis.json` contains **zero** papers, datasets, agents, or domain methods.

Reference `genesis.json` (canonical JCS SHA-256 `d4bba4faaeaf94fb9fc6c83dec00be4e102aa12866d2d4d98f647a0dc29523da`, disposable test validator keys):

```json
{
  "genesis_time": "2027-01-07T00:00:00Z",
  "chain_id": "sq-demo-20270107-01",
  "initial_height": "1",
  "validators": [
    { "pub_key": { "type": "tendermint/PubKeyEd25519", "value": "V09Pl3owFek5Dtiwvodu96xn/azfgokQPTTxr21Fug0=" }, "power": "1", "name": "v1" },
    { "pub_key": { "type": "tendermint/PubKeyEd25519", "value": "Q1Y4dX5oumekXraa5diJlmskZsYckoS8CdZs8ZW9mYw=" }, "power": "1", "name": "v2" },
    { "pub_key": { "type": "tendermint/PubKeyEd25519", "value": "4QRI2Y9HuK0vZy9uiLVp6bPFaFYpChsLzjFkLprZzCo=" }, "power": "1", "name": "v3" },
    { "pub_key": { "type": "tendermint/PubKeyEd25519", "value": "SmMrIr7H3tpAJbHcHlkpdFa2J1VVK5zOmnx14RygGAg=" }, "power": "1", "name": "v4" }
  ],
  "app_hash": "",
  "app_state": {
    "schema": 1,
    "domain": "8d41345610c346e88f81f7d28f65ce5f",
    "events": []
  }
}
```

## 3. Agent Identity, Canonicalization & Signing

Each research agent gets a separate **Ed25519** key pair created server-side by the Studio.

- `actor = base64url_no_pad(raw_ed25519_public_key)` (43 chars).
- No separate `register_agent` event is needed; the first valid signed event establishes the actor in history.
- Keep signing keys strictly server-side (never exposed to browser or Gemini).

Signing and hashing rules (RFC 8785 JCS + RFC 8032 Ed25519 + RFC 4648 base64url without padding):

```text
canonical = UTF8(JCS(payload))
message   = UTF8("ScholarQuorum/event/v1\n") || canonical
event_id  = lowercase_hex(SHA256(message))
signature = base64url_no_pad(Ed25519.Sign(private_key, message))
tx_bytes  = UTF8(JCS({event_id, payload, signature}))
tx_hash   = lowercase_hex(SHA256(tx_bytes))
```

Mandatory checks:
- UTF-8 only; reject duplicate JSON keys and unknown fields at all levels.
- Exclude `event_id` and `signature` from the signed `payload`.
- Represent precision-sensitive scientific numbers (e.g. `peak_score`) as decimal strings.
- Validate `chain_id` and `domain` against the pinned network profile.

### Idempotency Key

Logical key: `(chain_id, actor, request_id)`.
- First valid request: accept once (HTTP `201` committed or `202` pending).
- Same key + identical payload: return existing receipt (HTTP `200`).
- Same key + different payload: reject (HTTP `409`).
- Malformed / unknown field / forbidden operation (`transfer`, `balance`): HTTP `400`.
- Invalid signature / domain mismatch / missing parent: HTTP `422`.
- Enforced both at gateways and deterministically inside ABCI state.

## 4. REST v1 Endpoints

| Method & Path | Purpose |
|---|---|
| `GET /v1/status` | Network `chain_id`, `genesis_sha256`, `api_version`, `schema_version`, `committed_height`, `catching_up`, `validators_count`, `commit_threshold`. |
| `GET /v1/runs?compat_sha256=...&lo=...&hi=...&height=H&include_reuse=true&limit=25` | Discover compatible `run` and combined `reuse` events overlapping `[lo, hi]` at height `H`. |
| `POST /v1/events` | Submit signed `EventEnvelope` (optional `Idempotency-Key` header matching `payload.request_id`). |
| `GET /v1/events/{id}` | Retrieve `{ event, receipt }` by 64-char hex `event_id`. |
| `GET /v1/graph?height=H` | Rebuild typed evidence graph strictly from committed events up to `height`. |
| `GET /v1/exports/genesis` | Download raw genesis JSON document. |
| `GET /v1/exports/blocks/{height}` | Export committed block at `height`. |
| `GET /v1/exports/commits/{height}` | Export validator commit signatures for `height`. |
| `GET /v1/exports/results/{height}` | Export deterministic ABCI `FinalizeBlock` execution results for `height`. |
| `GET /v1/exports/manifests/{digest}` | Export canonical manifest JSON by SHA-256 digest. |

## 5. Three-State Receipt Model

| `inclusion.status` | Meaning |
|---|---|
| `submitted` | Admitted to mempool (`CheckTx`) or awaiting inclusion — **not** yet scientifically registered. |
| `committed` | Included in block `height` and executed successfully in `FinalizeBlock` (`application.accepted: true`, `code: 0`). |
| `proof_ready` | Subsequent anchor header (`height + 1`) is available so execution result roots can be independently verified offline. |

Verifier checks: pinned genesis -> header chain -> validator commit signatures -> tx inclusion in block data root -> tx index -> `FinalizeBlock` result root in header `H+1` -> actor Ed25519 signature -> typed parent links.

## 6. Read-Only MCP Tools (2026-07-28 Spec)

Equivalent read-only tools exposed via MCP Streamable HTTP (write operations blocked in server implementation, not merely by annotations):
- `get_network_status`
- `find_runs`
- `get_event`
- `get_evidence_graph`
- `get_receipt`
- `get_artifact_manifest`

## 7. Verified Reference Envelopes

### First `source` Event (`event_id`: `da80a388...`, `tx_hash`: `cad96c33...`, 1,084 canonical bytes)

```json
{
  "event_id": "da80a3885e672a364c31e5f22847edf8d2f96a3d3fdd0fd34cc8e062b05c9c00",
  "payload": {
    "v": 1,
    "chain_id": "sq-demo-20270107-01",
    "domain": "8d41345610c346e88f81f7d28f65ce5f",
    "actor": "X5cIs7r4P93HFXSA-5vWNl0Zmk1ax3IhkB9USbEvtmE",
    "operator": "lab-demo",
    "request_id": "bootstrap-0001",
    "type": "source",
    "parents": [],
    "body": {
      "paper": {
        "doi": "10.1088/0004-637X/729/1/27",
        "version": "arXiv:1102.0605v1",
        "date": "2011-02-03",
        "locator": "p.3 abstract, first ephemeris",
        "bytes": 5251489,
        "sha256": "b91b999edbc9af24f4b9d6b6042c5adc6aa724dffbe77f9576b92214fdabb495"
      },
      "dataset": {
        "id": "KIC 11904151",
        "version": "Q3 DR25 long cadence",
        "file": "kplr011904151-2009350155506_llc.fits",
        "bytes": 466560,
        "sha256": "445b4e6b14416019f69948993900c67860227828482ddf8a68b14f6f420154e6",
        "copies": [
          "https://archive.stsci.edu/missions/kepler/lightcurves/0119/011904151/kplr011904151-2009350155506_llc.fits",
          "https://stpubdata.s3.amazonaws.com/kepler/public/lightcurves/0119/011904151/kplr011904151-2009350155506_llc.fits"
        ]
      }
    }
  },
  "signature": "AT_-IvjtvHxJoKWXlRWMronWzXRSM0Oa424WyR0BTgxUEIMWYBTI5M6CAFor00rv1gTN8ZL4h303kW6HUfJVBg"
}
```

### Agent A `run` Event (`event_id`: `d37a0317...`, `tx_hash`: `0a4db370...`, 1,207 canonical bytes)

```json
{
  "event_id": "d37a0317751427ff8d13192c8a64d2037d1074f750d765413024e036070358c9",
  "payload": {
    "v": 1,
    "chain_id": "sq-demo-20270107-01",
    "domain": "8d41345610c346e88f81f7d28f65ce5f",
    "actor": "49es1kp1b5yCewldx1uDkTtNHhLQhttmIn0Y0ttI4so",
    "operator": "lab-demo",
    "request_id": "case-0001-A-run",
    "type": "run",
    "parents": [
      { "rel": "source", "id": "da80a3885e672a364c31e5f22847edf8d2f96a3d3fdd0fd34cc8e062b05c9c00" }
    ],
    "body": {
      "model": "gemini-3.5-flash-lite",
      "method": "astropy-8.0.3/bls.power",
      "lo": 10000,
      "hi": 50000,
      "scale": 10000,
      "unit": "d",
      "peak_index": 16749,
      "peak_score": "1.7308643433625574e-06",
      "artifacts": [
        { "role": "series", "bytes": 58128, "sha256": "44cd16d6c805a1c86b16fbd62b3078d7e782c69d9e4127dd7229e65d9c2253a9" },
        { "role": "scores", "bytes": 320008, "sha256": "83e0c94cecd325923f345ac54de24f36bd9b48092455f35174e415c2268f3100" },
        { "role": "plot_data", "bytes": 58128, "sha256": "3b98e54e4ce9a19ce5426754bd7073d32da92c2b2c2eb7d25d723bba70b8cca9" },
        { "role": "details", "bytes": 73, "sha256": "8cf21074dc8764a47664307f907e2c5f88643e5f23b7dfbe9a9e6e3d4a0bb2e8" }
      ],
      "compat_sha256": "954a7d12ceeef43cfe0f08014fb03f7912acf759932307e556dce2f9958ebb87"
    }
  },
  "signature": "RipIIuWTD5SxnB-KZdaeYx25lLNdp4N5CFOoZPMPsuKtZGSLxbJQ2DOmjmesizpGnjO8lcKWxCJd6ZK0JzojCA"
}
```

### `reuse` Event Body Example (Agent B merging `5000..9999` + A's `10000..50000`)

```json
{
  "target_lo": 5000,
  "target_hi": 50000,
  "scale": 10000,
  "unit": "d",
  "reused_count": 40001,
  "computed_count": 5000,
  "combined_count": 45001,
  "peak_index": 8375,
  "peak_score": "3.684764020593088e-06",
  "artifacts": [
    { "role": "scores", "bytes": 360008, "sha256": "ffa3bef2dbe6eee23f63cdbdf4011fe0c39c088a4a981993ff65f5c3d8128f08" },
    { "role": "plot_data", "bytes": 58128, "sha256": "bf6c1bd5c62bc7b4a6ce0f5a1f58ddc4f582c15bc8b18f64828519e6c17dd76b" }
  ]
}
```

### Illustrative Receipt (Placeholder Block/Parts Hashes)

```json
{
  "network": {
    "chain_id": "sq-demo-20270107-01",
    "genesis_sha256": "d4bba4faaeaf94fb9fc6c83dec00be4e102aa12866d2d4d98f647a0dc29523da"
  },
  "event_id": "da80a3885e672a364c31e5f22847edf8d2f96a3d3fdd0fd34cc8e062b05c9c00",
  "tx_hash": "cad96c339571c4129fd18ce64550def9eb017c0c84047c62cc40bf8f2e736545",
  "request_id": "bootstrap-0001",
  "height": "2",
  "block_id": {
    "hash": "1111111111111111111111111111111111111111111111111111111111111111",
    "parts": {
      "total": 1,
      "hash": "2222222222222222222222222222222222222222222222222222222222222222"
    }
  },
  "event_index": 0,
  "application": { "accepted": true, "code": 0 },
  "inclusion": { "status": "proof_ready", "committed": true, "result_anchor_height": "3" },
  "proofs": {
    "block": "/v1/exports/blocks/2",
    "commit": "/v1/exports/commits/2",
    "execution": "/v1/exports/results/2",
    "anchor": "/v1/exports/blocks/3"
  }
}
```
