import React from "react";
import {
  AbsoluteFill,
  Composition,
  Sequence,
  interpolate,
  registerRoot,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import * as d3Geo from "d3-geo";
import * as topojson from "topojson-client";
import worldAtlas from "world-atlas/countries-110m.json";

export interface WordCaption {
  word: string;
  startMs: number;
  endMs: number;
  pageBreakAfter?: boolean;
}

export interface VerifyProps {
  captions: WordCaption[];
  /** Production default MUST be false — zero internal module labels on final renders. */
  showDebugBadge?: boolean;
}

// Origin Loop Brand Tokens (styles/origin-loop.yaml)
export const ORIGIN_LOOP_COLORS = {
  bg: "#070B14",
  teal: "#0B3B45",
  cyan: "#38BDF8",
  white: "#FFFFFF",
  yellow: "#FFD400",
  orange: "#FF7A00",
  muted: "#94A3B8",
};
const C = ORIGIN_LOOP_COLORS;

const METRIC_PATTERN = /^([\$€£¥]?\d[\d,\.]*([%°kKmMbBtT]|[\u00A0 ]?(ATM|KM|PSI|MPA|GPA|GW|MW|KW))?|3D|800|99%)$/i;

// ---------------------------------------------------------------------------
// Optional Debug Badge — DISABLED BY DEFAULT (showDebugBadge = false)
// ---------------------------------------------------------------------------
const ModuleBadge: React.FC<{
  moduleName: string;
  subtitle: string;
  showDebugBadge?: boolean;
}> = ({ moduleName, subtitle, showDebugBadge = false }) => {
  if (!showDebugBadge) return null;
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 18, stiffness: 140 } });

  return (
    <div
      style={{
        position: "absolute",
        top: 44,
        left: 56,
        opacity: pop,
        transform: `translateX(${interpolate(pop, [0, 1], [-24, 0])}px)`,
        display: "flex",
        alignItems: "center",
        gap: 14,
        backgroundColor: "rgba(11, 59, 69, 0.88)",
        border: `2px solid ${C.cyan}`,
        borderRadius: 10,
        padding: "10px 20px",
        boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
      }}
    >
      <div
        style={{
          width: 10,
          height: 10,
          borderRadius: "50%",
          backgroundColor: C.yellow,
          boxShadow: `0 0 12px ${C.yellow}`,
        }}
      />
      <div style={{ fontFamily: "Montserrat, Inter, system-ui, sans-serif" }}>
        <div
          style={{
            color: C.white,
            fontSize: 20,
            fontWeight: 900,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
          }}
        >
          {moduleName}
        </div>
        <div
          style={{
            color: C.cyan,
            fontSize: 13,
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            marginTop: 2,
          }}
        >
          {subtitle}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// SCENE 1 (0-5s): LIVE_WHITEBOARD — Progressive Card & Stroke Reveal
// Permanent Rule: ZERO empty pre-rendered boxes sitting blank before content.
// ---------------------------------------------------------------------------
export const LiveWhiteboardScene: React.FC<{ showDebugBadge?: boolean }> = ({
  showDebugBadge = false,
}) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();

  const draw = (startF: number, durF: number) =>
    interpolate(frame, [startF, startF + durF], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });

  const pFrame = draw(4, 24);
  const pWaves = draw(12, 22);
  const pDepthAxis = draw(18, 28);
  const pCurve = draw(44, 38);

  // Progressive Formula Card — appears ONLY at frame 72 right when equation is spoken!
  const eqCardIn = spring({
    frame: Math.max(0, frame - 72),
    fps,
    config: { damping: 18, stiffness: 120 },
  });
  const showEqCard = frame >= 72;
  const pEqStroke = draw(72, 20);
  const pHighlight = draw(88, 22);

  // Bottom-Right Metric — appears ONLY at frame 104 right when abyssal load hits!
  const metricIn = spring({
    frame: Math.max(0, frame - 104),
    fps,
    config: { damping: 16, stiffness: 130 },
  });
  const showMetric = frame >= 104;

  const curveX = interpolate(pCurve, [0, 1], [620, 1240]);
  const curveY = interpolate(pCurve * pCurve, [0, 1], [290, 740]);

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <pattern id="bp-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M 48 0 L 0 0 0 48" fill="none" stroke="rgba(56,189,248,0.10)" strokeWidth="1" />
          </pattern>
          <pattern id="bp-grid-lg" width="240" height="240" patternUnits="userSpaceOnUse">
            <rect width="240" height="240" fill="url(#bp-grid)" />
            <path d="M 240 0 L 0 0 0 240" fill="none" stroke="rgba(56,189,248,0.22)" strokeWidth="1.5" />
          </pattern>
        </defs>
        <rect width={width} height={height} fill="url(#bp-grid-lg)" />

        {/* Schematic Frame Border drawing itself progressively (fill fades in with border) */}
        <rect
          x="140"
          y="130"
          width="1640"
          height="725"
          rx="18"
          fill={`rgba(11, 22, 40, ${(0.55 * pFrame).toFixed(3)})`}
          stroke={C.cyan}
          strokeWidth="3"
          strokeDasharray="4730"
          strokeDashoffset={4730 * (1 - pFrame)}
        />

        {/* Ocean Surface Wave Line */}
        <path
          d="M 210 250 Q 270 225 330 250 T 450 250 T 570 250 T 690 250 T 810 250 T 930 250 T 1050 250 T 1170 250 T 1260 250"
          fill="none"
          stroke={C.cyan}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="1120"
          strokeDashoffset={1120 * (1 - pWaves)}
        />

        {/* Vertical Depth Axis + Progressive Ticks */}
        <line
          x1="280"
          y1="250"
          x2="280"
          y2={250 + 530 * pDepthAxis}
          stroke={C.white}
          strokeWidth="4"
          strokeLinecap="round"
        />
        {[0, 1, 2, 3, 4].map((km) => {
          const tickP = draw(22 + km * 6, 12);
          const ty = 270 + km * 120;
          return (
            <g key={km} opacity={tickP}>
              <line x1="262" y1={ty} x2="298" y2={ty} stroke={C.yellow} strokeWidth="3.5" />
              <text
                x="244"
                y={ty + 7}
                textAnchor="end"
                fill={C.white}
                fontSize="24"
                fontWeight="800"
                fontFamily="JetBrains Mono, monospace"
              >
                {km * 2} KM
              </text>
            </g>
          );
        })}

        {/* Progressive Hydrostatic Pressure Arrows */}
        {[0, 1, 2, 3].map((row) => {
          const ap = draw(34 + row * 7, 16);
          const y = 330 + row * 112;
          const len = (90 + row * 48) * ap;
          return (
            <g key={row}>
              <line
                x1={350}
                y1={y}
                x2={350 + len}
                y2={y}
                stroke={row >= 2 ? C.orange : C.cyan}
                strokeWidth="6"
                strokeLinecap="round"
              />
              {ap > 0.7 && (
                <polygon
                  points={`${350 + len + 18},${y} ${350 + len - 2},${y - 12} ${350 + len - 2},${y + 12}`}
                  fill={row >= 2 ? C.orange : C.cyan}
                />
              )}
            </g>
          );
        })}

        {/* Progressive Pressure Curve */}
        <path
          d="M 620 270 Q 870 325 1040 500 T 1240 740"
          fill="none"
          stroke={C.orange}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray="860"
          strokeDashoffset={860 * (1 - pCurve)}
        />
        {pCurve > 0.03 && pCurve < 0.99 && (
          <circle cx={curveX} cy={curveY} r="11" fill={C.yellow} stroke={C.bg} strokeWidth="3" />
        )}

        {/* Formula Callout Card — ONLY mounts & draws at frame 72 when formula beat starts (ZERO empty pre-rendered box!) */}
        {showEqCard && (
          <g
            opacity={eqCardIn}
            transform={`translate(0, ${interpolate(eqCardIn, [0, 1], [18, 0]).toFixed(1)})`}
          >
            <rect
              x="1280"
              y="225"
              width="440"
              height="258"
              rx="16"
              fill={`rgba(11, 59, 69, ${(0.78 * eqCardIn).toFixed(3)})`}
              stroke={C.yellow}
              strokeWidth="3.5"
              strokeDasharray="1396"
              strokeDashoffset={1396 * (1 - pEqStroke)}
            />
            <rect
              x="1320"
              y="302"
              width={360 * pHighlight}
              height="58"
              rx="8"
              fill="rgba(255, 212, 0, 0.24)"
            />
            <text
              x="1500"
              y="278"
              textAnchor="middle"
              fill={C.cyan}
              fontSize="20"
              fontWeight="800"
              letterSpacing="2"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              HYDROSTATIC PRESSURE LAW
            </text>
            <text
              x="1500"
              y="348"
              textAnchor="middle"
              fill={C.yellow}
              fontSize="56"
              fontWeight="900"
              fontFamily="JetBrains Mono, monospace"
            >
              P = ρ · g · h
            </text>
            <text
              x="1500"
              y="408"
              textAnchor="middle"
              fill={C.white}
              fontSize="22"
              fontWeight="700"
              fontFamily="Inter, sans-serif"
            >
              DENSITY × GRAVITY × DEPTH
            </text>
            <text
              x="1500"
              y="456"
              textAnchor="middle"
              fill={C.orange}
              fontSize="30"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              +100 ATM EVERY 1 KM
            </text>
          </g>
        )}

        {/* Bottom-Right Metric Readout — ONLY mounts when its beat arrives */}
        {showMetric && (
          <g
            opacity={metricIn}
            transform={`translate(0, ${interpolate(metricIn, [0, 1], [16, 0]).toFixed(1)})`}
          >
            <text
              x="1500"
              y="620"
              textAnchor="middle"
              fill={C.orange}
              fontSize="84"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              800 ATM
            </text>
            <text
              x="1500"
              y="664"
              textAnchor="middle"
              fill={C.white}
              fontSize="24"
              fontWeight="800"
              letterSpacing="2"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              ABYSSAL CRUSHING LOAD
            </text>
          </g>
        )}
      </svg>

      <ModuleBadge
        moduleName="LIVE_WHITEBOARD"
        subtitle="Progressive Blueprint Stroke Engine"
        showDebugBadge={showDebugBadge}
      />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// SCENE 2 (5-10s): CONCEPT_3D — Real 3D Camera Orbit Concept Stage
