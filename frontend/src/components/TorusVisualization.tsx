// The mind in black space. Six domain toroids in a constellation, agent
// stations on their surfaces, zero points at their centers, void links
// between them — and the flash query pulse you can watch propagate.

import React, { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Stars, QuadraticBezierLine } from '@react-three/drei';
import { useNetworkStore } from '../hooks/useNetworkStore';
import { Network, Torus, StationNode, QueryTrace } from '../engine/types';
import { freshness, formatAge } from '../engine/ingest';

const CALLER_POS = new THREE.Vector3(0, 15, 0);
const SIGNAL = '#ffd9a0'; // the synapse — the one loud color on the page

const IMPORTANCE_SIZE: Record<StationNode['importance'], number> = {
  LOW: 0.16, MEDIUM: 0.2, HIGH: 0.26, CRITICAL: 0.32,
};

// ---------------------------------------------------------------------------
// Trace timing helpers
// ---------------------------------------------------------------------------

interface TraceLookup {
  stationTime: Map<string, number>;
  voidTimes: Map<string, number[]>;
  hops: { t: number; from: string; to: string }[];
  entryTorusId: string;
  synthesisT: number;
  dispatchT: number;
}

function buildLookup(trace: QueryTrace | null): TraceLookup | null {
  if (!trace) return null;
  const stationTime = new Map<string, number>();
  const voidTimes = new Map<string, number[]>();
  const hops: { t: number; from: string; to: string }[] = [];
  let synthesisT = Infinity;

  for (const e of trace.events) {
    if (e.type === 'station_activate' && e.stationId) {
      stationTime.set(e.stationId, e.tAnim);
    } else if (e.type === 'void_pulse' && e.torusId) {
      const arr = voidTimes.get(e.torusId) ?? [];
      arr.push(e.tAnim);
      voidTimes.set(e.torusId, arr);
    } else if (e.type === 'void_hop' && e.torusId && e.targetTorusId) {
      hops.push({ t: e.tAnim, from: e.torusId, to: e.targetTorusId });
    } else if (e.type === 'synthesis') {
      synthesisT = e.tAnim;
    }
  }
  return { stationTime, voidTimes, hops, entryTorusId: trace.entryTorusId, synthesisT, dispatchT: 0 };
}

function elapsed(trace: QueryTrace): number {
  return performance.now() - trace.startedAt;
}

/** 0 → 1 → decay glow envelope around an activation time. */
function glowAt(now: number, t: number | undefined, sustain = 0.4): number {
  if (t === undefined || now < t) return 0;
  const dt = now - t;
  if (dt < 250) return dt / 250;                    // attack
  if (dt < 1600) return 1 - (1 - sustain) * ((dt - 250) / 1350); // decay
  return sustain;                                    // hold while trace is live
}

// ---------------------------------------------------------------------------
// A single domain torus
// ---------------------------------------------------------------------------

interface HoverHandlers {
  onHoverStation: (node: StationNode | null, torus: Torus | null) => void;
  onHoverTorus: (torus: Torus | null) => void;
}

