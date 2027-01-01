# Copyright 2027 ScholarQuorum Contributors
# SPDX-License-Identifier: Apache-2.0
"""Content-addressed artifact store/mirror for local testing (ifGenerationMatch=0 semantics)."""

from __future__ import annotations

import hashlib
import os
import re
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response

_RE_SHA256 = re.compile(r"^[0-9a-f]{64}$")
MAX_ARTIFACT_BYTES = 10 * 1024 * 1024


def create_artifact_app(storage_dir: str | Path) -> FastAPI:
    root = Path(storage_dir)
    root.mkdir(parents=True, exist_ok=True)
    app = FastAPI(title="ScholarQuorum Artifact Store", version="0.1.0")

    def _path(digest: str) -> Path:
        if not _RE_SHA256.match(digest):
            raise HTTPException(status_code=400, detail="digest must be 64 lowercase hex chars")
        return root / digest

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/sha256/{digest}")
    def get_artifact(digest: str) -> Response:
        p = _path(digest)
        if not p.is_file():
            raise HTTPException(status_code=404, detail="artifact not found")
        return Response(content=p.read_bytes(), media_type="application/octet-stream")

    @app.put("/sha256/{digest}")
    async def put_artifact(digest: str, request: Request) -> dict[str, object]:
        p = _path(digest)
        raw = await request.body()
        if len(raw) > MAX_ARTIFACT_BYTES:
            raise HTTPException(status_code=413, detail="artifact exceeds 10 MiB limit")
        actual = hashlib.sha256(raw).hexdigest()
        if actual != digest:
            raise HTTPException(status_code=422, detail=f"SHA-256 mismatch: body={actual}, url={digest}")
        if p.exists():
            # Enforce immutability (equivalent to GCS ifGenerationMatch=0).
            if hashlib.sha256(p.read_bytes()).hexdigest() == digest:
                return {"digest": digest, "bytes": len(raw), "created": False}
            raise HTTPException(status_code=409, detail="existing object content differs")
        tmp = p.with_suffix(".tmp")
        tmp.write_bytes(raw)
        os.replace(tmp, p)
        return {"digest": digest, "bytes": len(raw), "created": True}

    return app


app = create_artifact_app(os.environ.get("ARTIFACT_STORE_DIR", "./data/artifacts"))