// ---------------------------------------------------------------------------
interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function project3D(
  pt: Vec3,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov = 950,
  camDist = 6.2
) {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x1 = pt.x * cosY - pt.z * sinY;
  const z1 = pt.x * sinY + pt.z * cosY;

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const y2 = pt.y * cosP - z1 * sinP;
  const z2 = pt.y * sinP + z1 * cosP;

  const depth = camDist + z2;
  const scale = fov / Math.max(0.8, depth);
  return { x: cx + x1 * scale, y: cy - y2 * scale, z: z2, scale };
}

export const Concept3DScene: React.FC<{ showDebugBadge?: boolean }> = ({
  showDebugBadge = false,
}) => {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames, fps } = useVideoConfig();
  const t = frame / durationInFrames;

  const yaw = interpolate(t, [0, 1], [0.2, 2.55]);
  const pitch = 0.34 + Math.sin(t * Math.PI * 2) * 0.14;
  const cx = width * 0.5;
  const cy = height * 0.46;

  const gridLines: { p0: ReturnType<typeof project3D>; p1: ReturnType<typeof project3D> }[] = [];
  for (let i = -4; i <= 4; i++) {
    gridLines.push({
      p0: project3D({ x: i * 0.85, y: -2.05, z: -3.4 }, yaw, pitch, cx, cy),
      p1: project3D({ x: i * 0.85, y: -2.05, z: 3.4 }, yaw, pitch, cx, cy),
    });
    gridLines.push({
      p0: project3D({ x: -3.4, y: -2.05, z: i * 0.85 }, yaw, pitch, cx, cy),
      p1: project3D({ x: 3.4, y: -2.05, z: i * 0.85 }, yaw, pitch, cx, cy),
    });
  }

  const rings: { d: string; stroke: string; width: number; opacity: number }[] = [];
  const makeRingPath = (pts: Vec3[]) =>
    pts
      .map((p, idx) => {
        const pr = project3D(p, yaw, pitch, cx, cy);
        return `${idx === 0 ? "M" : "L"} ${pr.x.toFixed(1)} ${pr.y.toFixed(1)}`;
      })
      .join(" ") + " Z";

  for (const latDeg of [-55, -28, 0, 28, 55]) {
    const lat = (latDeg * Math.PI) / 180;
    const r = Math.cos(lat) * 1.55;
    const y = Math.sin(lat) * 1.55;
    const pts: Vec3[] = [];
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      pts.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r });
    }
    rings.push({
      d: makeRingPath(pts),
      stroke: latDeg === 0 ? C.yellow : C.cyan,
      width: latDeg === 0 ? 4.5 : 2.6,
      opacity: latDeg === 0 ? 0.95 : 0.72,
    });
  }

  for (let m = 0; m < 8; m++) {
    const lon = (m / 8) * Math.PI;
    const pts: Vec3[] = [];
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      pts.push({
        x: Math.cos(a) * Math.cos(lon) * 1.55,
        y: Math.sin(a) * 1.55,
        z: Math.cos(a) * Math.sin(lon) * 1.55,
      });
    }
    rings.push({ d: makeRingPath(pts), stroke: C.cyan, width: 2.2, opacity: 0.55 });
  }

  const armorSpin = t * Math.PI * 1.5;
  const armorPts: Vec3[] = [];
  for (let k = 0; k < 60; k++) {
    const a = (k / 60) * Math.PI * 2 + armorSpin;
    armorPts.push({
      x: Math.cos(a) * 2.25,
      y: Math.sin(a * 2) * 0.12,
      z: Math.sin(a) * 2.25,
    });
  }
  rings.push({ d: makeRingPath(armorPts), stroke: C.orange, width: 4.0, opacity: 0.88 });

  const particles = Array.from({ length: 36 }, (_, i) => {
    const theta = (i * 137.5 * Math.PI) / 180;
    const phi = Math.acos(1 - (2 * (i + 0.5)) / 36);
    const phase = (t * 2.2 + i * 0.17) % 1.0;
    const dist = interpolate(phase, [0, 1], [3.2, 1.58]);
    const p3 = {
      x: Math.sin(phi) * Math.cos(theta) * dist,
      y: Math.cos(phi) * dist,
      z: Math.sin(phi) * Math.sin(theta) * dist,
    };
    const pr = project3D(p3, yaw, pitch, cx, cy);
    return { ...pr, alpha: Math.sin(phase * Math.PI) };
  }).sort((a, b) => b.z - a.z);

  const calloutHull = project3D({ x: 1.75, y: 0.95, z: 0.4 }, yaw, pitch, cx, cy);
  const calloutRing = project3D({ x: -2.2, y: -0.25, z: 0.6 }, yaw, pitch, cx, cy);
  const corePr = project3D({ x: 0, y: 0, z: 0 }, yaw, pitch, cx, cy);

  // Progressive callout reveals (only appear when each part is narrated!)
  const hullCalloutIn = spring({
    frame: Math.max(0, frame - 14),
    fps,
    config: { damping: 18, stiffness: 120 },
  });
  const ringCalloutIn = spring({
    frame: Math.max(0, frame - 42),
    fps,
    config: { damping: 18, stiffness: 120 },
  });

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 45%, #0D2438 0%, ${C.bg} 72%)`,
      }}
    >
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <radialGradient id="core-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={C.yellow} stopOpacity="0.95" />
            <stop offset="45%" stopColor={C.cyan} stopOpacity="0.55" />
            <stop offset="100%" stopColor={C.cyan} stopOpacity="0" />
          </radialGradient>
        </defs>

        {gridLines.map((gl, idx) => (
          <line
            key={idx}
            x1={gl.p0.x}
            y1={gl.p0.y}
            x2={gl.p1.x}
            y2={gl.p1.y}
            stroke="rgba(56,189,248,0.18)"
            strokeWidth="1.5"
          />
        ))}

        <circle cx={corePr.x} cy={corePr.y} r={115} fill="url(#core-glow)" />
        <circle cx={corePr.x} cy={corePr.y} r={34} fill={C.white} opacity={0.92} />

        {rings.map((rg, idx) => (
          <path
            key={idx}
            d={rg.d}
            fill="none"
            stroke={rg.stroke}
            strokeWidth={rg.width}
            opacity={rg.opacity}
          />
        ))}

        {particles.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r={Math.max(2.5, pt.scale * 0.045)}
            fill={idx % 3 === 0 ? C.orange : C.yellow}
            opacity={pt.alpha * 0.9}
          />
        ))}

        {frame >= 14 && (
          <g opacity={hullCalloutIn}>
            <line
              x1={calloutHull.x}
              y1={calloutHull.y}
              x2={1450}
              y2={250}
              stroke={C.cyan}
              strokeWidth="2.5"
            />
            <circle cx={calloutHull.x} cy={calloutHull.y} r="7" fill={C.yellow} />
            <rect
              x="1450"
              y="214"
              width="375"
              height="72"
              rx="10"
              fill="rgba(11,59,69,0.9)"
              stroke={C.cyan}
              strokeWidth="2"
            />
            <text
              x="1472"
              y="246"
              fill={C.yellow}
              fontSize="22"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              TITANIUM PRESSURE SHELL
            </text>
            <text
              x="1472"
              y="272"
              fill={C.white}
              fontSize="16"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              SPHERICAL COMPRESSION HULL
            </text>
          </g>
        )}

        {frame >= 42 && (
          <g opacity={ringCalloutIn}>
            <line
              x1={calloutRing.x}
              y1={calloutRing.y}
              x2={420}
              y2={580}
              stroke={C.orange}
              strokeWidth="2.5"
            />
            <circle cx={calloutRing.x} cy={calloutRing.y} r="7" fill={C.orange} />
            <rect
              x="80"
              y="545"
              width="340"
              height="72"
              rx="10"
              fill="rgba(11,59,69,0.9)"
              stroke={C.orange}
              strokeWidth="2"
            />
            <text
              x="102"
              y="577"
              fill={C.orange}
              fontSize="22"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              800 ATM FORCE RING
            </text>
            <text
              x="102"
              y="603"
              fill={C.white}
              fontSize="16"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              RADIAL LOAD DISTRIBUTION
            </text>
          </g>
        )}
      </svg>

      <ModuleBadge
        moduleName="CONCEPT_3D"
        subtitle="3D Engineering Orbit · GLB-Ready Stage"
        showDebugBadge={showDebugBadge}
      />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// SCENE 3 (10-15s): EXPLAINER_MAP — Physically Accurate Ocean Waypoint Routes
