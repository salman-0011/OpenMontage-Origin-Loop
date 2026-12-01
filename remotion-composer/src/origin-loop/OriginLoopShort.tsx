import React from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

// ============================================================================
// Origin Loop (@OriginLoop) — 9/10 Signature Visual System
// ============================================================================
// Design Law:
//   - ZERO hand-coded raw-SVG stick-figure diagrams.
//   - ZERO empty dark-blue/black void slides.
//   - Every scene lives in ONE unified dark-cinema world:
//       1. FLOW_CLIP     : Photorealistic Veo / Omni video clip + cinema grade + callouts
//       2. NANO_CUTAWAY  : High-detail Nano Banana 3D/isometric cutaway still + 2.5D motion +
//                          word-synced spotlight rings, metric badges & animated force vectors
//       3. SATELLITE_MAP : Dark satellite/topographic terrain image in 3D perspective +
//                          animated glowing route path + pulsing radar pins
//       4. CINEMA_STAT   : Blurred atmospheric cinema backdrop (never blank black!) +
//                          punchy animated kinetic counter + accent beam
// ============================================================================

export const OL_COLORS = {
  bg: "#070B14",
  panel: "rgba(9, 17, 32, 0.88)",
  white: "#FFFFFF",
  yellow: "#FFD400",
  orange: "#FF7A00",
  cyan: "#38BDF8",
  crimson: "#E63946",
  green: "#22C55E",
  muted: "#CBD5E1",
} as const;

export type AccentKey = "yellow" | "orange" | "cyan" | "crimson" | "green";

const ACCENT_MAP: Record<AccentKey, string> = {
  yellow: OL_COLORS.yellow,
  orange: OL_COLORS.orange,
  cyan: OL_COLORS.cyan,
  crimson: OL_COLORS.crimson,
  green: OL_COLORS.green,
};

export interface WordCaption {
  word: string;
  startMs: number;
  endMs: number;
  pageBreakAfter?: boolean;
}

export interface CalloutPin {
  /** Horizontal position as percentage of frame width (10..88) */
  xPct: number;
  /** Vertical position as percentage of frame height (18..72) */
  yPct: number;
  label: string;
  sublabel?: string;
  /** Frame offset within the scene (anchored via word_triggers) */
  appearFrame?: number;
  accent?: AccentKey;
  /** Optional card offset direction so callout never collides with subject */
  cardSide?: "right" | "left" | "top" | "bottom";
}

export interface ForceArrow {
  fromXPct: number;
  fromYPct: number;
  toXPct: number;
  toYPct: number;
  label?: string;
  appearFrame?: number;
  accent?: AccentKey;
}

export interface MapPin {
  xPct: number;
  yPct: number;
  label: string;
  appearFrame?: number;
  accent?: AccentKey;
}

export type CameraMotionPreset =
  | "zoom_in"
  | "zoom_out"
  | "pan_left"
  | "pan_right"
  | "focus_push";

export interface OriginLoopScene {
  sceneId: string;
  mode: "FLOW_CLIP" | "NANO_CUTAWAY" | "SATELLITE_MAP" | "CINEMA_STAT";
  /** Duration in frames (30 FPS) */
  durationInFrames: number;
  /** Path relative to remotion-composer/public/ (MP4 for FLOW_CLIP, PNG/JPG for others) */
  src: string;
  /** Optional subtle top-left glassmorphic badge (auto-hides <= 3.8s) */
  kicker?: string;
  headline?: string;
  accent?: AccentKey;
  camera?: CameraMotionPreset;
  /** Word-synced glowing focus callouts overlaid over footage/cutaway */
  callouts?: CalloutPin[];
  /** Animated force/flow/pressure vectors overlaid on NANO_CUTAWAY */
  arrows?: ForceArrow[];
  /** SATELLITE_MAP trajectory points in % coordinates */
  routePoints?: Array<{ xPct: number; yPct: number }>;
  pins?: MapPin[];
  /** CINEMA_STAT animated counter fields */
  statValue?: number;
  statPrefix?: string;
  statSuffix?: string;
  statDecimals?: number;
  statSubtext?: string;
}

