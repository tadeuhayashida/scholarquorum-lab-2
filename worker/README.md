# scholarquorum-worker

Standalone private Python domain worker for **ScholarQuorum** implementing the frozen **Kepler-10 b** (`KIC 11904151`, Q3 DR25) Box Least Squares benchmark using **Astropy 8.0.3** and **NumPy 2.6.0**.

Strictly separated from `scholarquorum-core` (the Go/CometBFT blockchain): this worker holds **no** validator keys, **no** agent signing keys, and **no** Gemini API credentials.

## Endpoints

- `GET /health` — runtime versions (`python`, `astropy`, `numpy`, `build`) and frozen FITS digest.
- `POST /v1/jobs` — accepts closed declarative `kepler-bls-v1` manifests only (`restricted_search`, `extend_grid`, `full_replay`), returning verified `f64le-c-v1` artifact bytes (base64) plus sizes, SHA-256 digests, `compat_sha256`, fitted transit parameters, and timings.

`worker/artifact_server.py` provides a lightweight local content-addressed artifact store/mirror (`GET /sha256/{digest}`, `PUT /sha256/{digest}` with SHA-256 verification and immutability).

## Local setup & tests (using `uv`)

```bash
uv sync
uv run pytest -v
```

Run worker locally:

```bash
uv run uvicorn worker.server:app --host 127.0.0.1 --port 8088 --workers 1
```

Run local artifact primary / mirror:

```bash
ARTIFACT_STORE_DIR=./data/primary uv run uvicorn worker.artifact_server:app --host 127.0.0.1 --port 8089
ARTIFACT_STORE_DIR=./data/mirror  uv run uvicorn worker.artifact_server:app --host 127.0.0.1 --port 8090
```

## License & data attribution

- Original code and docs: Apache-2.0 (see `NOTICE`).
- Dependencies: Astropy 8.0.3 and NumPy 2.6.0 (BSD-3-Clause).
- Data: NASA Kepler Mission (KIC 11904151, Q3 DR25) via MAST & STScI AWS S3 mirror; Batalha et al. (2011), `doi:10.1088/0004-637X/729/1/27`.