const TorusGroup: React.FC<{ torus: Torus; lookup: TraceLookup | null; selected: boolean; pings: Set<string> } & HoverHandlers> = ({ torus, lookup, selected, pings, onHoverStation, onHoverTorus }) => {
  const trace = useNetworkStore(s => s.activeTrace);
  const selectNode = useNetworkStore(s => s.selectNode);
  const hoveredStationRef = useRef<string | null>(null);
  const [surfaceHovered, setSurfaceHovered] = useState(false);
  const color = useMemo(() => new THREE.Color(torus.color), [torus.color]);

  const contentNodes = useMemo(() => torus.nodes.filter(n => n.hasContent), [torus.nodes]);
  // Time layer: fresh memories glow brighter, old ones settle into the dark
  const freshnessById = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of contentNodes) m.set(n.id, freshness(n));
    return m;
  }, [contentNodes]);
  const emptyPositions = useMemo(() => {
    const empties = torus.nodes.filter(n => !n.hasContent);
    const arr = new Float32Array(empties.length * 3);
    empties.forEach((n, i) => { arr[i * 3] = n.x; arr[i * 3 + 1] = n.y; arr[i * 3 + 2] = n.z; });
    return arr;
  }, [torus.nodes]);

  const stationRefs = useRef<Map<string, THREE.MeshStandardMaterial>>(new Map());
  const stationMeshRefs = useRef<Map<string, THREE.Mesh>>(new Map());
  const voidRef = useRef<THREE.Mesh>(null);
  const voidMat = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((_, delta) => {
    if (voidRef.current) {
      voidRef.current.rotation.y += delta * 0.6;
      voidRef.current.rotation.x += delta * 0.25;
    }
    const now = trace && lookup ? elapsed(trace) : -1;

    // Zero point pulse
    if (voidMat.current && voidRef.current) {
      const times = lookup?.voidTimes.get(torus.torus_id) ?? [];
      let glow = 0;
      for (const t of times) glow = Math.max(glow, now >= 0 ? glowAt(now, t, 0.45) : 0);
      voidMat.current.emissiveIntensity = 0.35 + glow * 2.6;
      const s = 0.55 + glow * 0.3;
      voidRef.current.scale.setScalar(s);
    }

    // Station glow: base brightness from memory freshness, flash pulse on top
    for (const node of contentNodes) {
      const mat = stationRefs.current.get(node.id);
      const mesh = stationMeshRefs.current.get(node.id);
      if (!mat || !mesh) continue;
      const g = now >= 0 ? glowAt(now, lookup?.stationTime.get(node.id)) : 0;
      const fresh = freshnessById.get(node.id) ?? 0.15;
      // Dream ping: stations under consolidation review pulse steadily
      const ping = pings.has(node.id) ? 0.9 + Math.sin(performance.now() / 300) * 0.5 : 0;
      const hovered = hoveredStationRef.current === node.id;
      const hot = Math.max(g, ping * 0.6, hovered ? 0.35 : 0);
      mat.emissiveIntensity = 0.25 + fresh * 0.5 + g * 3.2 + ping + (hovered ? 1.4 : 0);
      mat.emissive.lerpColors(color, new THREE.Color(SIGNAL), hot * 0.85);
      const targetScale = 1 + g * 0.9 + (ping > 0 ? 0.25 : 0) + (hovered ? 0.45 : 0);
      mesh.scale.setScalar(THREE.MathUtils.lerp(mesh.scale.x, targetScale, 0.25));
    }
  });

  return (
    <group position={torus.position} rotation={torus.rotation}>
      {/* Torus surface wireframe — brightens on hover and selection */}
      <mesh
        onPointerOver={() => { setSurfaceHovered(true); onHoverTorus(torus); }}
        onPointerOut={() => { setSurfaceHovered(false); onHoverTorus(null); }}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); useNetworkStore.getState().selectTorus(torus.torus_id); }}
      >
        <torusGeometry args={[torus.geometry.majorRadius, torus.geometry.minorRadius, 12, 40]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={selected ? 0.28 : surfaceHovered ? 0.19 : 0.09} />
      </mesh>

      {/* Empty stations: quiet dots */}
      <points>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[emptyPositions, 3]} />
        </bufferGeometry>
        <pointsMaterial color={torus.color} size={0.09} transparent opacity={0.45} sizeAttenuation />
      </points>

      {/* Agent stations holding bit-states */}
      {contentNodes.map(node => (
        <mesh
          key={node.id}
          position={[node.x, node.y, node.z]}
          ref={m => { if (m) stationMeshRefs.current.set(node.id, m); }}
          onClick={(e) => { e.stopPropagation(); selectNode(node); }}
          onPointerOver={(e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation();
            hoveredStationRef.current = node.id;
            onHoverStation(node, torus);
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            if (hoveredStationRef.current === node.id) {
              hoveredStationRef.current = null;
              onHoverStation(null, null);
            }
            document.body.style.cursor = 'default';
          }}
        >
          <sphereGeometry args={[IMPORTANCE_SIZE[node.importance], 16, 16]} />
          <meshStandardMaterial
            ref={m => { if (m) stationRefs.current.set(node.id, m); }}
            color={color}
            emissive={color}
            emissiveIntensity={0.55}
            roughness={0.35}
          />
        </mesh>
      ))}

      {/* The zero point */}
      <mesh ref={voidRef} scale={0.55}>
        <octahedronGeometry args={[1, 0]} />
        <meshStandardMaterial
          ref={voidMat}
          color="#e8e8f0"
          emissive="#e8e8f0"
          emissiveIntensity={0.35}
          roughness={0.2}
          transparent
          opacity={0.9}
        />
      </mesh>
    </group>
  );
};