export type OriginLoopShortProps = {
  title: string;
  scenes: OriginLoopScene[];
  captions?: WordCaption[];
  /** Optional path to master audio track relative to remotion-composer/public/ */
  audioSrc?: string;
  /** Optional technical emphasis terms highlighted in cyan in captions */
  techWords?: string[];
  /** Subtle warm flash transition on scene cuts */
  enableCutFlash?: boolean;
};

// ---------------------------------------------------------------------------
// Shared Cinema Polish Overlays (Vignette, Subtle Sheen, Cut Flash)
// ---------------------------------------------------------------------------

const CinemaAtmosphere: React.FC<{ isVertical: boolean; cutFlash?: boolean }> = ({
  isVertical,
  cutFlash = true,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const t = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const sheenPos = interpolate(t, [0, 1], [-28, 128]);
  const flashOpacity = cutFlash
    ? interpolate(frame, [0, 4], [0.16, 0], { extrapolateRight: "clamp" })
    : 0;

  return (
    <>
      {/* Balanced cinema vignette (protects top HUD & bottom mobile captions) */}
      <AbsoluteFill
        style={{
          background: isVertical
            ? "linear-gradient(180deg, rgba(7,11,20,0.62) 0%, rgba(7,11,20,0.04) 22%, rgba(7,11,20,0.06) 60%, rgba(7,11,20,0.84) 100%)"
            : "radial-gradient(ellipse at 50% 45%, rgba(7,11,20,0.0) 45%, rgba(7,11,20,0.72) 100%)",
          pointerEvents: "none",
        }}
      />
      {/* Subtle warm-gold anamorphic light sweep */}
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: `${sheenPos}%`,
          width: "22%",
          background:
            "linear-gradient(90deg, rgba(255,212,0,0) 0%, rgba(255,212,0,0.055) 50%, rgba(255,212,0,0) 100%)",
          transform: "skewX(-14deg)",
          pointerEvents: "none",
        }}
      />
      {/* Crisp micro-flash on scene cut for rhythmic momentum */}
      {flashOpacity > 0.005 && (
        <AbsoluteFill
          style={{
            backgroundColor: `rgba(255, 240, 200, ${flashOpacity.toFixed(3)})`,
            pointerEvents: "none",
          }}
        />
      )}
    </>
  );
};

// ---------------------------------------------------------------------------
// Glassmorphic Top-Left Spec Stamp (Auto-hides <= 3.8s, Safe-Zone Locked)
// ---------------------------------------------------------------------------