// Permanent Rule: Maritime/subsea routes NEVER cut across dry continents!
// ---------------------------------------------------------------------------
const countriesGeo = topojson.feature(
  worldAtlas as any,
  (worldAtlas as any).objects.countries
) as any;

/**
 * Build a smooth screen-space SVG cubic spline through physically accurate
 * geographic waypoints (projected through d3-geo so routes follow real oceans,
 * straits, and canals instead of straight lines over dry land).
 */
export function buildOceanRoutePath(
  waypointsLonLat: [number, number][],
  projection: d3Geo.GeoProjection
): { pathD: string; approxLength: number } {
  const pts: [number, number][] = [];
  for (const coord of waypointsLonLat) {
    const xy = projection(coord);
    if (xy && Number.isFinite(xy[0]) && Number.isFinite(xy[1])) {
      pts.push([xy[0], xy[1]]);
    }
  }
  if (pts.length < 2) return { pathD: "", approxLength: 0 };

  // Catmull-Rom -> Cubic Bezier for smooth oceanic curves passing through every strait waypoint
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  let totalLen = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    totalLen += Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * 1.06;
  }
  return { pathD: d, approxLength: Math.max(100, totalLen) };
}

/**
 * Physically accurate subsea fiber route:
 * New York -> North Atlantic -> Cornwall/London -> Bay of Biscay -> Off Portugal ->
 * Strait of Gibraltar -> Mediterranean -> Suez Canal -> Red Sea -> Bab el-Mandeb ->
 * Gulf of Aden -> Arabian Sea -> South of Sri Lanka -> Andaman Sea ->
 * Strait of Malacca -> Singapore -> South China Sea -> Luzon Strait ->
 * Philippine Sea -> Tokyo Bay. (ZERO continental overland shortcuts!)
 */
