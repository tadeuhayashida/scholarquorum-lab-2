#!/usr/bin/env bash
# Copyright 2027 ScholarQuorum Contributors
# SPDX-License-Identifier: Apache-2.0
#
# Deploys ScholarQuorum Lab (public, min=0, max=1) and the private Python/Astropy 8.0.3 worker
# (internal/IAM OIDC auth only, min=0, max=1) on Cloud Run with Direct VPC egress to Core.
# Planned cost ceiling: US$40 gross spend before credits (~$4 Cloud Run + ~$4 Gemini + ~$3 misc).
#
# Usage:
#   PROJECT_ID=my-sq-project \
#   CORE_BASE_URL=http://10.42.0.2:8080 \
#   CORE_CHAIN_ID=sq-demo-20270107-01 \
#   CORE_GENESIS_SHA256=<64-hex> \
#   CORE_DOMAIN=<32-hex> \
#   GEMINI_API_KEY_SECRET=gemini-api-key \
#   DRY_RUN=0 ./deploy/gcp/deploy-lab-and-worker.sh

set -euo pipefail

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID}"
REGION="${REGION:-us-central1}"
NETWORK="${NETWORK:-sq-vpc}"
SUBNET="${SUBNET:-sq-subnet}"
CORE_BASE_URL="${CORE_BASE_URL:?Set CORE_BASE_URL}"
CORE_CHAIN_ID="${CORE_CHAIN_ID:?Set CORE_CHAIN_ID}"
CORE_GENESIS_SHA256="${CORE_GENESIS_SHA256:?Set CORE_GENESIS_SHA256}"
CORE_DOMAIN="${CORE_DOMAIN:?Set CORE_DOMAIN}"
GEMINI_API_KEY_SECRET="${GEMINI_API_KEY_SECRET:-gemini-api-key}"
ARTIFACT_PRIMARY_BUCKET="${ARTIFACT_PRIMARY_BUCKET:-${PROJECT_ID}-sq-artifacts-primary}"
ARTIFACT_MIRROR_BUCKET="${ARTIFACT_MIRROR_BUCKET:-${PROJECT_ID}-sq-artifacts-mirror}"
LAB_SA="sq-lab-runner@${PROJECT_ID}.iam.gserviceaccount.com"
DRY_RUN="${DRY_RUN:-1}"

run_cmd() {
  if [[ "$DRY_RUN" == "1" ]]; then
    echo "[DRY_RUN] $*"
  else
    "$@"
  fi
}

echo "==> ScholarQuorum Lab & Worker Cloud Run deployment"
echo "    Project: $PROJECT_ID | Region: $REGION | DRY_RUN=$DRY_RUN"
echo "    Reminder: Confirm active credits/billing mode BEFORE running (US\$40 gross cap)."

# 1. Service account for Lab (grants IAM invoker on private worker only)
run_cmd gcloud iam service-accounts create sq-lab-runner \
  --project="$PROJECT_ID" --display-name="ScholarQuorum Lab Runner"

# 2. Content-addressed artifact buckets (primary + mirror, immutable public-read objects)
run_cmd gcloud storage buckets create "gs://${ARTIFACT_PRIMARY_BUCKET}" \
  --project="$PROJECT_ID" --location="$REGION" --uniform-bucket-level-access
run_cmd gcloud storage buckets create "gs://${ARTIFACT_MIRROR_BUCKET}" \
  --project="$PROJECT_ID" --location="$REGION" --uniform-bucket-level-access

# 3. Private Python/Astropy 8.0.3 worker (no public access; OIDC IAM only)
run_cmd gcloud run deploy sq-worker \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --source=./worker \
  --no-allow-unauthenticated \
  --min-instances=0 \
  --max-instances=1 \
  --concurrency=1 \
  --memory=1Gi \
  --cpu=1 \
  --timeout=120 \
  --set-env-vars="WORKER_AUTH_MODE=oidc"

run_cmd gcloud run services add-iam-policy-binding sq-worker \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --member="serviceAccount:${LAB_SA}" \
  --role="roles/run.invoker"

WORKER_URL="<sq-worker-url>"
if [[ "$DRY_RUN" != "1" ]]; then
  WORKER_URL="$(gcloud run services describe sq-worker --project="$PROJECT_ID" --region="$REGION" --format='value(status.url)')"
fi

# 4. Public ScholarQuorum Lab (anonymous access, zero login wall, Direct VPC egress to Core)
run_cmd gcloud run deploy sq-lab \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --source=. \
  --service-account="$LAB_SA" \
  --allow-unauthenticated \
  --min-instances=0 \
  --max-instances=1 \
  --concurrency=10 \
  --memory=512Mi \
  --cpu=1 \
  --timeout=180 \
  --network="$NETWORK" \
  --subnet="$SUBNET" \
  --vpc-egress=private-ranges-only \
  --set-secrets="GEMINI_API_KEY=${GEMINI_API_KEY_SECRET}:latest" \
  --set-env-vars="HOSTED_DEMO=true,ALLOW_CUSTOM_CORE_URL=false,GEMINI_MODEL=gemini-3.5-flash-lite,WORKER_AUTH_MODE=oidc,WORKER_BASE_URL=${WORKER_URL},REPLAY_WORKER_URL=${WORKER_URL},CORE_BASE_URL=${CORE_BASE_URL},CORE_CHAIN_ID=${CORE_CHAIN_ID},CORE_GENESIS_SHA256=${CORE_GENESIS_SHA256},CORE_DOMAIN=${CORE_DOMAIN},ARTIFACT_PRIMARY_URL=https://storage.googleapis.com/${ARTIFACT_PRIMARY_BUCKET},ARTIFACT_MIRROR_URL=https://storage.googleapis.com/${ARTIFACT_MIRROR_BUCKET},MAX_INVESTIGATION_GEMINI_CALLS=8,PROJECT_SOFT_CAP_USD=35,PROJECT_HARD_CAP_USD=40"

echo "==> Done. Run ./deploy/gcp/verify-hosted.sh LAB_URL=<url> next."