const SpecTagHUD: React.FC<{
  kicker?: string;
  headline?: string;
  accent?: AccentKey;
}> = ({ kicker, headline, accent = "yellow" }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  if (!kicker && !headline) return null;

  const isVertical = height > width;
  const maxFrames = Math.round(3.8 * fps);
  const enter = spring({ frame, fps, config: { damping: 18, stiffness: 180 } });
  const exit = interpolate(frame, [maxFrames - 10, maxFrames], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const opacity = enter * exit;
  if (opacity <= 0.01) return null;

  const col = ACCENT_MAP[accent];
  const slideX = interpolate(enter, [0, 1], [-24, 0]);

  return (
    <div
      style={{
        position: "absolute",
        top: isVertical ? 235 : 54,
        left: isVertical ? 56 : 64,
        maxWidth: isVertical ? 760 : 620,
        opacity,
        transform: `translateX(${slideX.toFixed(1)}px)`,
        backgroundColor: "rgba(7, 11, 20, 0.78)",
        backdropFilter: "blur(10px)",
        borderLeft: `4px solid ${col}`,
        borderTop: "1px solid rgba(255,255,255,0.12)",
        borderRight: "1px solid rgba(255,255,255,0.08)",
        borderBottom: "1px solid rgba(255,255,255,0.08)",
        borderRadius: "0 12px 12px 0",
        padding: isVertical ? "14px 20px" : "12px 18px",
        boxShadow: "0 14px 36px rgba(0,0,0,0.5)",
      }}
    >
      {kicker && (
        <div
          style={{
            fontFamily: "JetBrains Mono, monospace",
            fontSize: isVertical ? 18 : 15,
            fontWeight: 800,
            letterSpacing: "0.1em",
            color: col,
            textTransform: "uppercase",
            marginBottom: headline ? 4 : 0,
          }}
        >
          {kicker}
        </div>
      )}
      {headline && (
        <div
          style={{
            fontFamily: "Montserrat, Inter, sans-serif",
            fontSize: isVertical ? 30 : 26,
            fontWeight: 900,
            color: OL_COLORS.white,
            lineHeight: 1.15,
            letterSpacing: "-0.01em",
          }}
        >
          {headline}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Word-Synced Glowing Callout Rings & Animated Force Arrows (Over Rich Art!)
// ---------------------------------------------------------------------------

const CalloutLayer: React.FC<{
  callouts?: CalloutPin[];
  arrows?: ForceArrow[];
}> = ({ callouts = [], arrows = [] }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();

  if (!callouts.length && !arrows.length) return null;

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <filter id="ol-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Animated glowing directional force/flow arrows */}
        {arrows.map((ar, idx) => {
          const start = ar.appearFrame ?? 8;
          if (frame < start) return null;
          const prog = interpolate(frame, [start, start + 18], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          const x1 = (ar.fromXPct / 100) * width;
          const y1 = (ar.fromYPct / 100) * height;
          const x2 = x1 + ((ar.toXPct / 100) * width - x1) * prog;
          const y2 = y1 + ((ar.toYPct / 100) * height - y1) * prog;
          const col = ACCENT_MAP[ar.accent ?? "cyan"];
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const headLen = 20;
          const hx1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
          const hy1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
          const hx2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
          const hy2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
          const dashOff = -(frame - start) * 3.5;

          return (
            <g key={`ar-${idx}`} filter="url(#ol-glow)" opacity={Math.min(1, prog * 1.4)}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={col}
                strokeWidth={5.5}
                strokeDasharray="16 10"
                strokeDashoffset={dashOff}
                strokeLinecap="round"
              />
              {prog > 0.35 && (
                <polyline
                  points={`${hx1},${hy1} ${x2},${y2} ${hx2},${hy2}`}
                  fill="none"
                  stroke={col}
                  strokeWidth={5.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {ar.label && prog > 0.65 && (
                <g>
                  <rect
                    x={(x1 + x2) / 2 - 90}
                    y={(y1 + y2) / 2 - 38}
                    width={180}
                    height={32}
                    rx={8}
                    fill="rgba(7,11,20,0.88)"
                    stroke={col}
                    strokeWidth={2}
                  />
                  <text
                    x={(x1 + x2) / 2}
                    y={(y1 + y2) / 2 - 17}
                    textAnchor="middle"
                    fill={col}
                    fontFamily="JetBrains Mono, monospace"
                    fontSize={16}
                    fontWeight={800}
                  >
                    {ar.label}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Pulsing spotlight rings + leader lines */}
        {callouts.map((c, idx) => {
          const start = c.appearFrame ?? 10;
          if (frame < start) return null;
          const p = spring({
            frame: frame - start,
            fps,
            config: { damping: 14, stiffness: 160 },
          });
          const cx = (c.xPct / 100) * width;
          const cy = (c.yPct / 100) * height;
          const col = ACCENT_MAP[c.accent ?? "yellow"];
          const pulse = 32 + 5 * Math.sin((frame - start) * 0.22);

          return (
            <g key={`ring-${idx}`} opacity={p}>
              <circle
                cx={cx}
                cy={cy}
                r={pulse}
                fill="none"
                stroke={col}
                strokeWidth={3.5}
                opacity={0.45}
              />
              <circle
                cx={cx}
                cy={cy}
                r={18 * p}
                fill="rgba(7,11,20,0.35)"
                stroke={col}
                strokeWidth={4}
                filter="url(#ol-glow)"
              />
              <circle cx={cx} cy={cy} r={5} fill={col} />
            </g>
          );
        })}
      </svg>

      {/* Crisp Glassmorphic Callout Labels */}
      {callouts.map((c, idx) => {
        const start = c.appearFrame ?? 10;
        if (frame < start) return null;
        const p = spring({
          frame: frame - start,
          fps,
          config: { damping: 16, stiffness: 170 },
        });
        const cx = (c.xPct / 100) * width;
        const cy = (c.yPct / 100) * height;
        const col = ACCENT_MAP[c.accent ?? "yellow"];
        const side = c.cardSide ?? (c.xPct > 55 ? "left" : "right");
        const offsetX = side === "left" ? -285 : side === "right" ? 42 : -125;
        const offsetY = side === "top" ? -115 : side === "bottom" ? 46 : -34;

        return (
          <div
            key={`lbl-${idx}`}
            style={{
              position: "absolute",
              left: Math.max(40, Math.min(width - 300, cx + offsetX)),
              top: Math.max(180, Math.min(height - 520, cy + offsetY)),
              width: 245,
              opacity: p,
              transform: `scale(${interpolate(p, [0, 1], [0.88, 1]).toFixed(3)})`,
              backgroundColor: OL_COLORS.panel,
              backdropFilter: "blur(10px)",
              border: `2px solid ${col}`,
              borderRadius: 12,
              padding: "10px 14px",
              boxShadow: "0 14px 30px rgba(0,0,0,0.65)",
            }}
          >
            <div
              style={{
                fontFamily: "Montserrat, Inter, sans-serif",
                fontSize: 22,
                fontWeight: 900,
                color: col,
                lineHeight: 1.15,
              }}
            >
              {c.label}
            </div>
            {c.sublabel && (
              <div
                style={{
                  fontFamily: "JetBrains Mono, monospace",
                  fontSize: 14,
                  fontWeight: 700,
                  color: OL_COLORS.white,
                  marginTop: 4,
                  lineHeight: 1.25,
                }}
              >
                {c.sublabel}
              </div>
            )}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 1. FLOW_CLIP — Full-Bleed Cinema Motion Video + Subtle Cut-In Energy
// ---------------------------------------------------------------------------

const FlowClipStage: React.FC<{ scene: OriginLoopScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, width, height } = useVideoConfig();
  const isVertical = height > width;
  const punch = interpolate(frame, [0, Math.min(18, durationInFrames)], [1.055, 1.0], {
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ backgroundColor: OL_COLORS.bg, overflow: "hidden" }}>
      <OffthreadVideo
        src={staticFile(scene.src)}
        muted
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `scale(${punch.toFixed(4)})`,
        }}
      />
      <CinemaAtmosphere isVertical={isVertical} />
      <CalloutLayer callouts={scene.callouts} arrows={scene.arrows} />
      <SpecTagHUD kicker={scene.kicker} headline={scene.headline} accent={scene.accent} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 2. NANO_CUTAWAY — High-Detail Illustrated Cutaway + 2.5D Motion + Vectors
// ---------------------------------------------------------------------------

const NanoCutawayStage: React.FC<{ scene: OriginLoopScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, width, height } = useVideoConfig();
  const isVertical = height > width;

  const t = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const eased = 1 - Math.pow(1 - t, 1.85);
  const preset = scene.camera ?? "zoom_in";

  let scale = 1.08;
  let tx = 0;
  let ty = 0;
  if (preset === "zoom_in") {
    scale = interpolate(eased, [0, 1], [1.02, 1.13]);
  } else if (preset === "zoom_out") {
    scale = interpolate(eased, [0, 1], [1.15, 1.03]);
  } else if (preset === "pan_right") {
    scale = 1.12;
    tx = interpolate(eased, [0, 1], [-36, 36]);
  } else if (preset === "pan_left") {
    scale = 1.12;
    tx = interpolate(eased, [0, 1], [36, -36]);
  } else if (preset === "focus_push") {
    scale = interpolate(eased, [0, 1], [1.04, 1.18]);
    ty = interpolate(eased, [0, 1], [16, -24]);
  }

  return (
    <AbsoluteFill style={{ backgroundColor: OL_COLORS.bg, overflow: "hidden" }}>
      <Img
        src={staticFile(scene.src)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`,
          transformOrigin: "50% 48%",
        }}
      />
      <CinemaAtmosphere isVertical={isVertical} />
      <CalloutLayer callouts={scene.callouts} arrows={scene.arrows} />
      <SpecTagHUD kicker={scene.kicker} headline={scene.headline} accent={scene.accent} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 3. SATELLITE_MAP — 3D-Tilted Real Terrain Backdrop + Glowing Route & Pins
// ---------------------------------------------------------------------------

const SatelliteMapStage: React.FC<{ scene: OriginLoopScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps, width, height } = useVideoConfig();
  const isVertical = height > width;
  const t = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const tilt = interpolate(t, [0, 1], [22, 14]);
  const scale = interpolate(t, [0, 1], [1.16, 1.26]);
  const panY = interpolate(t, [0, 1], [24, -24]);
  const routeDraw = interpolate(frame, [8, Math.max(24, durationInFrames - 12)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const col = ACCENT_MAP[scene.accent ?? "yellow"];

  const pts = scene.routePoints ?? [];
  const pathD =
    pts.length >= 2
      ? pts
          .map((pt, i) => `${i === 0 ? "M" : "L"} ${((pt.xPct / 100) * width).toFixed(1)} ${((pt.yPct / 100) * height).toFixed(1)}`)
          .join(" ")
      : "";

  return (
    <AbsoluteFill style={{ backgroundColor: OL_COLORS.bg, overflow: "hidden", perspective: 1200 }}>
      <AbsoluteFill
        style={{
          transform: `rotateX(${tilt.toFixed(2)}deg) translateY(${panY.toFixed(1)}px) scale(${scale.toFixed(4)})`,
          transformOrigin: "50% 52%",
        }}
      >
        <Img
          src={staticFile(scene.src)}
          style={{ width: "100%", height: "100%", objectFit: "cover", filter: "brightness(0.84) contrast(1.12)" }}
        />

        <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
          <defs>
            <filter id="map-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="6" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {pathD && (
            <path
              d={pathD}
              fill="none"
              stroke={col}
              strokeWidth={7}
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={100}
              strokeDasharray={100}
              strokeDashoffset={(1 - routeDraw) * 100}
              filter="url(#map-glow)"
            />
          )}

          {(scene.pins ?? []).map((pin, idx) => {
            const start = pin.appearFrame ?? idx * 14 + 6;
            if (frame < start) return null;
            const p = spring({ frame: frame - start, fps, config: { damping: 14, stiffness: 170 } });
            const px = (pin.xPct / 100) * width;
            const py = (pin.yPct / 100) * height;
            const pCol = ACCENT_MAP[pin.accent ?? "cyan"];
            const rPulse = 24 + 8 * Math.sin((frame - start) * 0.25);

            return (
              <g key={`pin-${idx}`} opacity={p}>
                <circle cx={px} cy={py} r={rPulse} fill="none" stroke={pCol} strokeWidth={3} opacity={0.4} />
                <circle cx={px} cy={py} r={10} fill={pCol} filter="url(#map-glow)" />
                <rect
                  x={px + 18}
                  y={py - 22}
                  width={Math.max(150, pin.label.length * 14 + 26)}
                  height={40}
                  rx={8}
                  fill="rgba(7,11,20,0.9)"
                  stroke={pCol}
                  strokeWidth={2}
                />
                <text
                  x={px + 32}
                  y={py + 4}
                  fill={OL_COLORS.white}
                  fontFamily="Montserrat, sans-serif"
                  fontSize={20}
                  fontWeight={800}
                >
                  {pin.label}
                </text>
              </g>
            );
          })}
        </svg>
      </AbsoluteFill>
      <CinemaAtmosphere isVertical={isVertical} />
      <SpecTagHUD kicker={scene.kicker} headline={scene.headline} accent={scene.accent} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 4. CINEMA_STAT — Atmospheric Blurred Cinema Backdrop + Punchy Kinetic Metric
// ---------------------------------------------------------------------------

const CinemaStatStage: React.FC<{ scene: OriginLoopScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps, width, height } = useVideoConfig();
  const isVertical = height > width;

  const pop = spring({ frame, fps, config: { damping: 14, stiffness: 150 } });
  const countProg = interpolate(frame, [4, Math.min(34, durationInFrames - 6)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const bgScale = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [1.08, 1.18]);
  const col = ACCENT_MAP[scene.accent ?? "orange"];

  const rawNum = (scene.statValue ?? 0) * (1 - Math.pow(1 - countProg, 3));
  const dec = scene.statDecimals ?? 0;
  const formatted =
    dec > 0
      ? rawNum.toFixed(dec)
      : Math.round(rawNum).toLocaleString("en-US");
  const displayMetric = `${scene.statPrefix ?? ""}${formatted}${scene.statSuffix ?? ""}`;

  return (
    <AbsoluteFill style={{ backgroundColor: OL_COLORS.bg, overflow: "hidden" }}>
      {/* Rich cinema backdrop (NEVER an empty black void!) */}
      <Img
        src={staticFile(scene.src)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          filter: "blur(14px) brightness(0.38) saturate(1.25)",
          transform: `scale(${bgScale.toFixed(4)})`,
        }}
      />
      {/* Subtle engineering blueprint grid overlay */}
      <svg width={width} height={height} style={{ position: "absolute", inset: 0, opacity: 0.28 }}>
        <defs>
          <pattern id="stat-grid" width="60" height="60" patternUnits="userSpaceOnUse">
            <path d="M 60 0 L 0 0 0 60" fill="none" stroke="rgba(56,189,248,0.28)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#stat-grid)" />
      </svg>
      <CinemaAtmosphere isVertical={isVertical} />

      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          paddingBottom: isVertical ? 140 : 40,
          paddingLeft: 56,
          paddingRight: 56,
        }}
      >
        <div
          style={{
            textAlign: "center",
            opacity: pop,
            transform: `scale(${interpolate(pop, [0, 1], [0.84, 1]).toFixed(3)})`,
          }}
        >
          {scene.kicker && (
            <div
              style={{
                fontFamily: "JetBrains Mono, monospace",
                fontSize: isVertical ? 24 : 20,
                fontWeight: 800,
                letterSpacing: "0.14em",
                color: OL_COLORS.cyan,
                textTransform: "uppercase",
                marginBottom: 14,
              }}
            >
              {scene.kicker}
            </div>
          )}
          <div
            style={{
              fontFamily: "Montserrat, Inter, sans-serif",
              fontSize: isVertical ? 128 : 138,
              fontWeight: 900,
              color: col,
              lineHeight: 0.98,
              letterSpacing: "-0.03em",
              textShadow: `0 12px 44px rgba(0,0,0,0.85), 0 0 36px ${col}44`,
            }}
          >
            {displayMetric}
          </div>
          <div
            style={{
              width: 140,
              height: 5,
              borderRadius: 99,
              backgroundColor: col,
              margin: "22px auto",
              boxShadow: `0 0 20px ${col}`,
            }}
          />
          {(scene.headline || scene.statSubtext) && (
            <div
              style={{
                fontFamily: "Montserrat, Inter, sans-serif",
                fontSize: isVertical ? 36 : 34,
                fontWeight: 800,
                color: OL_COLORS.white,
                maxWidth: 820,
                lineHeight: 1.2,
                textShadow: "0 4px 20px rgba(0,0,0,0.85)",
              }}
            >
              {scene.headline ?? scene.statSubtext}
            </div>
          )}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Broadcast Kinetic Captions (Strict 9:16 YouTube Shorts Safe-Zone Lock)
// ---------------------------------------------------------------------------

const METRIC_WORD_RE = /^[\$€£¥~]?\d[\d,\.\-–]*([%°\+kKmMbBtT]|tons?|km|m|ft|bar|psi|mph)?$/i;

const OriginLoopCaptions: React.FC<{
  captions: WordCaption[];
  techWords?: string[];
}> = ({ captions, techWords = [] }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  if (!captions.length) return null;

  const isVertical = height > width;
  const nowMs = (frame / fps) * 1000;
  const techSet = new Set(techWords.map((w) => w.toUpperCase()));

  // Group into tight 3-word high-retention caption pages
  const pages: WordCaption[][] = [];
  let cur: WordCaption[] = [];
  for (const w of captions) {
    cur.push(w);
    if (cur.length >= 3 || w.pageBreakAfter) {
      pages.push(cur);
      cur = [];
    }
  }
  if (cur.length) pages.push(cur);

  const activePage = pages.find(
    (pg) => nowMs >= pg[0].startMs - 40 && nowMs <= pg[pg.length - 1].endMs + 90
  );
  if (!activePage) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: isVertical ? 64 : 160,
        right: isVertical ? 148 : 160, // Clears YouTube Shorts right-side action buttons
        bottom: isVertical ? 450 : 72, // Clears YouTube Shorts bottom title/channel overlay
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "inline-flex",
          flexWrap: "wrap",
          justifyContent: "center",
          columnGap: 18,
          rowGap: 8,
          padding: isVertical ? "14px 24px" : "12px 26px",
          borderRadius: 14,
          backgroundColor: "rgba(7, 11, 20, 0.82)",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          boxShadow: "0 14px 36px rgba(0, 0, 0, 0.72)",
        }}
      >
        {activePage.map((w, idx) => {
          const isSpoken = nowMs >= w.startMs - 20 && nowMs <= w.endMs + 40;
          const clean = w.word.replace(/[^a-zA-Z0-9\-\.%$]/g, "").toUpperCase();
          let color: string = OL_COLORS.white;
          if (isSpoken) {
            color = OL_COLORS.yellow;
          } else if (METRIC_WORD_RE.test(w.word)) {
            color = OL_COLORS.orange;
          } else if (techSet.has(clean)) {
            color = OL_COLORS.cyan;
          }

          return (
            <span
              key={`${w.startMs}-${idx}`}
              style={{
                fontFamily: "Montserrat, Inter, sans-serif",
                fontSize: isVertical ? 48 : 44,
                fontWeight: 900,
                letterSpacing: "0.01em",
                textTransform: "uppercase",
                color,
                transform: isSpoken ? "scale(1.06)" : "scale(1.0)",
                textShadow: "0 4px 14px rgba(0,0,0,0.95)",
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Master Composition: OriginLoopShort (9:16 or 16:9 via Root.tsx)
// ---------------------------------------------------------------------------

export const OriginLoopShort: React.FC<OriginLoopShortProps> = ({
  scenes,
  captions = [],
  audioSrc,
  techWords = [],
}) => {
  let cursor = 0;

  return (
    <AbsoluteFill style={{ backgroundColor: OL_COLORS.bg }}>
      {scenes.map((sc) => {
        const from = cursor;
        cursor += sc.durationInFrames;
        return (
          <Sequence key={sc.sceneId} from={from} durationInFrames={sc.durationInFrames}>
            {sc.mode === "FLOW_CLIP" && <FlowClipStage scene={sc} />}
            {sc.mode === "NANO_CUTAWAY" && <NanoCutawayStage scene={sc} />}
            {sc.mode === "SATELLITE_MAP" && <SatelliteMapStage scene={sc} />}
            {sc.mode === "CINEMA_STAT" && <CinemaStatStage scene={sc} />}
          </Sequence>
        );
      })}

      <OriginLoopCaptions captions={captions} techWords={techWords} />
      {audioSrc && <Audio src={staticFile(audioSrc)} />}
    </AbsoluteFill>
  );
};
