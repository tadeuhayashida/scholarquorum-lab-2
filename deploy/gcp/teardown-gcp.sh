#!/usr/bin/env bash
# Copyright 2027 ScholarQuorum Contributors
# SPDX-License-Identifier: Apache-2.0
#
# Deletes Cloud Run services and optional artifact buckets after judging ends (Jan 18, 2027).
# Set DRY_RUN=1 (default) to preview deletions.

set -euo pipefail

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID}"
REGION="${REGION:-us-central1}"
ARTIFACT_PRIMARY_BUCKET="${ARTIFACT_PRIMARY_BUCKET:-${PROJECT_ID}-sq-artifacts-primary}"
ARTIFACT_MIRROR_BUCKET="${ARTIFACT_MIRROR_BUCKET:-${PROJECT_ID}-sq-artifacts-mirror}"
DELETE_BUCKETS="${DELETE_BUCKETS:-0}"
DRY_RUN="${DRY_RUN:-1}"

run_cmd() {
  if [[ "$DRY_RUN" == "1" ]]; then
    echo "[DRY_RUN] $*"
  else
    "$@"
  fi
}

echo "==> Tearing down ScholarQuorum Cloud Run services in $PROJECT_ID ($REGION)"
run_cmd gcloud run services delete sq-lab --project="$PROJECT_ID" --region="$REGION" --quiet
run_cmd gcloud run services delete sq-worker --project="$PROJECT_ID" --region="$REGION" --quiet

if [[ "$DELETE_BUCKETS" == "1" ]]; then
  echo "==> Deleting artifact buckets (set DELETE_BUCKETS=0 to preserve)"
  run_cmd gcloud storage rm -r "gs://${ARTIFACT_PRIMARY_BUCKET}"
  run_cmd gcloud storage rm -r "gs://${ARTIFACT_MIRROR_BUCKET}"
fi