export const SUBSEA_CORRIDOR_WAYPOINTS: [number, number][] = [
  [-73.9, 40.5],  // New York (Atlantic landing)
  [-54.0, 41.5],  // Western North Atlantic
  [-30.0, 46.8],  // Mid-Atlantic Ridge
  [-11.5, 49.4],  // Celtic Sea
  [-4.6, 50.8],   // Cornwall / UK Cable Landing (Bude)
  [-8.6, 45.2],   // Bay of Biscay (West of Iberia)
  [-10.4, 38.6],  // Off Lisbon (Atlantic)
  [-7.2, 36.1],   // Gulf of Cadiz
  [-5.6, 35.95],  // Strait of Gibraltar
  [2.5, 37.6],    // Western Mediterranean
  [12.6, 36.4],   // Strait of Sicily
  [23.5, 34.2],   // South of Crete (Eastern Med)
  [32.3, 31.3],   // Port Said (Suez North)
  [33.8, 27.6],   // Gulf of Suez / North Red Sea
  [38.5, 20.5],   // Central Red Sea
  [43.3, 12.6],   // Bab el-Mandeb Strait
  [50.5, 13.0],   // Gulf of Aden
  [64.0, 12.2],   // Arabian Sea
  [76.0, 6.2],    // South of India
  [81.5, 5.2],    // South of Sri Lanka (Indian Ocean)
  [94.5, 6.4],    // Andaman Sea entrance
  [99.4, 4.4],    // Strait of Malacca North
  [103.8, 1.25],  // Singapore Landing
  [108.5, 6.5],   // Southern South China Sea
  [115.5, 14.5],  // Central South China Sea
  [121.8, 20.4],  // Luzon Strait
  [131.0, 27.2],  // Philippine Sea
  [139.8, 35.4],  // Tokyo Bay Landing
];