// ---------------------------------------------------------------------------
// Traveling pulses along void links + caller dispatch
// ---------------------------------------------------------------------------

const Pulses: React.FC<{ network: Network; lookup: TraceLookup | null }> = ({ network, lookup }) => {
  const trace = useNetworkStore(s => s.activeTrace);
  const centers = useMemo(() => {
    const m = new Map<string, THREE.Vector3>();
    for (const t of network.tori) m.set(t.torus_id, new THREE.Vector3(...t.position));
    return m;
  }, [network]);

  const curves = useMemo(() => {
    if (!lookup) return [];
    return lookup.hops.map(h => {
      const a = centers.get(h.from)!;
      const b = centers.get(h.to)!;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y += 5;
      return { t: h.t, curve: new THREE.QuadraticBezierCurve3(a, mid, b) };
    });
  }, [lookup, centers]);

  const dispatchCurve = useMemo(() => {
    if (!lookup) return null;
    const target = centers.get(lookup.entryTorusId);
    if (!target) return null;
    const mid = CALLER_POS.clone().add(target).multiplyScalar(0.5);
    return new THREE.QuadraticBezierCurve3(CALLER_POS, mid, target);
  }, [lookup, centers]);

  const pulseRefs = useRef<(THREE.Mesh | null)[]>([]);
  const dispatchRef = useRef<THREE.Mesh>(null);
  const HOP_MS = 450;

  useFrame(() => {
    const now = trace ? elapsed(trace) : -1;

    if (dispatchRef.current && dispatchCurve) {
      const u = now >= 0 ? now / 500 : -1;
      const visible = u >= 0 && u <= 1;
      dispatchRef.current.visible = visible;
      if (visible) dispatchRef.current.position.copy(dispatchCurve.getPoint(u));
    }

    curves.forEach((c, i) => {
      const mesh = pulseRefs.current[i];
      if (!mesh) return;
      const u = now >= 0 ? (now - c.t) / HOP_MS : -1;
      const visible = u >= 0 && u <= 1;
      mesh.visible = visible;
      if (visible) mesh.position.copy(c.curve.getPoint(u));
    });
  });

  return (
    <>
      <mesh ref={dispatchRef} visible={false}>
        <sphereGeometry args={[0.32, 12, 12]} />
        <meshBasicMaterial color={SIGNAL} />
      </mesh>
      {curves.map((_, i) => (
        <mesh key={i} ref={m => { pulseRefs.current[i] = m; }} visible={false}>
          <sphereGeometry args={[0.32, 12, 12]} />
          <meshBasicMaterial color={SIGNAL} />
        </mesh>
      ))}
    </>
  );
};

// ---------------------------------------------------------------------------
// The Caller — the eye above the network
// ---------------------------------------------------------------------------

const Caller: React.FC<{ lookup: TraceLookup | null }> = ({ lookup }) => {
  const trace = useNetworkStore(s => s.activeTrace);
  const ref = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((state, delta) => {
    if (!ref.current || !mat.current) return;
    ref.current.rotation.y += delta * 0.4;
    ref.current.position.y = CALLER_POS.y + Math.sin(state.clock.elapsedTime * 0.8) * 0.4;
    const now = trace && lookup ? elapsed(trace) : -1;
    const g = now >= 0 ? glowAt(now, lookup?.synthesisT, 0.3) : 0;
    mat.current.emissiveIntensity = 0.5 + g * 3.0;
    ref.current.scale.setScalar(1 + g * 0.5);
  });

  return (
    <mesh ref={ref} position={CALLER_POS.toArray()}>
      <icosahedronGeometry args={[0.9, 1]} />
      <meshStandardMaterial
        ref={mat}
        color={SIGNAL}
        emissive={SIGNAL}
        emissiveIntensity={0.5}
        wireframe
      />
    </mesh>
  );
};

// ---------------------------------------------------------------------------
// Scene root
// ---------------------------------------------------------------------------

