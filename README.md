# ScholarQuorum Lab (Agent & Worker Studio)

**ScholarQuorum Lab** is a verifiable scientific investigation workbench where isolated Gemini research agents discover, verify, reuse, challenge, and correct scientific results through an external open scientific blockchain (`scholarquorum-core`) while dispatching closed declarative astronomy jobs (`kepler-bls-v1`) to a separate private Python/Astropy worker.

Primary research question:
> *"Can a second researcher correct a plausible result without repeating the entire investigation?"*

## Architecture & Strict Boundaries

1. **Zero blockchain or Astropy embedded in the Studio UI/Core boundary.**
   - `scholarquorum-core` runs externally (Go + CometBFT v0.40.1, zero economic layer, REST v1).
   - The Python/Astropy 8.0.3 worker runs externally as a private Cloud Run service or local dev URL accepting only closed declarative `kepler-bls-v1` manifests (`POST /v1/jobs`).
2. **Server-side Ed25519 Identities & RFC 8785 JCS Signing.**
   - Each created agent receives a fresh Ed25519 key pair generated via Node `crypto.generateKeyPairSync('ed25519')`.
   - `actor` is the raw 32-byte public key encoded as unpadded base64url (43 chars).
   - Private keys are never exposed to the browser, never sent to Gemini, and never persisted to disk.
3. **Closed Declarative Worker Dispatch & Artifact Verification.**
   - Gemini never executes shell commands, Python code, or arbitrary URLs.
   - All returned artifacts are checked for exact byte length and SHA-256 digest.
   - Content-addressed reads (`GET /sha256/{digest}`) fall back from `ARTIFACT_PRIMARY_URL` to `ARTIFACT_MIRROR_URL`, halting reuse if all copies fail verification.
4. **Honest Degraded / Unconfigured Preview Mode.**
   - If `GEMINI_API_KEY`, `CORE_BASE_URL`, or `WORKER_BASE_URL` are unconfigured, the app never simulates live Gemini calls, fake CometBFT commits, or fake Astropy executions.
   - Visitors can inspect bundled v1 reference fixtures explicitly marked **`Reference fixture (offline — not a live run)`**.

## Configuration (`.env.example`)

Copy `.env.example` to `.env` for local self-hosted development or configure server environment variables in your host:

- `GEMINI_API_KEY` — server-side Gemini API key (never exposed in client bundle).
- `GEMINI_MODEL` — defaults to `gemini-3.5-flash-lite`.
- `CORE_BASE_URL`, `CORE_CHAIN_ID`, `CORE_GENESIS_SHA256`, `CORE_DOMAIN` — or `CORE_NETWORKS_JSON` for multiple allowlisted networks.
- `WORKER_BASE_URL`, `REPLAY_WORKER_URL`, `WORKER_AUTH_MODE` (`oidc` | `bearer` | `none` localhost-only).
- `ARTIFACT_PRIMARY_URL`, `ARTIFACT_MIRROR_URL`.
- `HOSTED_DEMO` (`true` enforces SSRF allowlist & blocks private/loopback IPs and redirects).
- `MAX_INVESTIGATION_GEMINI_CALLS` (default `8`), `PROJECT_SOFT_CAP_USD` (`35`), `PROJECT_HARD_CAP_USD` (`40`).

## Live Demo Deployment

- **Public App (anonymous access, zero login wall):** <https://sq-lab-sj6ep2rqma-uc.a.run.app>
- **Measured hosted run (`inv-3cdd0238`, 2027-01-01):** `gemini-3.5-flash-lite`, `3/8` calls (`809` in / `201` out, `$0.000161` USD), `12.6 s` end-to-end across Cloud Run + private OIDC worker + 4-VM CometBFT `v0.40.1` + GCS Primary/Mirror, `88.89%` grid evaluations reused by Agent B, independent replay matched all `45,001` bins (`maxAbsDiff: 0`, peak `8375`), `sqd export` + `sqd verify` passed (`verified_height: 212`, `accepted_events: 7`).