export const ExplainerMapScene: React.FC<{ showDebugBadge?: boolean }> = ({
  showDebugBadge = false,
}) => {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames, fps } = useVideoConfig();
  const t = frame / durationInFrames;

  const mapScale = interpolate(t, [0, 1], [320, 410]);
  const centerLon = interpolate(t, [0, 1], [15, 42]);
  const centerLat = interpolate(t, [0, 1], [24, 20]);

  const projection = d3Geo
    .geoNaturalEarth1()
    .scale(mapScale)
    .center([centerLon, centerLat])
    .translate([width * 0.5, height * 0.52]);

  const pathGen = d3Geo.geoPath().projection(projection);
  const { pathD: routePath, approxLength } = buildOceanRoutePath(
    SUBSEA_CORRIDOR_WAYPOINTS,
    projection
  );
  const dashTotal = Math.ceil(approxLength * 1.15);
  const routeProgress = interpolate(t, [0.04, 0.86], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const pins = [
    { name: "NEW YORK", coord: [-73.9, 40.5] as [number, number], appear: 0.04, dy: -46 },
    { name: "UK LANDING", coord: [-4.6, 50.8] as [number, number], appear: 0.22, dy: -46 },
    { name: "SUEZ", coord: [32.3, 31.3] as [number, number], appear: 0.44, dy: -46 },
    { name: "SINGAPORE", coord: [103.8, 1.25] as [number, number], appear: 0.66, dy: 22 },
    { name: "TOKYO", coord: [139.8, 35.4] as [number, number], appear: 0.80, dy: -46 },
  ];

  // Upper-Right Stat Card — ONLY mounts at frame 52 when "99%" is narrated
  const statIn = spring({
    frame: Math.max(0, frame - 52),
    fps,
    config: { damping: 18, stiffness: 125 },
  });

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(ellipse at 50% 50%, #0A2536 0%, ${C.bg} 78%)`,
      }}
    >
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <g>
          {countriesGeo.features.map((feat: any, idx: number) => (
            <path
              key={idx}
              d={pathGen(feat) || ""}
              fill="#102937"
              stroke="rgba(56,189,248,0.34)"
              strokeWidth="1.2"
            />
          ))}
        </g>

        {/* Glowing Physically Accurate Ocean Subsea Corridor */}
        <path
          d={routePath}
          fill="none"
          stroke={C.yellow}
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.26}
          strokeDasharray={dashTotal}
          strokeDashoffset={dashTotal * (1 - routeProgress)}
        />
        <path
          d={routePath}
          fill="none"
          stroke={C.yellow}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={dashTotal}
          strokeDashoffset={dashTotal * (1 - routeProgress)}
        />

        {/* Animated Pulsing Location Pins */}
        {pins.map((pin) => {
          const xy = projection(pin.coord);
          if (!xy) return null;
          const pAlpha = interpolate(t, [pin.appear, pin.appear + 0.1], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          if (pAlpha <= 0.01) return null;
          const pulse = 11 + Math.sin(frame * 0.22) * 4;
          const labelW = Math.max(104, pin.name.length * 11.5 + 24);
          return (
            <g key={pin.name} opacity={pAlpha}>
              <circle
                cx={xy[0]}
                cy={xy[1]}
                r={pulse}
                fill="none"
                stroke={C.orange}
                strokeWidth="3"
                opacity={0.7}
              />
              <circle cx={xy[0]} cy={xy[1]} r="7" fill={C.orange} stroke={C.white} strokeWidth="2" />
              <rect
                x={xy[0] - labelW / 2}
                y={xy[1] + pin.dy}
                width={labelW}
                height="28"
                rx="6"
                fill="rgba(7, 11, 20, 0.90)"
                stroke={C.cyan}
                strokeWidth="1.8"
              />
              <text
                x={xy[0]}
                y={xy[1] + pin.dy + 19}
                textAnchor="middle"
                fill={C.white}
                fontSize="14"
                fontWeight="900"
                fontFamily="Montserrat, Inter, sans-serif"
              >
                {pin.name}
              </text>
            </g>
          );
        })}

        {/* Progressive Stat Highlight — mounts ONLY when beat arrives */}
        {frame >= 52 && (
          <g
            opacity={statIn}
            transform={`translate(0, ${interpolate(statIn, [0, 1], [-14, 0]).toFixed(1)})`}
          >
            <rect
              x="1440"
              y="46"
              width="420"
              height="118"
              rx="14"
              fill="rgba(7, 11, 20, 0.88)"
              stroke={C.orange}
              strokeWidth="2.5"
            />
            <text
              x="1650"
              y="112"
              textAnchor="middle"
              fill={C.orange}
              fontSize="62"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              99% DATA
            </text>
            <text
              x="1650"
              y="146"
              textAnchor="middle"
              fill={C.white}
              fontSize="18"
              fontWeight="800"
              letterSpacing="2"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              SUBSEA FIBER BACKBONE
            </text>
          </g>
        )}
      </svg>

      <ModuleBadge
        moduleName="EXPLAINER_MAP"
        subtitle="d3-geo Animated Subsea Trajectory"
        showDebugBadge={showDebugBadge}
      />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Origin Loop Kinetic Captions — Guaranteed Word Spacing & Unbreakable Metrics
// ---------------------------------------------------------------------------
export const OriginLoopCaptions: React.FC<{ words: WordCaption[] }> = ({ words }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;

  // Build 4-word pages respecting sentence breaks (merged tokens like "99%" stay unbreakable)
  const pages: { words: WordCaption[]; startMs: number; endMs: number }[] = [];
  let cur: WordCaption[] = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= 4 || w.pageBreakAfter) {
      pages.push({ words: cur, startMs: cur[0].startMs, endMs: cur[cur.length - 1].endMs });
      cur = [];
    }
  }
  if (cur.length) {
    pages.push({ words: cur, startMs: cur[0].startMs, endMs: cur[cur.length - 1].endMs });
  }

  const activePage = pages.find((p) => currentMs >= p.startMs - 80 && currentMs <= p.endMs + 220);
  if (!activePage) return null;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: 56,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "inline-flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "baseline",
          columnGap: 22,
          rowGap: 8,
          backgroundColor: "rgba(7, 11, 20, 0.86)",
          border: `2px solid ${C.teal}`,
          borderRadius: 14,
          padding: "14px 36px",
          boxShadow: "0 10px 30px rgba(0,0,0,0.65)",
          maxWidth: "86%",
        }}
      >
        {activePage.words.map((w, idx) => {
          const isActive = currentMs >= w.startMs && currentMs <= w.endMs + 60;
          const bare = w.word.replace(/^[^a-zA-Z0-9\$€£¥]+|[^a-zA-Z0-9%°]+$/g, "");
          const isMetric = METRIC_PATTERN.test(bare);
          const color = isMetric ? C.orange : isActive ? C.yellow : C.white;
          return (
            <span
              key={`${w.startMs}-${idx}`}
              style={{
                display: "inline-block",
                whiteSpace: "nowrap",
                fontFamily: "Montserrat, Inter, system-ui, sans-serif",
                fontSize: 44,
                fontWeight: 900,
                textTransform: "uppercase",
                letterSpacing: "0.03em",
                color,
                transform: isActive ? "scale(1.04)" : "scale(1.0)",
                textShadow: "0 4px 10px rgba(0,0,0,0.92)",
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Master 15-Second Verification Composition
// ---------------------------------------------------------------------------
const OriginLoopVerify15s: React.FC<VerifyProps> = ({
  captions,
  showDebugBadge = false,
}) => {
  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <Sequence from={0} durationInFrames={150}>
        <LiveWhiteboardScene showDebugBadge={showDebugBadge} />
      </Sequence>
      <Sequence from={150} durationInFrames={150}>
        <Concept3DScene showDebugBadge={showDebugBadge} />
      </Sequence>
      <Sequence from={300} durationInFrames={150}>
        <ExplainerMapScene showDebugBadge={showDebugBadge} />
      </Sequence>
      <OriginLoopCaptions words={captions} />
    </AbsoluteFill>
  );
};

const Root: React.FC = () => (
  <Composition
    id="OriginLoopVerify15s"
    component={OriginLoopVerify15s}
    durationInFrames={450}
    fps={30}
    width={1920}
    height={1080}
    defaultProps={{ captions: [], showDebugBadge: false }}
  />
);

registerRoot(Root);