const Scene: React.FC<{ network: Network } & HoverHandlers> = ({ network, onHoverStation, onHoverTorus }) => {
  const trace = useNetworkStore(s => s.activeTrace);
  const selectedId = useNetworkStore(s => s.selectedTorus?.torus_id);
  const consolidationPings = useNetworkStore(s => s.consolidationPings);
  const pings = useMemo(() => new Set(consolidationPings), [consolidationPings]);
  const lookup = useMemo(() => buildLookup(trace), [trace]);
  const controlsRef = useRef<any>(null);
  const focusTarget = useMemo(() => new THREE.Vector3(), []);
  const lastTraceRef = useRef<QueryTrace | null>(null);
  const zoomOutUntil = useRef(0);

  // Fly-to: ease the orbit target (and camera) toward the selected domain.
  // A new flash query pulls the camera back out so the whole network's
  // propagation is visible.
  useFrame((state) => {
    const ctl = controlsRef.current;
    if (!ctl) return;

    const currentTrace = useNetworkStore.getState().activeTrace;
    if (currentTrace && currentTrace !== lastTraceRef.current) {
      lastTraceRef.current = currentTrace;
      zoomOutUntil.current = performance.now() + 1400;
    }

    const sel = selectedId ? network.tori.find(t => t.torus_id === selectedId) : null;
    focusTarget.set(...(sel ? sel.position : [0, 0, 0] as [number, number, number]));
    ctl.target.lerp(focusTarget, 0.06);
    if (sel) {
      const dir = state.camera.position.clone().sub(focusTarget);
      const desired = focusTarget.clone().add(dir.normalize().multiplyScalar(17));
      state.camera.position.lerp(desired, 0.05);
    } else if (performance.now() < zoomOutUntil.current) {
      // Pull back to a wide framing while the flash propagates
      const dir = state.camera.position.clone().normalize();
      const desired = dir.multiplyScalar(56);
      desired.y = Math.max(desired.y, 16);
      state.camera.position.lerp(desired, 0.06);
    }
    ctl.update();
  });

  const centers = useMemo(() => {
    const m = new Map<string, [number, number, number]>();
    for (const t of network.tori) m.set(t.torus_id, t.position);
    return m;
  }, [network]);

  return (
    <>
      <color attach="background" args={['#050508']} />
      <ambientLight intensity={0.35} />
      <pointLight position={[0, 30, 10]} intensity={900} color="#ffffff" />
      <pointLight position={CALLER_POS.toArray()} intensity={220} color={SIGNAL} />
      <Stars radius={140} depth={60} count={2600} factor={3} saturation={0} fade speed={0.4} />

      {/* Void links — the zip field */}
      {network.voidLinks.map((link, i) => {
        const a = centers.get(link.source);
        const b = centers.get(link.target);
        if (!a || !b) return null;
        const mid: [number, number, number] = [
          (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 5, (a[2] + b[2]) / 2,
        ];
        return (
          <QuadraticBezierLine
            key={i}
            start={a} end={b} mid={mid}
            color="#3a3a52"
            lineWidth={1}
            dashed
            dashSize={0.6}
            gapSize={0.4}
            transparent
            opacity={0.7}
          />
        );
      })}

      {network.tori.map(torus => (
        <TorusGroup
          key={torus.torus_id}
          torus={torus}
          lookup={lookup}
          selected={torus.torus_id === selectedId}
          pings={pings}
          onHoverStation={onHoverStation}
          onHoverTorus={onHoverTorus}
        />
      ))}

      <Pulses network={network} lookup={lookup} />
      <Caller lookup={lookup} />

      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        minDistance={10}
        maxDistance={90}
        maxPolarAngle={Math.PI * 0.85}
      />
    </>
  );
};

// ---------------------------------------------------------------------------
// Hover card — live feedback under the cursor
// ---------------------------------------------------------------------------

const IMPORTANCE_COLORS: Record<string, string> = {
  LOW: '#6b7280', MEDIUM: '#f59e0b', HIGH: '#22c55e', CRITICAL: '#ef4444',
};

const HoverCard: React.FC<{ station: StationNode | null; stationTorus: Torus | null; torus: Torus | null }> = ({ station, stationTorus, torus }) => {
  if (station && stationTorus) {
    return (
      <div className="w-[300px] bg-[#0c0c14]/95 border border-[#252535] rounded-xl p-3 shadow-2xl shadow-black/60 backdrop-blur">
        <div className="flex items-center gap-2 mb-1.5">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: stationTorus.color }} />
          <span className="text-[10px] font-mono text-gray-400">{stationTorus.domain} {station.ring}.{station.tube}</span>
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded" style={{ color: IMPORTANCE_COLORS[station.importance], backgroundColor: IMPORTANCE_COLORS[station.importance] + '18' }}>
            {station.importance}
          </span>
          <span className="flex-1" />
          <span className="text-[9px] font-mono text-gray-600">{formatAge(station.createdAt)}</span>
        </div>
        {station.topics.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-1.5">
            {station.topics.map(t => (
              <span key={t} className="text-[9px] px-1.5 py-0.5 rounded-full bg-[#1a1a24] text-gray-400 font-mono">{t}</span>
            ))}
          </div>
        )}
        <p className="text-xs text-gray-200 leading-relaxed line-clamp-5">
          {(station.compressedContext ?? '').replace(/^\[[A-Z]\]\s*/, '')}
        </p>
        <p className="text-[9px] font-mono text-gray-600 mt-1.5">click to pin · recalled {station.accessCount ?? 0}×</p>
      </div>
    );
  }
  if (torus) {
    const topicCounts = new Map<string, number>();
    for (const n of torus.nodes) {
      if (!n.hasContent) continue;
      for (const t of n.topics) topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1);
    }
    const topTopics = [...topicCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => t);
    const links = torus.void.linkedVoids.map(v => v.replace('torus_', ''));
    return (
      <div className="w-[280px] bg-[#0c0c14]/95 border border-[#252535] rounded-xl p-3 shadow-2xl shadow-black/60 backdrop-blur">
        <div className="flex items-center gap-2 mb-1">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: torus.color }} />
          <span className="font-display text-sm font-bold capitalize text-white">{torus.domain}</span>
        </div>
        <p className="text-[10px] font-mono text-gray-400">
          {torus.stats.nodesWithContent} memories · {torus.stats.totalTokens.toLocaleString()} tokens
          {links.length > 0 && <> · linked to {links.join(', ')}</>}
        </p>
        {topTopics.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1.5">
            {topTopics.map(t => (
              <span key={t} className="text-[9px] px-1.5 py-0.5 rounded-full bg-[#1a1a24] text-gray-400 font-mono">{t}</span>
            ))}
          </div>
        )}
        <p className="text-[9px] font-mono text-gray-600 mt-1.5">click to open the domain browser</p>
      </div>
    );
  }
  return null;
};

