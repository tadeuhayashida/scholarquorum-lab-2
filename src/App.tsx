/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { TopBar } from './components/TopBar';
import { ServiceStatusBanner } from './components/ServiceStatusBanner';
import { AgentLaunchPanel } from './components/AgentLaunchPanel';
import { LiveRunStream } from './components/LiveRunStream';
import { EvidenceGraphView } from './components/EvidenceGraphView';
import { LightCurveComparison, type FoldedPoint } from './components/LightCurveComparison';
import { MeasurementsPanel } from './components/MeasurementsPanel';
import { TamperRejectionTester } from './components/TamperRejectionTester';
import { ReceiptDrawer } from './components/ReceiptDrawer';
import { ArchitectureDrawer } from './components/ArchitectureDrawer';
import type {
  DagNode,
  FixturesBundle,
  HealthReport,
  LiveInvestigation,
  NetworkProfile,
  ReplayResponse,
  TraceStep,
} from './types';

function buildNodesFromLiveInvestigation(inv: LiveInvestigation): DagNode[] {
  const keyMap = new Map<string, string>();
  inv.events.forEach((item, idx) => {
    const t = item.event.payload.type;
    const key =
      t === 'source'
        ? 'S'
        : t === 'run' && idx <= 1
          ? 'RA'
          : t === 'claim'
            ? 'CA'
            : t === 'run'
              ? 'RB'
              : t === 'reuse'
                ? 'U'
                : t === 'challenge'
                  ? 'X'
                  : t === 'correction'
                    ? 'K'
                    : `E${idx}`;
    keyMap.set(item.event.event_id, key);
  });

  const hasCorrection = inv.events.some((e) => e.event.payload.type === 'correction');
  return inv.events.map((item, idx) => {
    const p = item.event.payload;
    const key = keyMap.get(item.event.event_id) ?? `E${idx}`;
    const isAgentB = p.actor === inv.agents.b?.actor;
    const role = p.type === 'source' ? 'Bootstrap Publisher' : isAgentB ? 'Agent B' : 'Agent A';
    return {
      key,
      height: Number(item.receipt.height) || idx + 2,
      label:
        key === 'S'
          ? 'Source (S)'
          : key === 'RA'
            ? 'Run A (RA)'
            : key === 'CA'
              ? 'Claim A (CA)'
              : key === 'RB'
                ? 'Run B (RB)'
                : key === 'U'
                  ? 'Reuse (U)'
                  : key === 'X'
                    ? 'Challenge (X)'
                    : key === 'K'
                      ? 'Correction (K)'
                      : `${p.type} (${key})`,
      event_id: item.event.event_id,
      tx_hash: item.receipt.tx_hash,
      type: p.type,
      actor_role: role,
      actor: p.actor,
      operator: p.operator,
      request_id: p.request_id,
      parents: p.parents.map((pr) => ({
        rel: pr.rel,
        id: pr.id,
        key: keyMap.get(pr.id) ?? pr.rel,
      })),
      summary:
        typeof p.body.statement === 'string'
          ? p.body.statement
          : typeof p.body.reason === 'string'
            ? p.body.reason
            : `${p.type} event committed at H=${item.receipt.height}.`,
      affected_by_correction: p.type === 'claim' && hasCorrection,
      is_contract_verified_fixture: false,
      body: p.body,
      receipt_status: item.receipt.inclusion.status,
      result_anchor_height: item.receipt.inclusion.result_anchor_height,
      block_id_hash: item.receipt.block_id?.hash ?? '',
      event_index: item.receipt.event_index,
      chain_id: item.receipt.network.chain_id,
      genesis_sha256: item.receipt.network.genesis_sha256,
    };
  });
}

function decodePlotDataFloat64LE(buf: ArrayBuffer): FoldedPoint[] {
  if (buf.byteLength % 16 !== 0) return [];
  const view = new DataView(buf);
  const count = buf.byteLength / 16;
  const pts: FoldedPoint[] = [];
  for (let i = 0; i < count; i++) {
    const phase = view.getFloat64(i * 16, true);
    const flux = view.getFloat64(i * 16 + 8, true);
    if (Number.isFinite(phase) && Number.isFinite(flux)) {
      pts.push({ phase, flux });
    }
  }
  return pts;
}

