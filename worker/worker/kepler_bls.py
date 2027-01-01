# Copyright 2027 ScholarQuorum Contributors
# SPDX-License-Identifier: Apache-2.0
"""Deterministic Kepler-10 b BoxLeastSquares worker (frozen benchmark k10-bls/1)."""

from __future__ import annotations

import hashlib
import io
import json
import math
import os
import platform
import time
import urllib.request
from pathlib import Path
from typing import Any

import astropy
import numpy as np
from astropy.io import fits
from astropy.timeseries import BoxLeastSquares

# Frozen Kepler-10 b benchmark constants
FITS_FILENAME = "kplr011904151-2009350155506_llc.fits"
FITS_BYTES = 466_560
FITS_SHA256 = "445b4e6b14416019f69948993900c67860227828482ddf8a68b14f6f420154e6"
FITS_URLS = (
    "https://archive.stsci.edu/missions/kepler/lightcurves/0119/011904151/kplr011904151-2009350155506_llc.fits",
    "https://stpubdata.s3.amazonaws.com/kepler/public/lightcurves/0119/011904151/kplr011904151-2009350155506_llc.fits",
)

EXPECTED_ASTROPY = "8.0.3"
EXPECTED_NUMPY = "2.6.0"

PUBLISHED_PERIOD_DAYS = 0.837495
GRID_SCALE = 10_000
RESTRICTED_LO = 10_000
RESTRICTED_HI = 50_000
EXTEND_LO = 5_000
EXTEND_HI = 9_999
FULL_LO = 5_000
FULL_HI = 50_000
TRIAL_DURATIONS_DAYS = np.array([1.5, 2.0, 2.5], dtype=np.float64) / 24.0
OVERSAMPLE = 10
DOUBLE_PERIOD_TOL = 0.0002
RECOVERY_TOL = 1.0 / GRID_SCALE
REPLAY_ATOL = 1e-12
REPLAY_RTOL = 1e-8

ALLOWED_MANIFEST_KEYS = {"version", "template", "operation", "input", "reuse", "grid", "limits"}
ALLOWED_GRID_KEYS = {"first", "last", "scale"}
ALLOWED_LIMITS_KEYS = {"timeout_seconds", "max_output_bytes"}
ALLOWED_OPERATIONS = {"restricted_search", "extend_grid", "full_replay"}
MAX_TIMEOUT_SECONDS = 120
MAX_OUTPUT_BYTES = 4_000_000


class ManifestValidationError(ValueError):
    """Raised when a declarative worker job manifest fails strict validation."""