const TorusVisualization: React.FC = () => {
  const network = useNetworkStore(s => s.network);
  const selectNode = useNetworkStore(s => s.selectNode);
  const [hoveredStation, setHoveredStation] = useState<StationNode | null>(null);
  const [hoveredStationTorus, setHoveredStationTorus] = useState<Torus | null>(null);
  const [hoveredTorus, setHoveredTorus] = useState<Torus | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  if (!network) return null;

  const trackMouse = (e: React.PointerEvent) => {
    const card = cardRef.current;
    if (!card) return;
    const pad = 16;
    const x = Math.min(e.clientX + pad, window.innerWidth - 320);
    const y = Math.min(e.clientY + pad, window.innerHeight - 220);
    card.style.transform = `translate(${x}px, ${y}px)`;
  };

  const showCard = hoveredStation || hoveredTorus;

  return (
    <div className="w-full h-full" onPointerMove={trackMouse}>
      <Canvas
        camera={{ position: [0, 24, 50], fov: 50 }}
        onPointerMissed={() => selectNode(null)}
        dpr={[1, 2]}
      >
        <Scene
          network={network}
          onHoverStation={(node, torus) => { setHoveredStation(node); setHoveredStationTorus(torus); }}
          onHoverTorus={setHoveredTorus}
        />
      </Canvas>
      <div
        ref={cardRef}
        className="fixed top-0 left-0 z-40 pointer-events-none"
        style={{ display: showCard ? 'block' : 'none' }}
      >
        <HoverCard station={hoveredStation} stationTorus={hoveredStationTorus} torus={hoveredTorus} />
      </div>
    </div>
  );
};

export default TorusVisualization;
