#!/usr/bin/env bash
# Copyright 2027 ScholarQuorum Contributors
# SPDX-License-Identifier: Apache-2.0
#
# Smoke-checks a hosted ScholarQuorum Lab deployment (no secrets printed).
# Usage: LAB_URL=https://sq-lab-xxxx.run.app ./deploy/gcp/verify-hosted.sh

set -euo pipefail

LAB_URL="${LAB_URL:?Set LAB_URL}"
LAB_URL="${LAB_URL%/}"

echo "==> Checking $LAB_URL/api/health"
curl -fsS "$LAB_URL/api/health" | node -e "
  const d = JSON.parse(require('fs').readFileSync(0,'utf8'));
  console.log('mode:', d.mode, 'model:', d.gemini_model, 'budget_cap:', d.budget.hard_cap_usd);
  for (const [k, v] of Object.entries(d.services)) {
    console.log(' ', k, 'configured=' + v.configured, 'reachable=' + v.reachable);
  }
"

echo "==> Checking $LAB_URL/api/networks"
curl -fsS "$LAB_URL/api/networks" | node -e "
  const d = JSON.parse(require('fs').readFileSync(0,'utf8'));
  console.log('networks:', d.networks.map(n => ({ id: n.id, chain_id: n.chain_id, verified: n.verified, reachable: n.reachable })));
"

echo "==> Checking $LAB_URL/api/diagnostics/validate (transfer & tamper_byte)"
curl -fsS -X POST "$LAB_URL/api/diagnostics/validate" -H 'Content-Type: application/json' -d '{"mode":"transfer"}' | node -e "
  const d = JSON.parse(require('fs').readFileSync(0,'utf8'));
  if (d.validation?.valid !== false) process.exit(1);
  console.log('transfer rejected:', d.validation.code);
"
curl -fsS -X POST "$LAB_URL/api/diagnostics/validate" -H 'Content-Type: application/json' -d '{"mode":"tamper_byte"}' | node -e "
  const d = JSON.parse(require('fs').readFileSync(0,'utf8'));
  if (d.primary_status !== 'rejected' || d.mirror_status !== 'recovered') process.exit(1);
  console.log('tamper check:', d.primary_status, '->', d.mirror_status);
"

echo "==> Smoke checks passed. Also open $LAB_URL in an incognito browser and run one live investigation + replay."
