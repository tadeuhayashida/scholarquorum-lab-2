# Kepler-10 b Frozen Study & Private Worker Contract

Authoritative reference attachment for Google AI Studio Build Mode.

## 1. Frozen Scientific Benchmark

- **Publication:** Batalha et al. (2011), *Kepler's First Rocky Planet: Kepler-10b*, DOI `10.1088/0004-637X/729/1/27`, `arXiv:1102.0605v1` (2011-02-03, p.3 abstract, first ephemeris: **`0.837495 days`**, PDF `5,251,489` bytes, SHA-256 `b91b999edbc9af24f4b9d6b6042c5adc6aa724dffbe77f9576b92214fdabb495`).
- **Dataset:** KIC 11904151, Q3, DR25, long cadence (`kplr011904151-2009350155506_llc.fits`, `466,560` bytes, SHA-256 `445b4e6b14416019f69948993900c67860227828482ddf8a68b14f6f420154e6`, `BJDREFI = 2454833`, `NAXIS2 = 4370`).
  - Primary (MAST): `https://archive.stsci.edu/missions/kepler/lightcurves/0119/011904151/kplr011904151-2009350155506_llc.fits`
  - Mirror (AWS S3): `https://stpubdata.s3.amazonaws.com/kepler/public/lightcurves/0119/011904151/kplr011904151-2009350155506_llc.fits`
- **Preprocessing:** Keep finite `TIME` and `PDCSAP_FLUX` where `SAP_QUALITY == 0` (`3,633` of `4,370` rows survive). Retain original time base in `float64`. Divide each retained flux by the median of retained samples within `±1` day inclusive and subtract `1`. Preprocess once before splitting.
- **Method:** `Astropy 8.0.3` `BoxLeastSquares.power`, `NumPy 2.6.0`, `method="fast"`, `objective="likelihood"`, `weights=None`, `oversample=10`, trial durations `1.5`, `2.0`, `2.5` hours (expressed in days).
- **Grid:** `period = index / 10000` days (integer index).
  - Agent A restricted search: `10000..50000` inclusive (`40,001` bins).
  - Agent B incremental gap: `5000..9999` inclusive (`5,000` bins).
  - Complete target grid: `5000..50000` inclusive (`45,001` bins).
  - Tie-breaker: highest finite power; lowest integer index breaks exact ties.
- **Tolerances & checks:**
  - Replay: `abs(merged[i] - replay[i]) <= 1e-12 + 1e-8 * abs(replay[i])` for all 45,001 indices, identical winning index.
  - Double-period flag: `abs(peak_A - 2 * peak_B) <= 0.0002` days (`|1.6749 - 2 * 0.8375| = 0.0001` d).
  - Recovery tolerance: within 1 grid step (`0.0001` d) of `0.837495` d (`|0.8375 - 0.837495| = 0.000005` d).

## 2. Canonical Compatibility Manifest (`compat_sha256`)

Search boundaries (`lo`, `hi`) are intentionally **excluded** so Agent A and Agent B share the same compatibility fingerprint:

```json
{
  "profile": "k10-bls/1",
  "input": "445b4e6b14416019f69948993900c67860227828482ddf8a68b14f6f420154e6",
  "series": "44cd16d6c805a1c86b16fbd62b3078d7e782c69d9e4127dd7229e65d9c2253a9",
  "prep": "finite-t-f-q0-median-pm1d-inclusive-f64-v1",
  "method": "astropy-8.0.3/bls.power",
  "numpy": "2.6.0",
  "build": "local-win-amd64-cpython-3.12.15",
  "algorithm": "fast",
  "objective": "likelihood",
  "weights": false,
  "oversample": 10,
  "durations_min": [90, 120, 150],
  "grid": "i/10000 d",
  "layout": "f64le-c-v1",
  "tie": "lowest-i"
}
```

`SHA256(JCS(manifest)) = 954a7d12ceeef43cfe0f08014fb03f7912acf759932307e556dce2f9958ebb87`

*Note:* The deployed Linux container worker must update `build` to its immutable image digest/platform tag and verify numerical compatibility against the reference array.

## 3. Declarative Worker Job Contract (`POST /v1/jobs`)

The Studio calls the private Python/Astropy worker over HTTPS using a **closed declarative manifest** (no arbitrary code, shell commands, credentials, or model-chosen URLs). In Cloud Run, authenticate with an audience-bound OIDC ID token (`roles/run.invoker` granted exclusively to the Studio service account).

```json
{
  "version": 1,
  "template": "kepler-bls-v1",
  "operation": "extend_grid",
  "input": "verified-series",
  "reuse": "verified-restricted-run",
  "grid": {
    "first": 5000,
    "last": 9999,
    "scale": 10000
  },
  "limits": {
    "timeout_seconds": 60,
    "max_output_bytes": 2000000
  }
}
```