interface CoreGraphResponse {
  chain_id: string;
  genesis_sha256: string;
  height: string;
  nodes: Array<{
    event_id: string;
    type: DagNode['type'];
    actor: string;
    operator: string;
    height: string;
    flagged: boolean;
    flag_reasons?: string[];
    summary?: Record<string, unknown>;
  }>;
  edges: Array<{
    from: string;
    to: string;
    rel: string;
  }>;
}

function buildNodesFromCoreGraph(graph: CoreGraphResponse): DagNode[] {
  const keyMap = new Map<string, string>();
  let runCount = 0;
  for (const n of graph.nodes) {
    let key = n.event_id.slice(0, 4);
    if (n.type === 'source') key = 'S';
    else if (n.type === 'run') {
      key = runCount === 0 ? 'RA' : 'RB';
      runCount += 1;
    } else if (n.type === 'claim') key = 'CA';
    else if (n.type === 'reuse') key = 'U';
    else if (n.type === 'challenge') key = 'X';
    else if (n.type === 'correction') key = 'K';
    keyMap.set(n.event_id, key);
  }

  return graph.nodes.map((n) => {
    const key = keyMap.get(n.event_id) ?? n.event_id.slice(0, 4);
    const parents = graph.edges
      .filter((e) => e.from === n.event_id)
      .map((e) => ({ rel: e.rel, id: e.to, key: keyMap.get(e.to) ?? e.rel }));
    const labelMap: Record<string, string> = {
      S: 'Source (S)',
      RA: 'Run A (RA)',
      CA: 'Claim A (CA)',
      RB: 'Run B (RB)',
      U: 'Reuse (U)',
      X: 'Challenge (X)',
      K: 'Correction (K)',
    };
    const role =
      n.type === 'source'
        ? 'Bootstrap Publisher'
        : key === 'RB' || key === 'U' || key === 'X' || key === 'K'
          ? 'Agent B'
          : 'Agent A';
    return {
      key,
      height: Number(n.height) || 1,
      label: labelMap[key] ?? `${n.type} (${key})`,
      event_id: n.event_id,
      tx_hash: '',
      type: n.type,
      actor_role: role,
      actor: n.actor,
      operator: n.operator,
      request_id: '',
      parents,
      summary:
        typeof n.summary?.statement === 'string'
          ? n.summary.statement
          : `${n.type} committed at H=${n.height}.`,
      affected_by_correction: n.flagged,
      is_contract_verified_fixture: false,
      body: n.summary ?? {},
      receipt_status: 'committed',
      chain_id: graph.chain_id,
      genesis_sha256: graph.genesis_sha256,
    };
  });
}

