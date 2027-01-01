# Copyright 2027 ScholarQuorum Contributors
# SPDX-License-Identifier: Apache-2.0
"""Private HTTP service exposing POST /v1/jobs for ScholarQuorum Lab."""

from __future__ import annotations

import base64
import hmac
import os
import threading
import time
import uuid
from typing import Any

import numpy as np
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse

from worker.kepler_bls import (
    EXTEND_HI,
    EXTEND_LO,
    FITS_SHA256,
    FULL_HI,
    FULL_LO,
    GRID_SCALE,
    PUBLISHED_PERIOD_DAYS,
    RESTRICTED_HI,
    RESTRICTED_LO,
    DOUBLE_PERIOD_TOL,
    RECOVERY_TOL,
    ArtifactIntegrityError,
    ManifestValidationError,
    build_compat_manifest,
    compute_bls_interval,
    deserialize_scores,
    deserialize_series,
    fetch_verified_fits,
    jcs_bytes,
    make_artifact_entry,
    merge_scores_and_peak,
    preprocess_fits,
    runtime_versions,
    serialize_scores,
    serialize_series,
    sha256_hex,
    validate_manifest,
)

app = FastAPI(title="ScholarQuorum Domain Worker", version="0.1.0")
_JOB_LOCK = threading.Lock()


def _verify_auth(authorization: str | None) -> None:
    mode = os.environ.get("WORKER_AUTH_MODE", "none").lower()
    if mode == "none":
        return
    if mode == "bearer":
        expected = os.environ.get("WORKER_BEARER_TOKEN", "")
        if not expected:
            raise HTTPException(status_code=500, detail="WORKER_BEARER_TOKEN not configured")
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="missing bearer token")
        supplied = authorization.removeprefix("Bearer ").strip()
        if not hmac.compare_digest(supplied, expected):
            raise HTTPException(status_code=403, detail="invalid bearer token")
        return
    if mode == "oidc":
        # On Cloud Run with private ingress, Cloud Run IAM validates OIDC ID tokens before requests
        # reach this container; require the Authorization header to be present as defense-in-depth.
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="missing OIDC bearer token")
        return
    raise HTTPException(status_code=500, detail=f"unsupported WORKER_AUTH_MODE: {mode}")


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def _unb64(s: str, label: str) -> bytes:
    try:
        return base64.b64decode(s, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"invalid base64 for {label}: {exc}") from exc


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "template": "kepler-bls-v1",
        "runtime": runtime_versions(),
        "auth_mode": os.environ.get("WORKER_AUTH_MODE", "none").lower(),
        "fits_sha256": FITS_SHA256,
    }