Supported `operation` values:
- `"restricted_search"`: preprocess from verified FITS, evaluate `10000..50000`, return `series`, `scores`, `plot_data`, `details`.
- `"extend_grid"`: accept verified `series` + prior verified `scores` coverage check, evaluate **only** missing integer indices (`5000..9999`), return incremental `scores`, `merged_scores`, `plot_data`, `details`.
- `"full_replay"`: accept **only** original verified FITS + manifest (no prior `series` or `scores`), recompute `5000..50000` independently, return `scores`, `plot_data`, `details`.

The worker holds **zero** validator keys, **zero** agent signing keys, and **zero** Gemini credentials.

## 4. Binary Artifact Layout (`f64le-c-v1`)

All numerical arrays are contiguous little-endian IEEE 754 `float64`, C-order (row-major), with no embedded header.

- `series`: `(3633, 2)` pairs of `(time, normalized_flux)` — `58,128` bytes.
- `scores`: 1D vector of BLS power values ordered by ascending integer index — `len * 8` bytes.
- `plot_data`: `(3633, 2)` pairs of `(phase, normalized_flux)` in original retained sample order — `58,128` bytes.
  - Phase formula: `phase = remainder((time - epoch) / period + 0.5, 1.0) - 0.5`.
- `details`: canonical JSON storing fitted transit `epoch`, actual fitted `duration` (note: Astropy's `fast` mode discretizes requested `2.0 h` to `0.08125 d = 1.95 h` for peak `8375`), `peak_index`, and `peak_score`.

### Reference Sizes & SHA-256 Digests (`Windows AMD64 / CPython 3.12.15 / Astropy 8.0.3 / NumPy 2.6.0`)

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| Original FITS | 466,560 | `445b4e6b14416019f69948993900c67860227828482ddf8a68b14f6f420154e6` |
| Filtered series | 58,128 | `44cd16d6c805a1c86b16fbd62b3078d7e782c69d9e4127dd7229e65d9c2253a9` |
| Agent A scores (`10000..50000`) | 320,008 | `83e0c94cecd325923f345ac54de24f36bd9b48092455f35174e415c2268f3100` |
| Agent B scores (`5000..9999`) | 40,000 | `cd523773fe409e697477f184736c42fddcf60370d1c3f3acef3fc58652bd6de1` |
| Merged scores (`5000..50000`) | 360,008 | `ffa3bef2dbe6eee23f63cdbdf4011fe0c39c088a4a981993ff65f5c3d8128f08` |
| Full replay scores (`5000..50000`) | 360,008 | `ffa3bef2dbe6eee23f63cdbdf4011fe0c39c088a4a981993ff65f5c3d8128f08` |
| Agent A folded light curve | 58,128 | `3b98e54e4ce9a19ce5426754bd7073d32da92c2b2c2eb7d25d723bba70b8cca9` |
| Agent B folded light curve | 58,128 | `bf6c1bd5c62bc7b4a6ce0f5a1f58ddc4f582c15bc8b18f64828519e6c17dd76b` |

Total scientific artifacts above: **`1,360,960` bytes**. Reusable subset downloaded by Agent B (`series` + `A scores`): **`378,136` bytes**.

## 5. Reference Measurements & Honest Limits

| Metric | Agent A (`10000..50000`) | Agent B (`5000..9999`) | Full Replay (`5000..50000`) |
|---|---:|---:|---:|
| Evaluations | 40,001 | 5,000 | 45,001 |
| Winning index / period | `16749` (`1.6749 d`) | `8375` (`0.8375 d`) | `8375` (`0.8375 d`) |
| Peak power | `1.73086434336e-06` | `3.68476402059e-06` | `3.68476402059e-06` |
| Fitted epoch / duration | `260.550894 d` / `0.0625 d` | `260.547769 d` / `0.08125 d` | `260.547769 d` / `0.08125 d` |
| Local BLS median (7 runs) | `0.9160 s` | `0.0895 s` | `1.0107 s` |

- Maximum difference between merged (`[B, A]`) and full replay: **`0.0`** across all 45,001 bins.
- Grid evaluations avoided by Agent B: **`40,001 / 45,001` (`88.89%`)**. Combined two-agent reduction vs. repeating full search after A: **`45,001 / 85,002` (`47.06%`)**.
- **Unmeasured until hosted integration:** Cloud Run cold starts, artifact transfer, Ed25519/commit proof checks, block confirmation latency, Gemini tokens/calls/retries, and end-to-end wall time. Because local BLS savings are `~0.92 s`, reuse may be slower end-to-end on this small didactic grid — always report measured numbers honestly.

## 6. Scientific Data Attribution

This project uses public NASA Kepler mission data obtained from the Mikulski Archive for Space Telescopes (MAST) and STScI's public AWS S3 mirror, plus the published discovery paper by Batalha et al. (2011). Apache-2.0 covers original ScholarQuorum code and documentation only; third-party data attribution and redistribution terms remain separate.