class ArtifactIntegrityError(ValueError):
    """Raised when input or derived artifact bytes fail length, digest, or finite checks."""


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def jcs_bytes(obj: Any) -> bytes:
    """RFC 8785 JCS serialization for protocol manifests (strings, ints, bools, arrays, objects)."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def build_tag() -> str:
    env_tag = os.environ.get("WORKER_BUILD_TAG", "").strip()
    if env_tag:
        return env_tag
    sys_name = platform.system().lower()
    if sys_name == "windows":
        sys_name = "win"
    arch = platform.machine().lower()
    if arch in ("x86_64", "amd64"):
        arch = "amd64"
    return f"local-{sys_name}-{arch}-{platform.python_implementation().lower()}-{platform.python_version()}"


def validate_manifest(manifest: Any) -> dict[str, Any]:
    if not isinstance(manifest, dict):
        raise ManifestValidationError("manifest must be a JSON object")
    extra = set(manifest.keys()) - ALLOWED_MANIFEST_KEYS
    if extra:
        raise ManifestValidationError(f"unknown manifest fields: {sorted(extra)}")
    if manifest.get("version") != 1:
        raise ManifestValidationError("manifest.version must be integer 1")
    if manifest.get("template") != "kepler-bls-v1":
        raise ManifestValidationError("manifest.template must be 'kepler-bls-v1'")
    op = manifest.get("operation")
    if op not in ALLOWED_OPERATIONS:
        raise ManifestValidationError(f"invalid operation {op!r}; allowed: {sorted(ALLOWED_OPERATIONS)}")

    grid = manifest.get("grid")
    if not isinstance(grid, dict):
        raise ManifestValidationError("manifest.grid must be an object")
    extra_g = set(grid.keys()) - ALLOWED_GRID_KEYS
    if extra_g:
        raise ManifestValidationError(f"unknown manifest.grid fields: {sorted(extra_g)}")
    first = grid.get("first")
    last = grid.get("last")
    scale = grid.get("scale")
    if not all(isinstance(x, int) and not isinstance(x, bool) for x in (first, last, scale)):
        raise ManifestValidationError("grid.first, grid.last, and grid.scale must be integers")
    if scale != GRID_SCALE:
        raise ManifestValidationError(f"grid.scale must be {GRID_SCALE}")
    if first < FULL_LO or last > FULL_HI or first > last:
        raise ManifestValidationError(f"grid bounds [{first}, {last}] outside frozen range [{FULL_LO}, {FULL_HI}]")

    if op == "restricted_search" and (first, last) != (RESTRICTED_LO, RESTRICTED_HI):
        raise ManifestValidationError(f"restricted_search requires grid [{RESTRICTED_LO}, {RESTRICTED_HI}]")
    if op == "extend_grid" and (first, last) != (EXTEND_LO, EXTEND_HI):
        raise ManifestValidationError(f"extend_grid requires grid [{EXTEND_LO}, {EXTEND_HI}]")
    if op == "full_replay" and (first, last) != (FULL_LO, FULL_HI):
        raise ManifestValidationError(f"full_replay requires grid [{FULL_LO}, {FULL_HI}]")

    limits = manifest.get("limits")
    if not isinstance(limits, dict):
        raise ManifestValidationError("manifest.limits must be an object")
    extra_l = set(limits.keys()) - ALLOWED_LIMITS_KEYS
    if extra_l:
        raise ManifestValidationError(f"unknown manifest.limits fields: {sorted(extra_l)}")
    timeout_s = limits.get("timeout_seconds")
    max_out = limits.get("max_output_bytes")
    if not isinstance(timeout_s, int) or isinstance(timeout_s, bool) or not (1 <= timeout_s <= MAX_TIMEOUT_SECONDS):
        raise ManifestValidationError(f"limits.timeout_seconds must be integer in [1, {MAX_TIMEOUT_SECONDS}]")
    if not isinstance(max_out, int) or isinstance(max_out, bool) or not (1 <= max_out <= MAX_OUTPUT_BYTES):
        raise ManifestValidationError(f"limits.max_output_bytes must be integer in [1, {MAX_OUTPUT_BYTES}]")

    return manifest


def fetch_verified_fits(cache_dir: str | Path | None = None, local_bytes: bytes | None = None) -> tuple[bytes, str]:
    """Return verified Kepler-10 b FITS bytes and source identifier."""
    if local_bytes is not None:
        if len(local_bytes) != FITS_BYTES or sha256_hex(local_bytes) != FITS_SHA256:
            raise ArtifactIntegrityError("supplied FITS bytes failed length or SHA-256 check")
        return local_bytes, "inline"

    if cache_dir is not None:
        cache_path = Path(cache_dir) / FITS_FILENAME
        if cache_path.is_file():
            raw = cache_path.read_bytes()
            if len(raw) == FITS_BYTES and sha256_hex(raw) == FITS_SHA256:
                return raw, f"cache:{cache_path.name}"

    errors: list[str] = []
    for url in FITS_URLS:
        try:
            with urllib.request.urlopen(url, timeout=30) as resp:
                raw = resp.read(FITS_BYTES + 1)
            if len(raw) != FITS_BYTES:
                raise ArtifactIntegrityError(f"expected {FITS_BYTES} bytes, got {len(raw)}")
            digest = sha256_hex(raw)
            if digest != FITS_SHA256:
                raise ArtifactIntegrityError(f"SHA-256 mismatch: {digest}")
            if cache_dir is not None:
                cdir = Path(cache_dir)
                cdir.mkdir(parents=True, exist_ok=True)
                (cdir / FITS_FILENAME).write_bytes(raw)
            return raw, url
        except Exception as exc:
            errors.append(f"{url}: {exc}")
    raise ArtifactIntegrityError("all FITS sources failed: " + "; ".join(errors))


def preprocess_fits(fits_bytes: bytes) -> tuple[np.ndarray, np.ndarray, int]:
    """Filter finite TIME & PDCSAP_FLUX with SAP_QUALITY==0 and apply ±1d inclusive median normalization."""
    if len(fits_bytes) != FITS_BYTES or sha256_hex(fits_bytes) != FITS_SHA256:
        raise ArtifactIntegrityError("FITS bytes failed integrity check before preprocessing")

    with fits.open(io.BytesIO(fits_bytes), memmap=False) as hdul:
        data = hdul[1].data
        total_rows = len(data)
        t_raw = np.asarray(data["TIME"], dtype=np.float64)
        f_raw = np.asarray(data["PDCSAP_FLUX"], dtype=np.float64)
        q_raw = np.asarray(data["SAP_QUALITY"])

    mask = np.isfinite(t_raw) & np.isfinite(f_raw) & (q_raw == 0)
    t = t_raw[mask].astype(np.float64, copy=True)
    f = f_raw[mask].astype(np.float64, copy=True)

    # Median of retained samples within ±1.0 day inclusive (float64)
    norm_flux = np.empty_like(f)
    for i in range(len(t)):
        win = np.abs(t - t[i]) <= 1.0
        norm_flux[i] = f[i] / np.median(f[win]) - 1.0

    if not np.all(np.isfinite(t)) or not np.all(np.isfinite(norm_flux)):
        raise ArtifactIntegrityError("preprocessed series contains non-finite values")
    return t, norm_flux, total_rows


def serialize_series(t: np.ndarray, norm_flux: np.ndarray) -> bytes:
    arr = np.column_stack([t, norm_flux]).astype("<f8", copy=False)
    return np.ascontiguousarray(arr, dtype="<f8").tobytes(order="C")


def deserialize_series(raw: bytes) -> tuple[np.ndarray, np.ndarray]:
    if len(raw) % 16 != 0 or len(raw) == 0:
        raise ArtifactIntegrityError(f"invalid series byte length: {len(raw)}")
    arr = np.frombuffer(raw, dtype="<f8").reshape(-1, 2)
    if not np.all(np.isfinite(arr)):
        raise ArtifactIntegrityError("series artifact contains non-finite values")
    return np.array(arr[:, 0], dtype=np.float64, copy=True), np.array(arr[:, 1], dtype=np.float64, copy=True)


def serialize_scores(scores: np.ndarray) -> bytes:
    arr = np.asarray(scores, dtype="<f8")
    if not np.all(np.isfinite(arr)):
        raise ArtifactIntegrityError("scores contain non-finite values")
    return np.ascontiguousarray(arr, dtype="<f8").tobytes(order="C")


def deserialize_scores(raw: bytes, expected_len: int | None = None) -> np.ndarray:
    if len(raw) % 8 != 0 or len(raw) == 0:
        raise ArtifactIntegrityError(f"invalid scores byte length: {len(raw)}")
    arr = np.frombuffer(raw, dtype="<f8").astype(np.float64, copy=True)
    if expected_len is not None and len(arr) != expected_len:
        raise ArtifactIntegrityError(f"expected {expected_len} scores, got {len(arr)}")
    if not np.all(np.isfinite(arr)):
        raise ArtifactIntegrityError("scores artifact contains non-finite values")
    return arr


def build_compat_manifest(series_sha256: str, build: str | None = None) -> tuple[dict[str, Any], str]:
    manifest = {
        "profile": "k10-bls/1",
        "input": FITS_SHA256,
        "series": series_sha256,
        "prep": "finite-t-f-q0-median-pm1d-inclusive-f64-v1",
        "method": f"astropy-{astropy.__version__}/bls.power",
        "numpy": np.__version__,
        "build": build if build is not None else build_tag(),
        "algorithm": "fast",
        "objective": "likelihood",
        "weights": False,
        "oversample": OVERSAMPLE,
        "durations_min": [90, 120, 150],
        "grid": "i/10000 d",
        "layout": "f64le-c-v1",
        "tie": "lowest-i",
    }
    return manifest, sha256_hex(jcs_bytes(manifest))


def compute_bls_interval(
    t: np.ndarray,
    norm_flux: np.ndarray,
    first: int,
    last: int,
) -> dict[str, Any]:
    """Run frozen Astropy BoxLeastSquares.power on integer indices [first, last] inclusive."""
    indices = np.arange(first, last + 1, dtype=np.int64)
    periods = indices.astype(np.float64) / float(GRID_SCALE)

    bls = BoxLeastSquares(t, norm_flux)
    t0 = time.perf_counter()
    res = bls.power(
        periods,
        TRIAL_DURATIONS_DAYS,
        method="fast",
        objective="likelihood",
        oversample=OVERSAMPLE,
    )
    bls_seconds = time.perf_counter() - t0

    powers = np.asarray(res.power, dtype=np.float64)
    if len(powers) != len(indices) or not np.all(np.isfinite(powers)):
        raise ArtifactIntegrityError("BLS returned invalid or non-finite power values")

    # Highest finite power wins; np.argmax returns earliest (lowest) index on exact ties.
    best_offset = int(np.argmax(powers))
    peak_index = int(indices[best_offset])
    peak_period = peak_index / float(GRID_SCALE)
    peak_score = float(powers[best_offset])
    epoch = float(res.transit_time[best_offset])
    duration = float(res.duration[best_offset])

    # Phase formula: remainder((time - epoch) / period + 0.5, 1.0) - 0.5
    phase = np.remainder((t - epoch) / peak_period + 0.5, 1.0) - 0.5
    plot_bytes = serialize_series(phase, norm_flux)
    scores_bytes = serialize_scores(powers)
    details = {
        "duration_d": duration,
        "epoch_d": epoch,
        "peak_index": peak_index,
        "peak_score": repr(peak_score),
    }
    details_bytes = jcs_bytes(details)

    return {
        "indices_count": len(indices),
        "bls_seconds": bls_seconds,
        "peak_index": peak_index,
        "peak_period_d": peak_period,
        "peak_score": peak_score,
        "epoch_d": epoch,
        "duration_d": duration,
        "scores": powers,
        "scores_bytes": scores_bytes,
        "plot_bytes": plot_bytes,
        "details": details,
        "details_bytes": details_bytes,
    }


def merge_scores_and_peak(
    b_scores: np.ndarray,
    b_first: int,
    b_last: int,
    a_scores: np.ndarray,
    a_first: int,
    a_last: int,
) -> tuple[np.ndarray, int, float]:
    """Merge strictly adjacent, disjoint integer intervals [b_first, b_last] and [a_first, a_last]."""
    if b_last + 1 != a_first:
        raise ArtifactIntegrityError(
            f"intervals are not adjacent/disjoint: [{b_first},{b_last}] and [{a_first},{a_last}]"
        )
    if len(b_scores) != (b_last - b_first + 1):
        raise ArtifactIntegrityError("b_scores length mismatch")
    if len(a_scores) != (a_last - a_first + 1):
        raise ArtifactIntegrityError("a_scores length mismatch")
    if not (np.all(np.isfinite(b_scores)) and np.all(np.isfinite(a_scores))):
        raise ArtifactIntegrityError("cannot merge non-finite scores")

    merged = np.concatenate([b_scores, a_scores]).astype(np.float64, copy=False)
    best_offset = int(np.argmax(merged))
    return merged, b_first + best_offset, float(merged[best_offset])


def compare_with_replay(merged: np.ndarray, replay: np.ndarray) -> dict[str, Any]:
    if len(merged) != len(replay):
        raise ArtifactIntegrityError(f"replay length mismatch: {len(merged)} vs {len(replay)}")
    if not (np.all(np.isfinite(merged)) and np.all(np.isfinite(replay))):
        raise ArtifactIntegrityError("non-finite values in replay comparison")

    diff = np.abs(merged - replay)
    tol = REPLAY_ATOL + REPLAY_RTOL * np.abs(replay)
    within = bool(np.all(diff <= tol))
    merged_idx = FULL_LO + int(np.argmax(merged))
    replay_idx = FULL_LO + int(np.argmax(replay))
    return {
        "within_tolerance": within,
        "identical_winner": merged_idx == replay_idx,
        "merged_peak_index": merged_idx,
        "replay_peak_index": replay_idx,
        "max_abs_diff": float(np.max(diff)),
        "bins_compared": int(len(merged)),
    }


def make_artifact_entry(role: str, raw: bytes) -> dict[str, Any]:
    return {
        "role": role,
        "bytes": len(raw),
        "sha256": sha256_hex(raw),
    }


def runtime_versions() -> dict[str, Any]:
    return {
        "python": platform.python_version(),
        "astropy": astropy.__version__,
        "numpy": np.__version__,
        "build": build_tag(),
        "versions_match_frozen": (
            astropy.__version__ == EXPECTED_ASTROPY and np.__version__ == EXPECTED_NUMPY
        ),
    }