@app.post("/v1/jobs")
def run_job(payload: dict[str, Any], authorization: str | None = Header(default=None)) -> JSONResponse:
    _verify_auth(authorization)

    # Support either direct manifest body OR {"manifest": {...}, "inputs": {...}} envelope.
    if "manifest" in payload:
        manifest_raw = payload["manifest"]
        raw_inputs = dict(payload.get("inputs") or {})
    else:
        manifest_raw = payload
        raw_inputs = {}
    for alias, canonical in (
        ("fits_base64", "fits_b64"),
        ("series_base64", "series_b64"),
        ("prior_scores_base64", "prior_scores_b64"),
    ):
        if canonical not in raw_inputs and alias in payload and payload[alias] is not None:
            raw_inputs[canonical] = payload[alias]
    inputs = raw_inputs

    try:
        manifest = validate_manifest(manifest_raw)
    except ManifestValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not _JOB_LOCK.acquire(blocking=False):
        raise HTTPException(status_code=429, detail="worker busy (concurrency limit 1)")

    t_total = time.perf_counter()
    cache_dir = os.environ.get("FITS_CACHE_DIR", "./data")
    try:
        op = manifest["operation"]
        max_out = manifest["limits"]["max_output_bytes"]

        if op == "restricted_search":
            fits_b64 = inputs.get("fits_b64")
            fits_bytes, fits_source = fetch_verified_fits(
                cache_dir=cache_dir,
                local_bytes=_unb64(fits_b64, "fits_b64") if fits_b64 else None,
            )
            t_prep = time.perf_counter()
            t, norm_flux, total_rows = preprocess_fits(fits_bytes)
            prep_seconds = time.perf_counter() - t_prep
            series_bytes = serialize_series(t, norm_flux)
            series_sha = sha256_hex(series_bytes)
            compat_manifest, compat_sha = build_compat_manifest(series_sha)
            out = compute_bls_interval(t, norm_flux, RESTRICTED_LO, RESTRICTED_HI)

            artifacts = {
                "series": {**make_artifact_entry("series", series_bytes), "content_b64": _b64(series_bytes)},
                "scores": {**make_artifact_entry("scores", out["scores_bytes"]), "content_b64": _b64(out["scores_bytes"])},
                "plot_data": {**make_artifact_entry("plot_data", out["plot_bytes"]), "content_b64": _b64(out["plot_bytes"])},
                "details": {**make_artifact_entry("details", out["details_bytes"]), "content_b64": _b64(out["details_bytes"])},
            }
            total_bytes = sum(v["bytes"] for v in artifacts.values())
            if total_bytes > max_out:
                raise HTTPException(status_code=413, detail=f"output {total_bytes} B exceeds limit {max_out} B")

            return JSONResponse({
                "status": "ok",
                "job_id": str(uuid.uuid4()),
                "duration_ms": int(round(out["bls_seconds"] * 1000)),
                "operation": op,
                "runtime": runtime_versions(),
                "source": fits_source,
                "rows_total": total_rows,
                "rows_retained": len(t),
                "compat_manifest": compat_manifest,
                "compat_sha256": compat_sha,
                "grid": {"first": RESTRICTED_LO, "last": RESTRICTED_HI, "scale": GRID_SCALE, "count": out["indices_count"]},
                "result": {
                    "peak_index": out["peak_index"],
                    "peak_period_d": out["peak_period_d"],
                    "peak_score": repr(out["peak_score"]),
                    "epoch_d": out["epoch_d"],
                    "duration_d": out["duration_d"],
                },
                "timings": {
                    "prep_seconds": prep_seconds,
                    "bls_seconds": out["bls_seconds"],
                    "total_seconds": time.perf_counter() - t_total,
                },
                "artifacts": artifacts,
            })

        if op == "extend_grid":
            if "series_b64" not in inputs or "prior_scores_b64" not in inputs:
                raise HTTPException(status_code=400, detail="extend_grid requires inputs.series_b64 and inputs.prior_scores_b64")
            series_bytes = _unb64(inputs["series_b64"], "series_b64")
            if "series_sha256" in inputs and sha256_hex(series_bytes) != inputs["series_sha256"]:
                raise ArtifactIntegrityError("series_sha256 mismatch")
            prior_scores_bytes = _unb64(inputs["prior_scores_b64"], "prior_scores_b64")
            if "prior_scores_sha256" in inputs and sha256_hex(prior_scores_bytes) != inputs["prior_scores_sha256"]:
                raise ArtifactIntegrityError("prior_scores_sha256 mismatch")

            t, norm_flux = deserialize_series(series_bytes)
            prior_scores = deserialize_scores(prior_scores_bytes, expected_len=(RESTRICTED_HI - RESTRICTED_LO + 1))
            series_sha = sha256_hex(series_bytes)
            compat_manifest, compat_sha = build_compat_manifest(series_sha)

            out = compute_bls_interval(t, norm_flux, EXTEND_LO, EXTEND_HI)
            merged, merged_idx, merged_score = merge_scores_and_peak(
                out["scores"], EXTEND_LO, EXTEND_HI, prior_scores, RESTRICTED_LO, RESTRICTED_HI
            )
            merged_bytes = serialize_scores(merged)
            prior_peak_idx = RESTRICTED_LO + int(np.argmax(prior_scores))
            prior_period_d = prior_peak_idx / float(GRID_SCALE)
            merged_period_d = merged_idx / float(GRID_SCALE)

            artifacts = {
                "scores": {**make_artifact_entry("scores", out["scores_bytes"]), "content_b64": _b64(out["scores_bytes"])},
                "merged_scores": {**make_artifact_entry("merged_scores", merged_bytes), "content_b64": _b64(merged_bytes)},
                "plot_data": {**make_artifact_entry("plot_data", out["plot_bytes"]), "content_b64": _b64(out["plot_bytes"])},
                "details": {**make_artifact_entry("details", out["details_bytes"]), "content_b64": _b64(out["details_bytes"])},
            }
            total_bytes = sum(v["bytes"] for v in artifacts.values())
            if total_bytes > max_out:
                raise HTTPException(status_code=413, detail=f"output {total_bytes} B exceeds limit {max_out} B")

            return JSONResponse({
                "status": "ok",
                "job_id": str(uuid.uuid4()),
                "duration_ms": int(round(out["bls_seconds"] * 1000)),
                "operation": op,
                "runtime": runtime_versions(),
                "compat_manifest": compat_manifest,
                "compat_sha256": compat_sha,
                "grid": {
                    "first": EXTEND_LO,
                    "last": EXTEND_HI,
                    "scale": GRID_SCALE,
                    "computed_count": out["indices_count"],
                    "reused_count": len(prior_scores),
                    "combined_count": len(merged),
                },
                "result": {
                    "peak_index": merged_idx,
                    "peak_period_d": merged_period_d,
                    "peak_score": repr(merged_score),
                    "epoch_d": out["epoch_d"],
                    "duration_d": out["duration_d"],
                    "double_period_flag": abs(prior_period_d - 2.0 * merged_period_d) <= DOUBLE_PERIOD_TOL,
                    "recovered_published_period": abs(merged_period_d - PUBLISHED_PERIOD_DAYS) <= RECOVERY_TOL,
                },
                "timings": {
                    "bls_seconds": out["bls_seconds"],
                    "total_seconds": time.perf_counter() - t_total,
                },
                "artifacts": artifacts,
            })

        # op == "full_replay": strictly uses original FITS only (never prior series or scores).
        if "series_b64" in inputs or "prior_scores_b64" in inputs:
            raise HTTPException(status_code=400, detail="full_replay must not receive prior series or scores")
        fits_b64 = inputs.get("fits_b64")
        fits_bytes, fits_source = fetch_verified_fits(
            cache_dir=cache_dir,
            local_bytes=_unb64(fits_b64, "fits_b64") if fits_b64 else None,
        )
        t_prep = time.perf_counter()
        t, norm_flux, total_rows = preprocess_fits(fits_bytes)
        prep_seconds = time.perf_counter() - t_prep
        series_sha = sha256_hex(serialize_series(t, norm_flux))
        compat_manifest, compat_sha = build_compat_manifest(series_sha)
        out = compute_bls_interval(t, norm_flux, FULL_LO, FULL_HI)

        artifacts = {
            "scores": {**make_artifact_entry("scores", out["scores_bytes"]), "content_b64": _b64(out["scores_bytes"])},
            "plot_data": {**make_artifact_entry("plot_data", out["plot_bytes"]), "content_b64": _b64(out["plot_bytes"])},
            "details": {**make_artifact_entry("details", out["details_bytes"]), "content_b64": _b64(out["details_bytes"])},
        }
        total_bytes = sum(v["bytes"] for v in artifacts.values())
        if total_bytes > max_out:
            raise HTTPException(status_code=413, detail=f"output {total_bytes} B exceeds limit {max_out} B")

        return JSONResponse({
            "status": "ok",
            "job_id": str(uuid.uuid4()),
            "duration_ms": int(round(out["bls_seconds"] * 1000)),
            "operation": op,
            "runtime": runtime_versions(),
            "source": fits_source,
            "rows_total": total_rows,
            "rows_retained": len(t),
            "compat_manifest": compat_manifest,
            "compat_sha256": compat_sha,
            "grid": {"first": FULL_LO, "last": FULL_HI, "scale": GRID_SCALE, "count": out["indices_count"]},
            "result": {
                "peak_index": out["peak_index"],
                "peak_period_d": out["peak_period_d"],
                "peak_score": repr(out["peak_score"]),
                "epoch_d": out["epoch_d"],
                "duration_d": out["duration_d"],
            },
            "timings": {
                "prep_seconds": prep_seconds,
                "bls_seconds": out["bls_seconds"],
                "total_seconds": time.perf_counter() - t_total,
            },
            "artifacts": artifacts,
        })
    except ArtifactIntegrityError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        _JOB_LOCK.release()
