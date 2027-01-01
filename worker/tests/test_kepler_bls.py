# Copyright 2027 ScholarQuorum Contributors
# SPDX-License-Identifier: Apache-2.0

from __future__ import annotations

import base64
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from worker.artifact_server import create_artifact_app
from worker.kepler_bls import (
    FITS_BYTES,
    FITS_SHA256,
    ManifestValidationError,
    compare_with_replay,
    deserialize_scores,
    sha256_hex,
    validate_manifest,
)
from worker.server import app as worker_app


def test_validate_manifest_rejects_bad_inputs() -> None:
    good = {
        "version": 1,
        "template": "kepler-bls-v1",
        "operation": "extend_grid",
        "grid": {"first": 5000, "last": 9999, "scale": 10000},
        "limits": {"timeout_seconds": 60, "max_output_bytes": 2_000_000},
    }
    assert validate_manifest(good)["operation"] == "extend_grid"

    bad_cases = [
        {**good, "cmd": "rm -rf /"},
        {**good, "operation": "exec_python"},
        {**good, "grid": {"first": 4999, "last": 9999, "scale": 10000}},
        {**good, "grid": {"first": 10000, "last": 50000, "scale": 10000}},
        {**good, "limits": {"timeout_seconds": 999, "max_output_bytes": 2_000_000}},
    ]
    for bad in bad_cases:
        with pytest.raises(ManifestValidationError):
            validate_manifest(bad)


def test_full_kepler_pipeline_and_replay_via_http() -> None:
    client = TestClient(worker_app)
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["fits_sha256"] == FITS_SHA256

    # 1. Agent A restricted_search (10000..50000)
    res_a = client.post(
        "/v1/jobs",
        json={
            "version": 1,
            "template": "kepler-bls-v1",
            "operation": "restricted_search",
            "grid": {"first": 10000, "last": 50000, "scale": 10000},
            "limits": {"timeout_seconds": 60, "max_output_bytes": 2_000_000},
        },
    )
    assert res_a.status_code == 200, res_a.text
    ja = res_a.json()
    assert ja["rows_total"] == 4370
    assert ja["rows_retained"] == 3633
    assert ja["result"]["peak_index"] == 16749
    assert ja["artifacts"]["series"]["bytes"] == 58_128
    assert ja["artifacts"]["scores"]["bytes"] == 320_008
    assert ja["artifacts"]["plot_data"]["bytes"] == 58_128

    series_b64 = ja["artifacts"]["series"]["content_b64"]
    a_scores_b64 = ja["artifacts"]["scores"]["content_b64"]
    series_raw = base64.b64decode(series_b64)
    a_scores_raw = base64.b64decode(a_scores_b64)
    assert sha256_hex(series_raw) == ja["artifacts"]["series"]["sha256"]
    assert sha256_hex(a_scores_raw) == ja["artifacts"]["scores"]["sha256"]

    # 2. Agent B extend_grid (5000..9999) reusing A's series + scores
    res_b = client.post(
        "/v1/jobs",
        json={
            "manifest": {
                "version": 1,
                "template": "kepler-bls-v1",
                "operation": "extend_grid",
                "grid": {"first": 5000, "last": 9999, "scale": 10000},
                "limits": {"timeout_seconds": 60, "max_output_bytes": 2_000_000},
            },
            "inputs": {
                "series_b64": series_b64,
                "series_sha256": ja["artifacts"]["series"]["sha256"],
                "prior_scores_b64": a_scores_b64,
                "prior_scores_sha256": ja["artifacts"]["scores"]["sha256"],
            },
        },
    )
    assert res_b.status_code == 200, res_b.text
    jb = res_b.json()
    assert jb["compat_sha256"] == ja["compat_sha256"]
    assert jb["grid"]["reused_count"] == 40_001
    assert jb["grid"]["computed_count"] == 5_000
    assert jb["grid"]["combined_count"] == 45_001
    assert jb["result"]["peak_index"] == 8375
    assert jb["result"]["double_period_flag"] is True
    assert jb["result"]["recovered_published_period"] is True

    merged_raw = base64.b64decode(jb["artifacts"]["merged_scores"]["content_b64"])
    assert len(merged_raw) == 360_008
    merged = deserialize_scores(merged_raw, 45_001)

    # 3. Independent full_replay from original FITS only
    res_r = client.post(
        "/v1/jobs",
        json={
            "version": 1,
            "template": "kepler-bls-v1",
            "operation": "full_replay",
            "grid": {"first": 5000, "last": 50000, "scale": 10000},
            "limits": {"timeout_seconds": 60, "max_output_bytes": 2_000_000},
        },
    )
    assert res_r.status_code == 200, res_r.text
    jr = res_r.json()
    assert jr["result"]["peak_index"] == 8375
    replay = deserialize_scores(base64.b64decode(jr["artifacts"]["scores"]["content_b64"]), 45_001)

    cmp = compare_with_replay(merged, replay)
    assert cmp["within_tolerance"] is True
    assert cmp["identical_winner"] is True
    assert cmp["max_abs_diff"] == 0.0

    # Verify full_replay rejects prior inputs
    bad_r = client.post(
        "/v1/jobs",
        json={
            "manifest": {
                "version": 1,
                "template": "kepler-bls-v1",
                "operation": "full_replay",
                "grid": {"first": 5000, "last": 50000, "scale": 10000},
                "limits": {"timeout_seconds": 60, "max_output_bytes": 2_000_000},
            },
            "inputs": {"series_b64": series_b64},
        },
    )
    assert bad_r.status_code == 400


def test_artifact_server_immutability_and_tamper_detection(tmp_path: Path) -> None:
    art = TestClient(create_artifact_app(tmp_path))
    data = b"kepler-test-payload"
    digest = sha256_hex(data)

    r1 = art.put(f"/sha256/{digest}", content=data)
    assert r1.status_code == 200 and r1.json()["created"] is True

    # Idempotent identical PUT
    r2 = art.put(f"/sha256/{digest}", content=data)
    assert r2.status_code == 200 and r2.json()["created"] is False

    # Tampered PUT fails 422
    r_bad = art.put(f"/sha256/{digest}", content=b"tampered")
    assert r_bad.status_code == 422

    # GET returns exact bytes
    g = art.get(f"/sha256/{digest}")
    assert g.status_code == 200 and g.content == data
    assert art.get("/sha256/" + "0" * 64).status_code == 404