export default function App() {
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [networks, setNetworks] = useState<NetworkProfile[]>([]);
  const [selectedNetworkId, setSelectedNetworkId] = useState('offline-fixture');
  const [fixtures, setFixtures] = useState<FixturesBundle | null>(null);
  const [operator, setOperator] = useState('lab-visitor');

  const [heightCursor, setHeightCursor] = useState(8);
  const [selectedNode, setSelectedNode] = useState<DagNode | null>(null);
  const [archOpen, setArchOpen] = useState(false);

  const [isBusy, setIsBusy] = useState(false);
  const [modeNotice, setModeNotice] = useState<{
    tone: 'info' | 'error' | 'ok';
    text: string;
  } | null>(null);
  const [liveInvestigation, setLiveInvestigation] = useState<LiveInvestigation | null>(null);
  const [liveCoreNodes, setLiveCoreNodes] = useState<DagNode[] | null>(null);
  const [livePlotA, setLivePlotA] = useState<FoldedPoint[] | undefined>(undefined);
  const [livePlotB, setLivePlotB] = useState<FoldedPoint[] | undefined>(undefined);
  const [replayResult, setReplayResult] = useState<ReplayResponse | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const fetchLiveCoreGraph = useCallback(async (networkId: string) => {
    try {
      const res = await fetch(
        `/api/core/v1/graph?network_id=${encodeURIComponent(networkId)}`
      );
      if (!res.ok) return null;
      const graph = (await res.json()) as CoreGraphResponse;
      if (!Array.isArray(graph.nodes) || graph.nodes.length === 0) return null;
      const built = buildNodesFromCoreGraph(graph);
      setLiveCoreNodes(built);
      setHeightCursor(Math.max(...built.map((n) => n.height)));
      return built;
    } catch {
      return null;
    }
  }, []);

  const fetchLivePlotArtifacts = useCallback(
    async (digestA: string, digestB: string) => {
      try {
        const [resA, resB] = await Promise.all([
          fetch(`/api/artifacts/${digestA}?bytes=58128`),
          fetch(`/api/artifacts/${digestB}?bytes=58128`),
        ]);
        if (resA.ok) {
          const ptsA = decodePlotDataFloat64LE(await resA.arrayBuffer());
          if (ptsA.length > 0) setLivePlotA(ptsA);
        }
        if (resB.ok) {
          const ptsB = decodePlotDataFloat64LE(await resB.arrayBuffer());
          if (ptsB.length > 0) setLivePlotB(ptsB);
        }
      } catch {
        // Keep honest offline schematic if artifact store is unavailable.
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    const loadInitial = async () => {
      try {
        const [hRes, nRes, fRes] = await Promise.all([
          fetch('/api/health'),
          fetch('/api/networks'),
          fetch('/api/fixtures'),
        ]);
        if (!active) return;
        if (hRes.ok) {
          const hJson = (await hRes.json()) as HealthReport;
          setHealth(hJson);
          if (hJson.services.artifact_primary.reachable || hJson.services.artifact_mirror.reachable) {
            void fetchLivePlotArtifacts(
              '3b98e54e4ce9a19ce5426754bd7073d32da92c2b2c2eb7d25d723bba70b8cca9',
              'bf6c1bd5c62bc7b4a6ce0f5a1f58ddc4f582c15bc8b18f64828519e6c17dd76b'
            );
          }
        }
        if (nRes.ok) {
          const nJson = (await nRes.json()) as { networks: NetworkProfile[] };
          setNetworks(nJson.networks);
          if (nJson.networks.length > 0) {
            setSelectedNetworkId(nJson.networks[0].id);
            if (nJson.networks[0].verified) {
              void fetchLiveCoreGraph(nJson.networks[0].id);
            }
          }
        }
        if (fRes.ok) {
          const fJson = (await fRes.json()) as FixturesBundle;
          setFixtures(fJson);
          if (fJson.offline_dag.length > 0) {
            setHeightCursor((prev) => prev || Math.max(...fJson.offline_dag.map((n) => n.height)));
          }
        }
      } finally {
        if (active) setHealthLoading(false);
      }
    };
    loadInitial();
    return () => {
      active = false;
    };
  }, [fetchLiveCoreGraph, fetchLivePlotArtifacts]);

  const usingLiveGraph = Boolean(
    (liveInvestigation && liveInvestigation.events.length > 0) ||
      (liveCoreNodes && liveCoreNodes.length > 0)
  );
  const graphNodes: DagNode[] = useMemo(() => {
    if (liveInvestigation && liveInvestigation.events.length > 0) {
      return buildNodesFromLiveInvestigation(liveInvestigation);
    }
    if (liveCoreNodes && liveCoreNodes.length > 0) {
      return liveCoreNodes;
    }
    return fixtures?.offline_dag ?? [];
  }, [liveInvestigation, liveCoreNodes, fixtures]);

  const handleSelectNode = useCallback(
    async (node: DagNode) => {
      setSelectedNode(node);
      if (node.is_contract_verified_fixture || !usingLiveGraph || !selectedNetworkId) return;
      if (node.tx_hash && node.request_id) return;
      try {
        const res = await fetch(
          `/api/core/v1/events/${node.event_id}?network_id=${encodeURIComponent(selectedNetworkId)}`
        );
        if (!res.ok) return;
        const detail = (await res.json()) as {
          event: { payload: { request_id: string; body: Record<string, unknown> } };
          receipt: {
            tx_hash: string;
            height: string;
            event_index?: number;
            block_id?: { hash: string };
            inclusion: { status: DagNode['receipt_status']; result_anchor_height?: string };
          };
        };
        setSelectedNode((prev) =>
          prev && prev.event_id === node.event_id
            ? {
                ...prev,
                tx_hash: detail.receipt.tx_hash,
                request_id: detail.event.payload.request_id,
                event_index: detail.receipt.event_index,
                block_id_hash: detail.receipt.block_id?.hash ?? '',
                receipt_status: detail.receipt.inclusion.status,
                result_anchor_height: detail.receipt.inclusion.result_anchor_height,
                body: detail.event.payload.body,
              }
            : prev
        );
      } catch {
        // Keep summary node details visible if detail fetch fails.
      }
    },
    [usingLiveGraph, selectedNetworkId]
  );

  const handleExploreVerified = useCallback(async () => {
    const activeNet = networks.find((n) => n.id === selectedNetworkId);
    let liveLoaded = usingLiveGraph;
    if (activeNet?.verified) {
      const built = await fetchLiveCoreGraph(activeNet.id);
      if (built && built.length > 0) liveLoaded = true;
    }
    const el = document.getElementById('evidence-graph');
    el?.scrollIntoView({ behavior: 'smooth' });
    setModeNotice({
      tone: 'info',
      text: liveLoaded
        ? 'Showing live committed events retrieved from scholarquorum-core.'
        : 'Showing bundled Reference fixture (offline — not a live run). Zero Gemini calls or compute were executed.',
    });
    setLiveAnnouncement('Scrolled to typed evidence graph.');
  }, [networks, selectedNetworkId, usingLiveGraph, fetchLiveCoreGraph]);

  const handleBootstrapSource = useCallback(async () => {
    setIsBusy(true);
    setModeNotice(null);
    try {
      const res = await fetch('/api/bootstrap/source', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ network_id: selectedNetworkId, operator }),
      });
      const data = (await res.json()) as { status?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Bootstrap failed (HTTP ${res.status}).`);
      }
      setModeNotice({
        tone: 'ok',
        text:
          data.status === 'already_registered'
            ? 'Source (S) is already committed and verified on Core.'
            : 'Source (S) signed server-side and committed to Core.',
      });
      void fetchLiveCoreGraph(selectedNetworkId);
    } catch (err) {
      setModeNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to bootstrap source (S).',
      });
    } finally {
      setIsBusy(false);
    }
  }, [selectedNetworkId, operator, fetchLiveCoreGraph]);

  const handleStartLive = useCallback(async () => {
    setIsBusy(true);
    setModeNotice(null);
    try {
      const res = await fetch('/api/investigations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ network_id: selectedNetworkId, operator }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('text/event-stream')) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          data.error ||
            'Live Gemini investigation could not start because external services are unconfigured.'
        );
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('Streaming response body unavailable.');
      }

      const draft: LiveInvestigation = {
        id: 'pending',
        status: 'running',
        operator,
        agents: {},
        trace: [],
        usage: {
          model: health?.gemini_model ?? 'gemini-3.5-flash-lite',
          calls: 0,
          retries: 0,
          input_tokens: 0,
          output_tokens: 0,
          thinking_tokens: 0,
          estimated_usd: 0,
        },
        timings: {
          bls_compute_ms: 0,
          artifact_io_ms: 0,
          sha256_verify_ms: 0,
          block_confirm_ms: 0,
          gemini_inference_ms: 0,
          total_end_to_end_ms: 0,
        },
        grid_accounting: {
          agent_a_evals: 0,
          agent_b_evals: 0,
          reused_count: 0,
          combined_count: 0,
          saved_b_alone_pct: 0,
          saved_ab_vs_repeat_pct: 0,
        },
        events: [],
      };
      setLiveInvestigation({ ...draft });

      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        for (const block of blocks) {
          const eventLine = block.split('\n').find((l) => l.startsWith('event: '));
          const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
          if (!eventLine || !dataLine) continue;
          const evType = eventLine.slice(7).trim();
          const payload = JSON.parse(dataLine.slice(6));
          if (evType === 'status' && payload.investigation_id) {
            draft.id = payload.investigation_id;
          } else if (evType === 'trace') {
            draft.trace = [...draft.trace, payload as TraceStep];
          } else if (evType === 'event_committed') {
            draft.events = [...draft.events, payload];
          } else if (evType === 'completed') {
            const completed = payload as LiveInvestigation;
            setLiveInvestigation(completed);
            const runEv = completed.events.find((e) => e.event.payload.type === 'run');
            const reuseEv = completed.events.find((e) => e.event.payload.type === 'reuse');
            const artA = (runEv?.event.payload.body?.artifacts as Array<{ role: string; sha256: string }> | undefined)?.find((a) => a.role === 'plot_data');
            const artB = (reuseEv?.event.payload.body?.artifacts as Array<{ role: string; sha256: string }> | undefined)?.find((a) => a.role === 'plot_data');
            if (artA && artB) {
              void fetchLivePlotArtifacts(artA.sha256, artB.sha256);
            }
            setModeNotice({
              tone: 'ok',
              text: 'Live Gemini investigation completed and committed to scholarquorum-core.',
            });
            setLiveAnnouncement('Live Gemini investigation completed.');
            return;
          } else if (evType === 'failed') {
            draft.status = 'failed';
            draft.error = payload.error;
            setModeNotice({
              tone: 'error',
              text: `Live investigation halted honestly: ${payload.error}. Verified prior history is preserved.`,
            });
          }
          setLiveInvestigation({ ...draft });
        }
      }
    } catch (err) {
      setModeNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to start live investigation.',
      });
      setLiveAnnouncement('Live investigation unavailable.');
    } finally {
      setIsBusy(false);
    }
  }, [selectedNetworkId, operator, health?.gemini_model]);

  const handleRunReplay = useCallback(async () => {
    setIsBusy(true);
    setModeNotice(null);
    try {
      const res = await fetch('/api/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as ReplayResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Replay failed (HTTP ${res.status}).`);
      }
      setReplayResult(data);
      setModeNotice({
        tone: data.comparison.passed ? 'ok' : 'error',
        text: data.comparison.passed
          ? `Independent full-grid replay matched all ${data.comparison.comparedCount.toLocaleString()} bins (max diff ${data.comparison.maxAbsDiff.toExponential(2)}).`
          : `Replay mismatch detected at index ${data.comparison.firstMismatchIndex}.`,
      });
    } catch (err) {
      setModeNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Independent replay unavailable.',
      });
    } finally {
      setIsBusy(false);
    }
  }, []);

  const referenceGenesisSha =
    fixtures?.reference_digests.genesis_sha256 ??
    'd4bba4faaeaf94fb9fc6c83dec00be4e102aa12866d2d4d98f647a0dc29523da';

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <TopBar onOpenArchitecture={() => setArchOpen(true)} />
      <ServiceStatusBanner
        health={health}
        loading={healthLoading}
        onOpenArchitecture={() => setArchOpen(true)}
      />

      <main>
        <AgentLaunchPanel
          health={health}
          networks={networks}
          selectedNetworkId={selectedNetworkId}
          onSelectNetwork={setSelectedNetworkId}
          operator={operator}
          onOperatorChange={setOperator}
          isBusy={isBusy}
          onStartLive={handleStartLive}
          onExploreVerified={handleExploreVerified}
          onRunReplay={handleRunReplay}
          onBootstrapSource={handleBootstrapSource}
          modeNotice={modeNotice}
          referenceGenesisSha={referenceGenesisSha}
        />

        <LiveRunStream investigation={liveInvestigation} />

        {fixtures && (
          <>
            <EvidenceGraphView
              nodes={graphNodes}
              isOfflineFixture={!usingLiveGraph}
              heightCursor={heightCursor}
              onHeightChange={setHeightCursor}
              selectedEventId={selectedNode?.event_id ?? null}
              onSelectNode={(n) => void handleSelectNode(n)}
            />

            <LightCurveComparison
              benchmarks={fixtures.benchmarks}
              hasLivePlotData={Boolean(livePlotA || livePlotB)}
              livePointsA={livePlotA}
              livePointsB={livePlotB}
            />

            <MeasurementsPanel
              benchmarks={fixtures.benchmarks}
              liveInvestigation={liveInvestigation}
              replayResult={replayResult}
            />
          </>
        )}

        <TamperRejectionTester />
      </main>

      <footer className="bg-white py-8 text-xs text-slate-500">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-2 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            ScholarQuorum Lab · Apache-2.0 (original code &amp; documentation) · NASA Kepler /
            MAST data &amp; Batalha et al. (2011)
          </p>
          <button
            type="button"
            onClick={() => setArchOpen(true)}
            className="self-start font-medium text-slate-700 underline underline-offset-4 hover:text-slate-900 cursor-pointer sm:self-auto"
          >
            Architecture &amp; disclosures
          </button>
        </div>
      </footer>

      <ReceiptDrawer
        node={selectedNode}
        isOfflineFixture={!usingLiveGraph}
        onClose={() => setSelectedNode(null)}
        referenceGenesisSha={referenceGenesisSha}
      />

      <ArchitectureDrawer
        open={archOpen}
        onClose={() => setArchOpen(false)}
        health={health}
        fixtures={fixtures}
      />
    </div>
  );
}