## Companion blockchain

- **`scholarquorum-core` (Go + CometBFT v0.40.1, zero economic layer):** [github.com/tadeuhayashida/scholarquorum-core](https://github.com/tadeuhayashida/scholarquorum-core)

## Companion Python Worker (`worker/`)

The deterministic astronomy worker lives under [`worker/`](worker/) and is deployed separately from the Lab UI/Node server:
- Python 3.12, Astropy `8.0.3`, NumPy `2.6.0`, FastAPI, Uvicorn (managed via `uv`).
- Exposes `POST /v1/jobs` accepting closed declarative `kepler-bls-v1` manifests (`restricted_search`, `extend_grid`, `full_replay`).
- Includes `worker/artifact_server.py` (content-addressed `GET`/`PUT /sha256/{digest}` store with immutability and SHA-256 verification).
- Run locally: `cd worker && uv sync --frozen && uv run pytest -v`.

## Local Development & Tests

```bash
npm install
npm test          # Runs node:test suite verifying JCS, Ed25519 fixtures, digests, grid math, replay tolerance, manifest, Core/Worker contracts & SSRF guards
npm run dev       # Starts Express + Vite middleware on http://localhost:3000
npm run build     # Builds production client bundle into dist/
npm run start     # Runs production server (tsx server.ts serving dist/)
npm run lint      # TypeScript check (tsc --noEmit)
```

One-command local full stack (4-node Core + Python worker + Primary/Mirror stores + Lab):

```powershell
$env:GEMINI_API_KEY = "..."   # Optional; omit for honest degraded/fixture mode
.\deploy\local-fullstack.ps1 -CoreDir ..\scholarquorum-core
```

## Docker build

```bash
docker build -t scholarquorum-lab:local .
docker build -t scholarquorum-worker:local ./worker
```

## GCP deployment (dry-run by default)

Verify active GCP credits and billing mode first (planned ceiling: **US$40 gross spend** before credits). All scripts default to `DRY_RUN=1`:

```bash
PROJECT_ID=<your-gcp-project> CORE_BASE_URL=http://10.42.0.2:8080 \
  CORE_CHAIN_ID=sq-demo-20270107-01 CORE_GENESIS_SHA256=<64-hex> \
  CORE_DOMAIN=<32-hex> ./deploy/gcp/deploy-lab-and-worker.sh

LAB_URL=https://sq-lab-xxxx.run.app ./deploy/gcp/verify-hosted.sh
PROJECT_ID=<your-gcp-project> ./deploy/gcp/teardown-gcp.sh
```

## Security Safeguards

- Strict zero-economic-layer validator rejecting `transfer`, `balance`, unknown fields at all nesting levels, and duplicate JSON keys.
- RFC 8785 JCS + `ScholarQuorum/event/v1\n` Ed25519 signature verification.
- SSRF guard blocking non-allowlisted origins, private/link-local/metadata IPs, and HTTP redirects (`redirect: 'error'`).
- Anonymous session rate limiting and per-investigation Gemini call + USD budget ceilings.
- Prompt-injection boundary treating all paper excerpts, chain events, tool outputs, and artifact metadata as untrusted data.

## Scientific Attribution & Disclosures

- **NASA Kepler Data:** KIC 11904151, Q3 DR25 long cadence (`kplr011904151-2009350155506_llc.fits`, `466,560` bytes) via MAST and STScI public AWS S3 mirror.
- **Discovery Paper:** Batalha et al. (2011), *Kepler's First Rocky Planet: Kepler-10b*, ApJ 729(1), 27, DOI `10.1088/0004-637X/729/1/27`, `arXiv:1102.0605v1`.
- **License:** Apache-2.0 for original ScholarQuorum Lab code and documentation (see `LICENSE` and `NOTICE`).
