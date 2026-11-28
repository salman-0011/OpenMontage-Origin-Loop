import React, { useMemo } from "react";
import {
  AbsoluteFill,
  Composition,
  Img,
  Sequence,
  interpolate,
  registerRoot,
  spring,
  staticFile,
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

export interface TimelineSceneSpec {
  id: string;
  module: "AI_CINEMATIC_CLIP" | "NANO_STILL" | "LIVE_WHITEBOARD" | "CONCEPT_3D" | "EXPLAINER_MAP";
  sectionId: string;
  sectionLabel: string;
  isChapterStart?: boolean;
  startFrame: number;
  durationInFrames: number;
  startMs: number;
  endMs: number;
  variant: string;
  title: string;
  subtitle: string;
  accent?: string;
  imageFile?: string;
  cameraMotion?: string;
  badgeTitle?: string;
  badgeSub?: string;
  metricBig?: string;
  metricSub?: string;
  subLabel?: string;
}

export interface BlockCompositionProps {
  blockStartFrame: number;
  blockDurationInFrames: number;
  scenes: TimelineSceneSpec[];
  captions: WordCaption[];
  transparent?: boolean;
}

// Origin Loop Unified Cinema Palette
const C = {
  bg: "#070B14",
  panel: "#0B1628",
  teal: "#0B3B45",
  cyan: "#38BDF8",
  white: "#FFFFFF",
  yellow: "#FFD400",
  orange: "#FF7A00",
  crimson: "#E63946",
  green: "#22C55E",
  muted: "#94A3B8",
  stone: "#475569",
  clay: "#D97706",
  water: "#0EA5E9",
  waterDeep: "#0369A1",
};

const METRIC_RE =
  /^([\$€£¥]?\d[\d,\.\-–]*([%°\+kKmMbBtT]|[\u00A0 ]?(FT|FEET|IN|INCHES|M|METERS|ATM|MIN|MINUTES|YEARS|BILLION|GAL|GALLONS|MW|KPA|X))?|1889|2005|2010|1960S|650\+|2,209|10\.3|1,000X|5:00)$/i;

const DANGER_WORDS = new Set([
  "LYING",
  "LYING.",
  "LETHAL",
  "LETHAL.",
  "BREACH",
  "OVERCHARGE",
  "OVERCHARGING",
  "MISSING",
  "MISSING.",
  "COLLAPSED",
  "COLLAPSES.",
  "DIED",
  "DIED.",
  "CHAINSAW",
  "CHAINSAW,",
  "UNZIPS",
  "VANISHED.",
  "ZERO",
  "DEAD",
  "PIPING.",
]);

const EMPHASIS_WORDS = new Set([
  "GAUGES",
  "PUMPS",
  "GRAVITY.",
  "BATTERY",
  "SKELETON.",
  "SKIN",
  "CLAY",
  "PLATELETS,",
  "DEPTH.",
  "WIDTH.",
  "TRIANGLE",
  "SPILLWAY.",
  "SPILLWAY",
  "PELTON",
  "WHEEL,",
  "TAUM",
  "SAUK",
  "PROFFIT",
  "MOUNTAIN",
  "JOHNSTOWN.",
  "CONCRETE",
  "MONOLITH.",
  "CAMERAS",
  "BRIDGE",
  "PIER",
  "RIVERBED",
  "GAUGE?",
  "ALIVE.",
  "SURVIVED",
]);

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const drawP = (frame: number, startF: number, durF: number) =>
  interpolate(frame, [startF, startF + Math.max(1, durF)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

// ---------------------------------------------------------------------------
// Shared 16:9 Dark Engineering Blueprint Background
// ---------------------------------------------------------------------------
const BlueprintGrid16x9: React.FC<{ accent?: string }> = ({ accent = C.cyan }) => (
  <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
    <defs>
      <pattern id="ol16-grid-sm" width="48" height="48" patternUnits="userSpaceOnUse">
        <path d="M 48 0 L 0 0 0 48" fill="none" stroke="rgba(56,189,248,0.07)" strokeWidth="1" />
      </pattern>
      <pattern id="ol16-grid-lg" width="240" height="240" patternUnits="userSpaceOnUse">
        <rect width="240" height="240" fill="url(#ol16-grid-sm)" />
        <path d="M 240 0 L 0 0 0 240" fill="none" stroke="rgba(56,189,248,0.16)" strokeWidth="1.5" />
      </pattern>
      <radialGradient id="ol16-rad" cx="50%" cy="46%" r="68%">
        <stop offset="0%" stopColor="#0D2235" stopOpacity="0.92" />
        <stop offset="100%" stopColor={C.bg} stopOpacity="1" />
      </radialGradient>
    </defs>
    <rect width={1920} height={1080} fill="url(#ol16-rad)" />
    <rect width={1920} height={1080} fill="url(#ol16-grid-lg)" />
    <rect
      x="64"
      y="48"
      width="1792"
      height="864"
      rx="20"
      fill="none"
      stroke={accent}
      strokeOpacity="0.22"
      strokeWidth="2"
    />
  </svg>
);

// ---------------------------------------------------------------------------
// Timed Documentary Chapter Pill (<= 3.6s strict Bible lock!)
// ---------------------------------------------------------------------------
const ChapterPill: React.FC<{ label: string }> = ({ label }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const maxFrames = 104; // 3.47s <= 3.8s lock!
  if (frame > maxFrames) return null;
  const enter = spring({ frame, fps, config: { damping: 18, stiffness: 140 } });
  const exit = interpolate(frame, [maxFrames - 16, maxFrames], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const op = enter * exit;
  return (
    <div
      style={{
        position: "absolute",
        top: 42,
        left: 64,
        opacity: op,
        transform: `translateY(${interpolate(enter, [0, 1], [-18, 0]).toFixed(1)}px)`,
        display: "inline-flex",
        alignItems: "center",
        gap: 14,
        backgroundColor: "rgba(7, 11, 20, 0.88)",
        border: `2px solid ${C.cyan}`,
        borderRadius: 12,
        padding: "10px 22px",
        boxShadow: "0 10px 28px rgba(0,0,0,0.55)",
      }}
    >
      <div
        style={{
          width: 10,
          height: 10,
          borderRadius: "50%",
          backgroundColor: C.yellow,
          boxShadow: `0 0 10px ${C.yellow}`,
        }}
      />
      <span
        style={{
          fontFamily: "Montserrat, Inter, system-ui, sans-serif",
          fontSize: 20,
          fontWeight: 900,
          letterSpacing: "0.09em",
          textTransform: "uppercase",
          color: C.white,
        }}
      >
        {label}
      </span>
    </div>
  );
};

// ---------------------------------------------------------------------------
// MODULE 2: ANIMATED NANO STILL (2.5D Camera Motion, ZERO Static Holds!)
// ---------------------------------------------------------------------------
const AnimatedNanoStill16x9: React.FC<{ scene: TimelineSceneSpec }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const t = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  // Smooth cinematic motion curve with subtle breathing ease
  const eased = 0.5 - 0.5 * Math.cos(Math.PI * t);

  let scaleRange: [number, number] = [1.04, 1.18];
  let txRange: [number, number] = [0, -28];
  let tyRange: [number, number] = [10, -14];
  let rotRange: [number, number] = [-0.35, 0.35];

  if (scene.cameraMotion === "zoom_out_parallax") {
    scaleRange = [1.20, 1.04];
    txRange = [20, -14];
    tyRange = [-16, 12];
    rotRange = [0.4, -0.25];
  } else if (scene.cameraMotion === "pan_right_push") {
    scaleRange = [1.10, 1.19];
    txRange = [-48, 44];
    tyRange = [8, -8];
    rotRange = [-0.25, 0.25];
  } else if (scene.cameraMotion === "pan_left_push") {
    scaleRange = [1.10, 1.19];
    txRange = [48, -44];
    tyRange = [-8, 10];
    rotRange = [0.25, -0.25];
  }

  const sc = interpolate(eased, [0, 1], scaleRange);
  const tx = interpolate(eased, [0, 1], txRange);
  const ty = interpolate(eased, [0, 1], tyRange);
  const rot = interpolate(eased, [0, 1], rotRange);
  const sheenX = interpolate(t, [0, 1], [-420, 2200]);

  // Timed lower-left documentary plate (<= 4.2s)
  const plateVisible = Boolean(scene.badgeTitle) && frame >= 14 && frame <= Math.min(durationInFrames - 12, 138);
  const plateIn = spring({ frame: Math.max(0, frame - 14), fps, config: { damping: 18, stiffness: 120 } });
  const plateOut = interpolate(
    frame,
    [Math.min(durationInFrames - 26, 122), Math.min(durationInFrames - 12, 138)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg, overflow: "hidden" }}>
      {scene.imageFile && (
        <Img
          src={staticFile(scene.imageFile)}
          style={{
            width: 1920,
            height: 1080,
            objectFit: "cover",
            transform: `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)}) rotate(${rot.toFixed(2)}deg)`,
            transformOrigin: "50% 50%",
          }}
        />
      )}
      {/* Cinematic edge vignette & caption readability scrim */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(7,11,20,0.34) 0%, rgba(7,11,20,0.0) 24%, rgba(7,11,20,0.06) 68%, rgba(7,11,20,0.78) 100%)",
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: sheenX,
          width: 340,
          background:
            "linear-gradient(90deg, rgba(56,189,248,0) 0%, rgba(56,189,248,0.08) 50%, rgba(56,189,248,0) 100%)",
          transform: "skewX(-16deg)",
          pointerEvents: "none",
        }}
      />
      {plateVisible && (
        <div
          style={{
            position: "absolute",
            top: 46,
            right: 64,
            opacity: plateIn * plateOut,
            transform: `translateX(${interpolate(plateIn, [0, 1], [24, 0]).toFixed(1)}px)`,
            backgroundColor: "rgba(7, 11, 20, 0.84)",
            borderLeft: `5px solid ${scene.accent || C.yellow}`,
            borderRadius: "4px 12px 12px 4px",
            padding: "14px 24px",
            boxShadow: "0 12px 30px rgba(0,0,0,0.6)",
          }}
        >
          <div
            style={{
              fontFamily: "Montserrat, Inter, sans-serif",
              fontSize: 22,
              fontWeight: 900,
              color: scene.accent || C.yellow,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
            }}
          >
            {scene.badgeTitle}
          </div>
          {scene.badgeSub && (
            <div
              style={{
                fontFamily: "JetBrains Mono, monospace",
                fontSize: 15,
                fontWeight: 700,
                color: C.white,
                opacity: 0.9,
                marginTop: 4,
              }}
            >
              {scene.badgeSub}
            </div>
          )}
        </div>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// MODULE 3: LIVE WHITEBOARD (Progressive Stroke Engineering Blueprints)
// ---------------------------------------------------------------------------
const LiveWhiteboard16x9: React.FC<{ scene: TimelineSceneSpec }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const p1 = drawP(frame, 4, 28);
  const p2 = drawP(frame, 20, 34);
  const p3 = drawP(frame, 42, 38);
  const p4 = drawP(frame, 68, 34);
  const t = clamp01(frame / Math.max(1, durationInFrames - 1));
  const accent = scene.accent || C.cyan;
  const headerIn = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 130 } });
  const calloutIn = spring({ frame: Math.max(0, frame - 48), fps, config: { damping: 16, stiffness: 120 } });

  const v = scene.variant;

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGrid16x9 accent={accent} />

      {/* Top Engineering Header Plate */}
      <div
        style={{
          position: "absolute",
          top: 72,
          left: 108,
          right: 108,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          opacity: headerIn,
          transform: `translateY(${interpolate(headerIn, [0, 1], [-14, 0]).toFixed(1)}px)`,
        }}
      >
        <div>
          <div
            style={{
              fontFamily: "JetBrains Mono, monospace",
              fontSize: 17,
              fontWeight: 800,
              color: accent,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
            }}
          >
            {scene.subtitle}
          </div>
          <div
            style={{
              fontFamily: "Montserrat, Inter, sans-serif",
              fontSize: 44,
              fontWeight: 900,
              color: C.white,
              letterSpacing: "-0.01em",
              marginTop: 4,
            }}
          >
            {scene.title}
          </div>
        </div>
        {scene.metricBig && frame >= 36 && (
          <div
            style={{
              opacity: calloutIn,
              transform: `scale(${interpolate(calloutIn, [0, 1], [0.9, 1]).toFixed(3)})`,
              backgroundColor: "rgba(11, 22, 40, 0.92)",
              border: `2.5px solid ${accent}`,
              borderRadius: 14,
              padding: "12px 24px",
              textAlign: "right",
            }}
          >
            <div
              style={{
                fontFamily: "Montserrat, Inter, sans-serif",
                fontSize: 36,
                fontWeight: 900,
                color: accent,
                lineHeight: 1.05,
              }}
            >
              {scene.metricBig}
            </div>
            {scene.metricSub && (
              <div
                style={{
                  fontFamily: "JetBrains Mono, monospace",
                  fontSize: 14,
                  fontWeight: 700,
                  color: C.white,
                  marginTop: 4,
                }}
              >
                {scene.metricSub}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Progressive Blueprint Canvas (y: 195..885) */}
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {/* VARIANT: LYING GAUGE vs TRUE WATERLINE */}
        {v === "lying_gauge" && (
          <g>
            {/* Left Dial: Gauge Reads Safe */}
            <circle cx="490" cy="545" r="210" fill="rgba(11,22,40,0.8)" stroke={C.cyan} strokeWidth="4" strokeDasharray="1320" strokeDashoffset={1320 * (1 - p1)} />
            <path d="M 330 620 A 180 180 0 0 1 650 620" fill="none" stroke={C.green} strokeWidth="22" strokeLinecap="round" strokeDasharray="570" strokeDashoffset={570 * (1 - p1)} opacity="0.65" />
            <path d="M 595 415 A 180 180 0 0 1 665 560" fill="none" stroke={C.crimson} strokeWidth="22" strokeLinecap="round" opacity={p2 * 0.85} />
            {/* Needle pinned innocently in green */}
            <g transform={`translate(490, 545) rotate(${interpolate(Math.sin(frame * 0.14), [-1, 1], [-22, -16]).toFixed(2)})`}>
              <line x1="0" y1="24" x2="0" y2="-155" stroke={C.green} strokeWidth="8" strokeLinecap="round" />
              <circle cx="0" cy="0" r="18" fill={C.white} stroke={C.bg} strokeWidth="4" />
            </g>
            <text x="490" y="695" textAnchor="middle" fill={C.green} fontSize="26" fontWeight="900" fontFamily="JetBrains Mono, monospace" opacity={p1}>
              GAUGE: NOMINAL
            </text>

            {/* Right Cross-Section: Real Waterline Overtopping */}
            <rect x="900" y="340" width="840" height="440" rx="16" fill="rgba(11,22,40,0.72)" stroke={C.teal} strokeWidth="3" />
            {/* Dam wall */}
            <polygon points="1450,430 1510,430 1690,760 1400,760" fill="#1E293B" stroke={C.white} strokeWidth="3.5" opacity={p1} />
            {/* Rising real water */}
            <rect
              x="910"
              y={interpolate(p2, [0, 1], [630, 412])}
              width="545"
              height={interpolate(p2, [0, 1], [130, 348])}
              fill={C.water}
              fillOpacity="0.42"
            />
            <line
              x1="910"
              y1={interpolate(p2, [0, 1], [630, 412])}
              x2="1520"
              y2={interpolate(p2, [0, 1], [630, 412])}
              stroke={C.crimson}
              strokeWidth="6"
            />
            {/* Spill sheet over crest */}
            {p3 > 0.05 && (
              <path
                d="M 1495 415 Q 1545 425 1620 620 T 1710 755"
                fill="none"
                stroke={C.crimson}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray="440"
                strokeDashoffset={440 * (1 - p3)}
              />
            )}
            {/* False reported line */}
            <line x1="910" y1="535" x2="1445" y2="535" stroke={C.green} strokeWidth="3" strokeDasharray="12 10" opacity={p2} />
            <text x="935" y="520" fill={C.green} fontSize="20" fontWeight="800" fontFamily="JetBrains Mono, monospace" opacity={p2}>
              REPORTED LEVEL (FALSE)
            </text>
            <text x="935" y="400" fill={C.crimson} fontSize="24" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p3}>
              ACTUAL WATERLINE: BREACHING CREST
            </text>
          </g>
        )}

        {/* VARIANT: ELEVATION / WATER BATTERY / SINGLE POINT OF FAILURE */}
        {(v === "elevation_profile" || v === "grid_battery" || v === "single_point_failure") && (
          <g>
            {/* Mountain slope silhouette */}
            <path
              d="M 140 780 L 680 780 L 1160 320 L 1640 320 L 1780 780"
              fill="rgba(30,41,59,0.55)"
              stroke={C.cyan}
              strokeWidth="4"
              strokeDasharray="2400"
              strokeDashoffset={2400 * (1 - p1)}
            />
            {/* Summit Reservoir Bowl */}
            <rect x="1210" y="295" width="380" height="70" rx="8" fill={C.water} fillOpacity={0.55 * p2} stroke={C.cyan} strokeWidth="3.5" />
            <text x="1400" y="275" textAnchor="middle" fill={C.yellow} fontSize="22" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p2}>
              PROFFIT MOUNTAIN SUMMIT BOWL
            </text>
            {/* Valley White House */}
            <g transform="translate(320, 710)" opacity={p1}>
              <rect x="0" y="26" width="90" height="44" fill={C.white} stroke={C.cyan} strokeWidth="2.5" />
              <polygon points="-10,28 45,-8 100,28" fill="#CBD5E1" stroke={C.white} strokeWidth="2.5" />
              <rect x="34" y="42" width="18" height="28" fill={C.yellow} />
              <text x="45" y="102" textAnchor="middle" fill={C.white} fontSize="20" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                JOHNSON'S SHUT-INS (1 MILE BELOW)
              </text>
            </g>
            {/* Pump tunnel */}
            <line
              x1="640"
              y1="750"
              x2="1240"
              y2="340"
              stroke={v === "single_point_failure" ? C.orange : C.yellow}
              strokeWidth="10"
              strokeDasharray="760"
              strokeDashoffset={760 * (1 - p2)}
            />
            {/* Animated flowing energy dots along tunnel */}
            {[0, 1, 2, 3, 4].map((i) => {
              const f = (t * 2 + i * 0.2) % 1;
              const cx = interpolate(f, [0, 1], [660, 1230]);
              const cy = interpolate(f, [0, 1], [738, 348]);
              return <circle key={i} cx={cx} cy={cy} r="9" fill={C.yellow} opacity={p2} />;
            })}
            {/* Callout Box */}
            {p3 > 0.1 && (
              <g opacity={p3}>
                <rect x="200" y="300" width="590" height="210" rx="16" fill="rgba(7,11,20,0.9)" stroke={accent} strokeWidth="3" />
                <text x="236" y="362" fill={accent} fontSize="22" fontWeight="900" fontFamily="JetBrains Mono, monospace">
                  {v === "single_point_failure" ? "CRITICAL VULNERABILITY" : v === "grid_battery" ? "GRAVITY WATER BATTERY" : "VERTICAL HEAD DROP"}
                </text>
                <text x="236" y="418" fill={C.white} fontSize="34" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  {v === "single_point_failure" ? "ONE GAUGE CONTROLS ALL PUMPS" : v === "grid_battery" ? "NIGHT: PUMP UP  ·  DAY: GENERATE" : "NO WATCHMAN · NO CAMERA"}
                </text>
                <text x="236" y="468" fill={C.muted} fontSize="22" fontWeight="700" fontFamily="Inter, sans-serif">
                  {v === "single_point_failure" ? "Zero physical spillway · Zero manual visual backup" : "Overcharging a mountaintop reservoir has nowhere to go"}
                </text>
              </g>
            )}
          </g>
        )}

        {/* VARIANT: STONES & PIPING (STEP 1) */}
        {v === "stones_seepage" && (
          <g>
            {/* Stream bed */}
            <line x1="160" y1="780" x2="1760" y2="780" stroke={C.white} strokeWidth="4" opacity={p1} />
            {/* Upstream water */}
            <rect x="160" y="490" width="590" height="290" fill={C.water} fillOpacity={0.38 * p1} />
            {/* Stacked Angular Boulders */}
            {[
              "760,775 830,680 940,700 970,775",
              "960,775 1030,670 1160,695 1190,775",
              "1180,775 1250,690 1370,710 1400,775",
              "820,675 890,565 1030,585 1040,675",
              "1045,675 1120,560 1255,585 1275,680",
              "910,565 1005,460 1140,480 1165,565",
            ].map((pts, idx) => {
              const bp = drawP(frame, 6 + idx * 5, 16);
              return (
                <polygon
                  key={idx}
                  points={pts}
                  fill="rgba(71,85,105,0.85)"
                  stroke={C.white}
                  strokeWidth="3.5"
                  opacity={bp}
                />
              );
            })}
            {/* Seepage / Piping streamlines cutting right through gaps */}
            {[550, 625, 705].map((y, idx) => {
              const sp = drawP(frame, 26 + idx * 10, 32);
              const isPipe = idx === 2;
              return (
                <g key={idx}>
                  <path
                    d={`M 420 ${y} Q 780 ${y - 22} 960 ${y + 18} T 1420 ${y + 10} L 1690 ${y + 24}`}
                    fill="none"
                    stroke={isPipe ? C.crimson : C.orange}
                    strokeWidth={isPipe ? "10" : "5.5"}
                    strokeLinecap="round"
                    strokeDasharray="1400"
                    strokeDashoffset={1400 * (1 - sp)}
                  />
                  {sp > 0.3 && (
                    <circle
                      cx={interpolate((t * 1.8 + idx * 0.25) % 1, [0, 1], [620, 1660])}
                      cy={y + Math.sin(frame * 0.2 + idx) * 14}
                      r={isPipe ? "10" : "7"}
                      fill={C.yellow}
                    />
                  )}
                </g>
              );
            })}
            {p3 > 0.1 && (
              <g opacity={p3}>
                <rect x="1280" y="320" width="470" height="145" rx="14" fill="rgba(7,11,20,0.9)" stroke={C.crimson} strokeWidth="3" />
                <text x="1312" y="376" fill={C.crimson} fontSize="26" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  INTERNAL EROSION (PIPING)
                </text>
                <text x="1312" y="422" fill={C.white} fontSize="22" fontWeight="700" fontFamily="Inter, sans-serif">
                  Rockfill = Skeleton · Cannot hold water
                </text>
              </g>
            )}
          </g>
        )}

        {/* VARIANT: CLAY PLATELETS & SEAL (STEP 2) */}
        {v === "clay_platelets" && (
          <g>
            {/* Left panel: Sand Marbles (fast leak) */}
            <rect x="150" y="290" width="760" height="490" rx="18" fill="rgba(11,22,40,0.8)" stroke={C.orange} strokeWidth="3" opacity={p1} />
            <text x="530" y="348" textAnchor="middle" fill={C.orange} fontSize="26" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p1}>
              SAND GRAINS (TINY MARBLES)
            </text>
            {[0, 1, 2, 3, 4].map((r) =>
              [0, 1, 2, 3, 4, 5].map((c) => (
                <circle
                  key={`${r}-${c}`}
                  cx={260 + c * 108 + (r % 2) * 35}
                  cy={415 + r * 72}
                  r="34"
                  fill="rgba(148,163,184,0.35)"
                  stroke={C.white}
                  strokeWidth="2.5"
                  opacity={p1}
                />
              ))
            )}
            <path
              d="M 220 460 Q 420 510 530 465 T 850 560"
              fill="none"
              stroke={C.cyan}
              strokeWidth="8"
              strokeDasharray="820"
              strokeDashoffset={820 * (1 - p2)}
            />

            {/* Right panel: Stacked Flat Clay Platelets */}
            <rect x="1010" y="290" width="760" height="490" rx="18" fill="rgba(11,22,40,0.8)" stroke={C.yellow} strokeWidth="3" opacity={p2} />
            <text x="1390" y="348" textAnchor="middle" fill={C.yellow} fontSize="26" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p2}>
              CLAY PLATELETS (WET PLAYING CARDS)
            </text>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((r) =>
              [0, 1, 2, 3].map((c) => (
                <rect
                  key={`${r}-${c}`}
                  x={1070 + c * 165 + (r % 2) * 52}
                  y={392 + r * 42}
                  width="136"
                  height="18"
                  rx="6"
                  fill={C.clay}
                  fillOpacity="0.82"
                  stroke={C.yellow}
                  strokeWidth="1.5"
                  opacity={drawP(frame, 18 + r * 4, 14)}
                />
              ))
            )}
            {p3 > 0.1 && (
              <g opacity={p3}>
                <rect x="1125" y="708" width="530" height="54" rx="10" fill="rgba(7,11,20,0.92)" stroke={C.yellow} strokeWidth="2.5" />
                <text x="1390" y="744" textAnchor="middle" fill={C.yellow} fontSize="24" fontWeight="900" fontFamily="JetBrains Mono, monospace">
                  THOUSANDS OF TIMES SLOWER SEEPAGE
                </text>
              </g>
            )}
          </g>
        )}

        {/* VARIANT: PRESSURE EQUATION & TRIANGLE (STEP 3) */}
        {v === "pressure_equation" && (
          <g>
            {/* Left: Reservoir & Dam Triangle with Growing Force Arrows */}
            <rect x="160" y="310" width="840" height="470" rx="16" fill="rgba(11,22,40,0.75)" stroke={C.cyan} strokeWidth="2.5" />
            <rect x="170" y="365" width="440" height="405" fill={C.water} fillOpacity={0.35 * p1} />
            <line x1="170" y1="365" x2="610" y2="365" stroke={C.cyan} strokeWidth="5" />
            {/* Triangular Dam Cross-Section */}
            <polygon
              points="610,335 675,335 945,770 610,770"
              fill="rgba(71,85,105,0.88)"
              stroke={C.white}
              strokeWidth="4"
              opacity={p2}
            />
            {/* Growing Hydrostatic Force Arrows */}
            {[0, 1, 2, 3, 4].map((row) => {
              const ap = drawP(frame, 14 + row * 8, 18);
              const y = 405 + row * 82;
              const len = (55 + row * 78) * ap;
              const xStart = 602 - len;
              const col = row >= 3 ? C.orange : C.cyan;
              return (
                <g key={row} opacity={ap}>
                  <line x1={xStart} y1={y} x2={590} y2={y} stroke={col} strokeWidth="8" strokeLinecap="round" />
                  <polygon points={`606,${y} 584,${y - 12} 584,${y + 12}`} fill={col} />
                </g>
              );
            })}
            {/* Pressure Triangle Envelope */}
            <line x1="595" y1="365" x2="215" y2="750" stroke={C.yellow} strokeWidth="4" strokeDasharray="10 8" opacity={p3} />
            <text x="340" y="758" fill={C.yellow} fontSize="22" fontWeight="900" fontFamily="JetBrains Mono, monospace" opacity={p3}>
              MAX PRESSURE AT BASE
            </text>

            {/* Right: Equation Card P = rho * g * h + 10.3m = 1 ATM */}
            <rect x="1060" y="310" width="700" height="230" rx="18" fill="rgba(11,59,69,0.72)" stroke={C.yellow} strokeWidth="3.5" opacity={p1} />
            <text x="1410" y="366" textAnchor="middle" fill={C.cyan} fontSize="22" fontWeight="800" fontFamily="JetBrains Mono, monospace" opacity={p1}>
              HYDROSTATIC PRESSURE LAW
            </text>
            <text x="1410" y="458" textAnchor="middle" fill={C.yellow} fontSize="76" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p2}>
              P = ρ · g · h
            </text>
            <text x="1410" y="512" textAnchor="middle" fill={C.white} fontSize="22" fontWeight="700" fontFamily="JetBrains Mono, monospace" opacity={p2}>
              DENSITY × GRAVITY × DEPTH  (NO WIDTH!)
            </text>

            {p3 > 0.05 && (
              <g opacity={p3}>
                <rect x="1060" y="575" width="700" height="205" rx="18" fill="rgba(11,22,40,0.9)" stroke={C.orange} strokeWidth="3.5" />
                <text x="1410" y="648" textAnchor="middle" fill={C.orange} fontSize="48" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  10.3 M = 1 ATMOSPHERE
                </text>
                <text x="1410" y="704" textAnchor="middle" fill={C.white} fontSize="24" fontWeight="700" fontFamily="Inter, sans-serif">
                  Thin at the top · Massively thick at the base
                </text>
                <text x="1410" y="748" textAnchor="middle" fill={C.muted} fontSize="20" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                  101.3 kPa ADDED EVERY 10.3 METERS OF DEPTH
                </text>
              </g>
            )}
          </g>
        )}

        {/* VARIANT: 5-STEP CHECKLIST / SPILLWAY MISSING */}
        {v === "spillway_checklist" && (
          <g>
            {[
              { n: "01", lbl: "STONES", sub: "Weight & Skeleton", ok: true },
              { n: "02", lbl: "CLAY CORE", sub: "Watertight Seal", ok: true },
              { n: "03", lbl: "TRIANGLE", sub: "P = ρ·g·h Shape", ok: true },
              { n: "04", lbl: "SPILLWAY", sub: "Planned Safe Exit", ok: !scene.id.includes("062") },
              { n: "05", lbl: "TURBINE", sub: "Pelton Wheel Power", ok: true },
            ].map((item, idx) => {
              const cp = drawP(frame, 6 + idx * 10, 18);
              const x = 148 + idx * 332;
              const col = item.ok ? (idx === 3 ? C.yellow : C.cyan) : C.crimson;
              return (
                <g key={item.n} opacity={cp} transform={`translate(0, ${interpolate(cp, [0, 1], [28, 0]).toFixed(1)})`}>
                  <rect x={x} y="320" width="296" height="390" rx="18" fill="rgba(11,22,40,0.88)" stroke={col} strokeWidth={item.ok ? "3.5" : "5"} />
                  <text x={x + 148} y="395" textAnchor="middle" fill={col} fontSize="52" fontWeight="900" fontFamily="JetBrains Mono, monospace">
                    {item.n}
                  </text>
                  <text x={x + 148} y="485" textAnchor="middle" fill={C.white} fontSize="34" fontWeight="900" fontFamily="Montserrat, sans-serif">
                    {item.lbl}
                  </text>
                  <text x={x + 148} y="535" textAnchor="middle" fill={C.muted} fontSize="20" fontWeight="700" fontFamily="Inter, sans-serif">
                    {item.sub}
                  </text>
                  <circle cx={x + 148} cy="635" r="34" fill={item.ok ? "rgba(34,197,94,0.22)" : "rgba(230,57,70,0.28)"} stroke={item.ok ? C.green : C.crimson} strokeWidth="4" />
                  <text x={x + 148} y="649" textAnchor="middle" fill={item.ok ? C.green : C.crimson} fontSize="38" fontWeight="900">
                    {item.ok ? "✓" : "✕"}
                  </text>
                </g>
              );
            })}
            {scene.id.includes("062") && p4 > 0.1 && (
              <g opacity={p4}>
                <rect x="440" y="750" width="1040" height="72" rx="12" fill="rgba(230,57,70,0.2)" stroke={C.crimson} strokeWidth="3" />
                <text x="960" y="796" textAnchor="middle" fill={C.yellow} fontSize="28" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  TAUM SAUK: SAME PHYSICS × 1,000 — STEP 04 MISSING
                </text>
              </g>
            )}
          </g>
        )}

        {/* VARIANT: 25 SEPT 2005 PROBES CROSS-SECTION (2 FT vs 7 IN & 4 IN) */}
        {v === "sept_warning_probes" && (
          <g>
            {/* Concrete Parapet Wall Cross-Section */}
            <rect x="180" y="290" width="1560" height="520" rx="18" fill="rgba(11,22,40,0.82)" stroke={C.teal} strokeWidth="3" />
            {/* Wall profile */}
            <rect x="920" y="340" width="110" height="440" fill="#334155" stroke={C.white} strokeWidth="4" opacity={p1} />
            <polygon points="1030,560 1560,780 1030,780" fill="#1E293B" stroke={C.stone} strokeWidth="3" opacity={p1} />
            <text x="975" y="325" textAnchor="middle" fill={C.white} fontSize="20" fontWeight="900" fontFamily="JetBrains Mono, monospace">
              PARAPET CREST
            </text>

            {/* Water body on left */}
            <rect x="200" y={interpolate(p2, [0, 1], [620, 388])} width="718" height={interpolate(p2, [0, 1], [160, 392])} fill={C.water} fillOpacity="0.45" />

            {/* 2 FEET DESIGN SPEC LINE */}
            <line x1="260" y1="600" x2="915" y2="600" stroke={C.cyan} strokeWidth="4" strokeDasharray="14 10" opacity={p1} />
            <line x1="280" y1="340" x2="280" y2="600" stroke={C.cyan} strokeWidth="5" opacity={p1} />
            <rect x="305" y="555" width="385" height="62" rx="10" fill="rgba(7,11,20,0.92)" stroke={C.cyan} strokeWidth="2.5" opacity={p1} />
            <text x="498" y="595" textAnchor="middle" fill={C.cyan} fontSize="24" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p1}>
              DESIGN SPEC: 2 FEET CLEARANCE
            </text>

            {/* ACTUAL 2005 PROBES: 7 INCHES & 4 INCHES */}
            {p2 > 0.1 && (
              <g opacity={p2}>
                {/* 7-inch probe */}
                <line x1="760" y1="440" x2="920" y2="440" stroke={C.orange} strokeWidth="6" />
                <circle cx="912" cy="440" r="10" fill={C.orange} />
                <rect x="1080" y="425" width="540" height="72" rx="12" fill="rgba(7,11,20,0.92)" stroke={C.orange} strokeWidth="3" />
                <text x="1350" y="470" textAnchor="middle" fill={C.orange} fontSize="28" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  LOWER PROBE: 7 INCHES BELOW CREST
                </text>
              </g>
            )}
            {p3 > 0.1 && (
              <g opacity={p3}>
                {/* 4-inch probe */}
                <line x1="760" y1="388" x2="920" y2="388" stroke={C.crimson} strokeWidth="6" />
                <circle cx="912" cy="388" r="10" fill={C.crimson} />
                <rect x="1080" y="335" width="540" height="72" rx="12" fill="rgba(7,11,20,0.92)" stroke={C.crimson} strokeWidth="3" />
                <text x="1350" y="380" textAnchor="middle" fill={C.crimson} fontSize="28" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  UPPER PROBE: 4 INCHES BELOW CREST
                </text>
              </g>
            )}
          </g>
        )}

        {/* VARIANT: BREACH SHEAR / SURVIVAL / JOHNSTOWN / RCC / DRIFT / SCOUR */}
        {(v === "breach_and_survival" || v === "johnstown_1889" || v === "rcc_rebuild_blueprint" || v === "drift_and_scour") && (
          <g>
            {scene.id === "scene_090" ? (
              /* Respectful Minimalist Survival Beat: All 5 Survived, 0 Killed */
              <g opacity={p1}>
                <rect x="260" y="310" width="1400" height="440" rx="22" fill="rgba(11,22,40,0.86)" stroke={C.yellow} strokeWidth="3" />
                <text x="960" y="405" textAnchor="middle" fill={C.cyan} fontSize="26" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                  JOHNSON'S SHUT-INS STATE PARK · 14 DECEMBER 2005
                </text>
                <text x="960" y="528" textAnchor="middle" fill={C.yellow} fontSize="92" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p2}>
                  ALL 5 SURVIVED
                </text>
                <text x="960" y="616" textAnchor="middle" fill={C.white} fontSize="42" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p3}>
                  0 KILLED · CAMPGROUNDS EMPTY IN DECEMBER
                </text>
                <text x="960" y="688" textAnchor="middle" fill={C.muted} fontSize="24" fontWeight="700" fontFamily="Inter, sans-serif" opacity={p3}>
                  Jerry Toops, Lisa, and their three small children all lived
                </text>
              </g>
            ) : v === "johnstown_1889" ? (
              /* Johnstown 1889 vs Taum Sauk 2005 Engineering Comparison */
              <g>
                <rect x="170" y="310" width="730" height="460" rx="18" fill="rgba(11,22,40,0.88)" stroke={C.crimson} strokeWidth="3.5" opacity={p1} />
                <text x="535" y="380" textAnchor="middle" fill={C.crimson} fontSize="34" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  JOHNSTOWN · 1889
                </text>
                <text x="535" y="455" textAnchor="middle" fill={C.white} fontSize="54" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p2}>
                  2,209 DEAD
                </text>
                <text x="535" y="535" textAnchor="middle" fill={C.orange} fontSize="26" fontWeight="800" fontFamily="JetBrains Mono, monospace" opacity={p2}>
                  • IRON DRAIN PIPES REMOVED
                </text>
                <text x="535" y="590" textAnchor="middle" fill={C.orange} fontSize="26" fontWeight="800" fontFamily="JetBrains Mono, monospace" opacity={p3}>
                  • SPILLWAY BLOCKED BY SCREENS
                </text>
                <text x="535" y="675" textAnchor="middle" fill={C.muted} fontSize="22" fontWeight="700" fontFamily="Inter, sans-serif" opacity={p3}>
                  South Fork Dam · Western Pennsylvania
                </text>

                <rect x="1020" y="310" width="730" height="460" rx="18" fill="rgba(11,22,40,0.88)" stroke={C.yellow} strokeWidth="3.5" opacity={p2} />
                <text x="1385" y="380" textAnchor="middle" fill={C.yellow} fontSize="34" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  TAUM SAUK · 2005
                </text>
                <text x="1385" y="455" textAnchor="middle" fill={C.white} fontSize="54" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p3}>
                  1 BILLION GAL
                </text>
                <text x="1385" y="535" textAnchor="middle" fill={C.cyan} fontSize="26" fontWeight="800" fontFamily="JetBrains Mono, monospace" opacity={p3}>
                  • NO SPILLWAY BUILT
                </text>
                <text x="1385" y="590" textAnchor="middle" fill={C.cyan} fontSize="26" fontWeight="800" fontFamily="JetBrains Mono, monospace" opacity={p3}>
                  • 12 MINUTES TO EMPTY LAKE
                </text>
                <text x="1385" y="675" textAnchor="middle" fill={C.muted} fontSize="22" fontWeight="700" fontFamily="Inter, sans-serif" opacity={p3}>
                  116 Years Apart · Same Missing Step
                </text>
              </g>
            ) : v === "rcc_rebuild_blueprint" ? (
              /* Solid RCC Rebuild + Passive Spillway + April 21, 2010 */
              <g>
                <rect x="170" y="300" width="760" height="480" rx="18" fill="rgba(11,22,40,0.86)" stroke={C.green} strokeWidth="3.5" opacity={p1} />
                {/* RCC Solid Stepped Monolith Profile */}
                <polygon points="480,380 560,380 820,730 430,730" fill="rgba(56,189,248,0.22)" stroke={C.cyan} strokeWidth="4" opacity={p1} />
                {[0, 1, 2, 3, 4, 5, 6].map((lift) => (
                  <line
                    key={lift}
                    x1={445 + lift * 6}
                    y1={700 - lift * 48}
                    x2={795 - lift * 36}
                    y2={700 - lift * 48}
                    stroke={C.cyan}
                    strokeWidth="2"
                    strokeOpacity="0.55"
                    opacity={drawP(frame, 10 + lift * 5, 12)}
                  />
                ))}
                {/* Passive spillway overflow arrow */}
                <path
                  d="M 230 435 L 545 435 Q 615 440 720 610 T 855 725"
                  fill="none"
                  stroke={C.green}
                  strokeWidth="9"
                  strokeDasharray="820"
                  strokeDashoffset={820 * (1 - p2)}
                />
                <text x="550" y="352" textAnchor="middle" fill={C.green} fontSize="24" fontWeight="900" fontFamily="JetBrains Mono, monospace">
                  SOLID RCC + PASSIVE SPILLWAY
                </text>

                <rect x="980" y="300" width="770" height="480" rx="18" fill="rgba(11,22,40,0.88)" stroke={C.yellow} strokeWidth="3" opacity={p2} />
                <text x="1365" y="388" textAnchor="middle" fill={C.cyan} fontSize="24" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                  RESTORED FIRST-PRINCIPLES SAFETY
                </text>
                {[
                  "1. SOLID ROLLER-COMPACTED CONCRETE",
                  "2. TRUE ENGINEERED PASSIVE SPILLWAY",
                  "3. REDUNDANT LEVEL SENSORS + TRIPS",
                  "4. LIVE 24/7 MONITORING CAMERAS",
                  "5. GENERATING AGAIN: 21 APRIL 2010",
                ].map((line, i) => (
                  <text
                    key={i}
                    x="1032"
                    y={465 + i * 62}
                    fill={i === 4 ? C.yellow : C.white}
                    fontSize="26"
                    fontWeight="900"
                    fontFamily="Montserrat, sans-serif"
                    opacity={drawP(frame, 18 + i * 10, 16)}
                  >
                    {line}
                  </text>
                ))}
              </g>
            ) : v === "drift_and_scour" && scene.id === "scene_118" ? (
              /* Next-Video Bridge: Underwater Bridge Pier Horseshoe Scour Vortex */
              <g>
                <rect x="170" y="300" width="1580" height="480" rx="18" fill="rgba(11,22,40,0.82)" stroke={C.cyan} strokeWidth="3" />
                {/* River water */}
                <rect x="180" y="360" width="1560" height="270" fill={C.water} fillOpacity="0.28" />
                {/* Riverbed with deepening scour pit */}
                <path
                  d={`M 180 630 L 760 630 Q 960 ${interpolate(p3, [0, 1], [640, 760])} 1160 630 L 1740 630 L 1740 770 L 180 770 Z`}
                  fill="rgba(71,85,105,0.72)"
                  stroke={C.orange}
                  strokeWidth="4"
                />
                {/* Concrete Bridge Pier */}
                <rect x="890" y="290" width="140" height="410" fill="#475569" stroke={C.white} strokeWidth="4" opacity={p1} />
                {/* Incoming fast river flow & horseshoe vortex curling down */}
                {[420, 485, 550].map((y, idx) => (
                  <path
                    key={idx}
                    d={`M 230 ${y} L 830 ${y} Q 875 ${y + 30} 865 ${660 + idx * 18} Q 960 ${735} 1120 ${635}`}
                    fill="none"
                    stroke={idx === 2 ? C.crimson : C.cyan}
                    strokeWidth={idx === 2 ? "8" : "5"}
                    strokeDasharray="1200"
                    strokeDashoffset={1200 * (1 - drawP(frame, 14 + idx * 10, 34))}
                  />
                ))}
                <text x="960" y="758" textAnchor="middle" fill={C.crimson} fontSize="28" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p3}>
                  BRIDGE SCOUR: HORSESHOE VORTEX DIGGING THE RIVERBED
                </text>
              </g>
            ) : (
              /* Generic Crisp Dynamic Schematic Fallback (Overtopping / Drift) */
              <g>
                <rect x="200" y="310" width="1520" height="450" rx="18" fill="rgba(11,22,40,0.85)" stroke={accent} strokeWidth="3.5" opacity={p1} />
                <path
                  d="M 280 650 Q 620 630 880 510 T 1620 370"
                  fill="none"
                  stroke={accent}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray="1500"
                  strokeDashoffset={1500 * (1 - p2)}
                />
                <circle
                  cx={interpolate(p2, [0, 1], [280, 1620])}
                  cy={interpolate(p2, [0, 1], [650, 370])}
                  r="14"
                  fill={C.yellow}
                  opacity={p2}
                />
                <text x="960" y="510" textAnchor="middle" fill={C.white} fontSize="48" fontWeight="900" fontFamily="Montserrat, sans-serif" opacity={p2}>
                  {scene.metricBig || scene.title}
                </text>
                <text x="960" y="578" textAnchor="middle" fill={accent} fontSize="26" fontWeight="800" fontFamily="JetBrains Mono, monospace" opacity={p3}>
                  {scene.metricSub || scene.subtitle}
                </text>
              </g>
            )}
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// MODULE 4: CONCEPT_3D (True 3D Projected Orbiting Engineering Stages!)
// ---------------------------------------------------------------------------
const Concept3D16x9: React.FC<{ scene: TimelineSceneSpec }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const t = clamp01(frame / Math.max(1, durationInFrames - 1));
  const yaw = interpolate(t, [0, 1], [0.35, 1.45]);
  const pitch = interpolate(t, [0, 1], [0.42, 0.56]);
  const accent = scene.accent || C.cyan;
  const cardIn = spring({ frame: Math.max(0, frame - 22), fps, config: { damping: 18, stiffness: 120 } });

  // Isometric-perspective 3D projection helper centered at (960, 560)
  const proj = (x: number, y: number, z: number) => {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const rx = x * cy - z * sy;
    const rz = x * sy + z * cy;
    const ry = y * cp - rz * sp;
    const depth = 900 / (900 + rz * 0.45);
    return { px: 960 + rx * depth, py: 565 - ry * depth };
  };

  const v = scene.variant;

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGrid16x9 accent={accent} />

      {/* Top Left 3D Stage Title */}
      <div style={{ position: "absolute", top: 70, left: 108 }}>
        <div
          style={{
            fontFamily: "JetBrains Mono, monospace",
            fontSize: 17,
            fontWeight: 800,
            color: accent,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
          }}
        >
          {scene.subtitle}
        </div>
        <div
          style={{
            fontFamily: "Montserrat, Inter, sans-serif",
            fontSize: 42,
            fontWeight: 900,
            color: C.white,
            marginTop: 4,
          }}
        >
          {scene.title}
        </div>
      </div>

      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {/* 3D STAGE A: PELTON WHEEL ROTATING TURBINE */}
        {v === "pelton_wheel_3d" && (
          <g>
            {/* Steel Penstock Nozzle */}
            <rect x="200" y="665" width="430" height="62" rx="12" fill="#334155" stroke={C.cyan} strokeWidth="3.5" />
            <polygon points="630,665 710,680 710,712 630,727" fill="#475569" stroke={C.white} strokeWidth="3" />
            {/* High-pressure water jet */}
            <line x1="710" y1="696" x2="960" y2="696" stroke={C.cyan} strokeWidth="22" strokeLinecap="round" opacity="0.92" />
            <line x1="710" y1="696" x2="960" y2="696" stroke={C.white} strokeWidth="8" strokeDasharray="36 22" strokeDashoffset={-frame * 26} />

            {/* Rotating Pelton Wheel Hub & 14 Curved Spoon Buckets */}
            <g transform={`translate(960, 520) rotate(${(frame * 7.5).toFixed(2)})`}>
              <circle cx="0" cy="0" r="155" fill="rgba(11,59,69,0.55)" stroke={C.yellow} strokeWidth="6" />
              <circle cx="0" cy="0" r="56" fill="#334155" stroke={C.white} strokeWidth="4" />
              {Array.from({ length: 14 }).map((_, i) => {
                const a = (i * 360) / 14;
                return (
                  <g key={i} transform={`rotate(${a})`}>
                    <line x1="56" y1="0" x2="155" y2="0" stroke={C.muted} strokeWidth="6" />
                    <path d="M 152 -22 Q 198 -28 205 0 Q 198 28 152 22 Z" fill={C.orange} stroke={C.yellow} strokeWidth="2.5" />
                  </g>
                );
              })}
            </g>

            {/* Spinning Shaft into Copper Generator Coils */}
            <line x1="1016" y1="520" x2="1320" y2="520" stroke={C.white} strokeWidth="16" />
            <rect x="1320" y="390" width="320" height="260" rx="22" fill="rgba(217,119,6,0.22)" stroke={C.yellow} strokeWidth="4" />
            {[0, 1, 2, 3, 4].map((c) => (
              <rect
                key={c}
                x={1352 + c * 54}
                y="422"
                width="34"
                height="196"
                rx="8"
                fill={C.orange}
                fillOpacity={0.5 + 0.4 * Math.sin(frame * 0.35 + c)}
                stroke={C.yellow}
                strokeWidth="2"
              />
            ))}
            <text x="1480" y="700" textAnchor="middle" fill={C.yellow} fontSize="26" fontWeight="900" fontFamily="Montserrat, sans-serif">
              GRAVITY → TORQUE → ELECTRICITY
            </text>
          </g>
        )}

        {/* 3D STAGE B: MOUNTAIN RING RESERVOIR / BREACH / RCC REBUILD */}
        {(v === "mountain_bowl_3d" || v === "breach_650ft_3d" || v === "rcc_rebuild_3d") && (
          <g>
            {/* 3D Topographic Mountain Base Rings */}
            {[0, 1, 2, 3, 4].map((ring) => {
              const r = 460 - ring * 68;
              const y = -160 + ring * 62;
              const pts = Array.from({ length: 40 })
                .map((_, k) => {
                  const th = (k / 40) * Math.PI * 2;
                  const wobble = 1 + 0.14 * Math.sin(th * 2 + 0.5);
                  const p = proj(Math.cos(th) * r * wobble, y, Math.sin(th) * r * 0.82);
                  return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
                })
                .join(" ");
              const isRim = ring === 4;
              return (
                <polygon
                  key={ring}
                  points={pts}
                  fill={isRim ? (v === "breach_650ft_3d" ? "rgba(230,57,70,0.24)" : "rgba(14,165,233,0.42)") : "rgba(15,23,42,0.45)"}
                  stroke={isRim ? (v === "rcc_rebuild_3d" ? C.green : v === "breach_650ft_3d" ? C.crimson : C.cyan) : "rgba(56,189,248,0.35)"}
                  strokeWidth={isRim ? "5" : "2"}
                />
              );
            })}
            {/* Breach Surge or Spillway Chute */}
            {v === "breach_650ft_3d" && (
              <g>
                <path
                  d={`M 960 440 Q 1140 520 1380 770`}
                  fill="none"
                  stroke={C.crimson}
                  strokeWidth={interpolate(t, [0, 1], [16, 48])}
                  strokeLinecap="round"
                  opacity="0.88"
                />
                <text x="1400" y="450" fill={C.crimson} fontSize="40" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  650+ FT BREACH
                </text>
                <text x="1400" y="498" fill={C.yellow} fontSize="26" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                  1 BILLION GAL · 12 MINUTES
                </text>
              </g>
            )}
            {v === "rcc_rebuild_3d" && (
              <g>
                <path d="M 960 430 Q 1120 470 1280 650" fill="none" stroke={C.green} strokeWidth="20" strokeLinecap="round" opacity="0.82" />
                <text x="1390" y="445" fill={C.green} fontSize="34" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  ENGINEERED SPILLWAY
                </text>
                <text x="1390" y="490" fill={C.cyan} fontSize="24" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                  SOLID RCC GRAVITY RING
                </text>
              </g>
            )}
            {v === "mountain_bowl_3d" && (
              <g>
                {[0, 1, 2, 3, 4, 5].map((k) => {
                  const f = (t * 2.2 + k * 0.16) % 1;
                  const p = proj(interpolate(f, [0, 1], [-360, 0]), interpolate(f, [0, 1], [-170, 90]), interpolate(f, [0, 1], [160, 0]));
                  return <circle key={k} cx={p.px} cy={p.py} r="10" fill={C.yellow} />;
                })}
              </g>
            )}
          </g>
        )}

        {/* 3D STAGE C: DAM CROSS-SECTION ORBIT / LOOSE PIPE / BRIDGE PIER */}
        {(v === "dam_cutaway_3d" || v === "loose_pipe_3d" || v === "bridge_pier_3d") && (
          <g>
            {/* Wireframe 3D Isometric Prism representing Dam Wall or Pier */}
            {(() => {
              const wTop = v === "dam_cutaway_3d" ? 70 : 120;
              const wBot = v === "dam_cutaway_3d" ? 310 : 120;
              const h = 260;
              const len = 360;
              const A = proj(-wBot / 2, -h / 2, -len / 2);
              const B = proj(wBot / 2, -h / 2, -len / 2);
              const Cpt = proj(wTop / 2, h / 2, -len / 2);
              const D = proj(-wTop / 2, h / 2, -len / 2);
              const E = proj(-wBot / 2, -h / 2, len / 2);
              const F = proj(wBot / 2, -h / 2, len / 2);
              const G = proj(wTop / 2, h / 2, len / 2);
              const H = proj(-wTop / 2, h / 2, len / 2);
              return (
                <g>
                  {/* Back face */}
                  <polygon points={`${A.px},${A.py} ${B.px},${B.py} ${Cpt.px},${Cpt.py} ${D.px},${D.py}`} fill="rgba(51,65,85,0.65)" stroke={C.cyan} strokeWidth="2.5" />
                  {/* Top face */}
                  <polygon points={`${D.px},${D.py} ${Cpt.px},${Cpt.py} ${G.px},${G.py} ${H.px},${H.py}`} fill="rgba(148,163,184,0.42)" stroke={C.white} strokeWidth="3" />
                  {/* Sloped front face */}
                  <polygon points={`${B.px},${B.py} ${F.px},${F.py} ${G.px},${G.py} ${Cpt.px},${Cpt.py}`} fill="rgba(30,41,59,0.85)" stroke={accent} strokeWidth="3.5" />
                  {/* Near end cross-section */}
                  <polygon points={`${E.px},${E.py} ${F.px},${F.py} ${G.px},${G.py} ${H.px},${H.py}`} fill="rgba(11,59,69,0.72)" stroke={C.yellow} strokeWidth="4" />
                </g>
              );
            })()}
            {/* Animated Flow Particles around 3D structure */}
            {Array.from({ length: 18 }).map((_, i) => {
              const f = (t * 1.9 + i / 18) % 1;
              const y = -110 + (i % 6) * 44;
              const z = -190 + Math.floor(i / 6) * 180;
              const x = interpolate(f, [0, 1], [-460, -90]);
              const p = proj(x, y, z);
              return <circle key={i} cx={p.px} cy={p.py} r={y < -30 ? "8" : "5.5"} fill={y < -30 ? C.orange : C.cyan} opacity="0.88" />;
            })}
          </g>
        )}
      </svg>

      {/* Progressive Bottom-Right Spec Callout */}
      {scene.metricBig && frame >= 22 && (
        <div
          style={{
            position: "absolute",
            right: 92,
            bottom: 185,
            opacity: cardIn,
            transform: `translateY(${interpolate(cardIn, [0, 1], [18, 0]).toFixed(1)}px)`,
            backgroundColor: "rgba(7, 11, 20, 0.90)",
            border: `2.5px solid ${accent}`,
            borderRadius: 16,
            padding: "16px 28px",
            boxShadow: "0 14px 32px rgba(0,0,0,0.65)",
          }}
        >
          <div style={{ fontFamily: "Montserrat, sans-serif", fontSize: 34, fontWeight: 900, color: accent }}>
            {scene.metricBig}
          </div>
          {scene.metricSub && (
            <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 16, fontWeight: 700, color: C.white, marginTop: 4 }}>
              {scene.metricSub}
            </div>
          )}
        </div>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// MODULE 5: EXPLAINER_MAP (d3-geo + world-atlas Real Cartographic Projections)
// ---------------------------------------------------------------------------
const ExplainerMap16x9: React.FC<{ scene: TimelineSceneSpec }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const t = clamp01(frame / Math.max(1, durationInFrames - 1));
  const v = scene.variant;

  const { landPath, moPt, paPt, arcPath } = useMemo(() => {
    const countries = topojson.feature(
      worldAtlas as unknown as Parameters<typeof topojson.feature>[0],
      (worldAtlas as unknown as { objects: { countries: Parameters<typeof topojson.feature>[1] } }).objects.countries
    );
    const center: [number, number] = v === "missouri_relief" ? [-90.8, 37.6] : v === "mo_to_pa_jump" ? [-85.0, 39.0] : [-95.5, 38.5];
    const scale = v === "missouri_relief" ? 3600 : v === "mo_to_pa_jump" ? 2150 : 1450;
    const projection = d3Geo.geoMercator().center(center).scale(scale).translate([960, 540]);
    const pathGen = d3Geo.geoPath().projection(projection);
    const land = pathGen(countries as d3Geo.GeoPermissibleObjects) || "";
    const mo = projection([-90.82, 37.53]) || [700, 540];
    const pa = projection([-78.92, 40.33]) || [1260, 460];
    const midX = (mo[0] + pa[0]) / 2;
    const midY = Math.min(mo[1], pa[1]) - 135;
    return {
      landPath: land,
      moPt: mo,
      paPt: pa,
      arcPath: `M ${mo[0]} ${mo[1]} Q ${midX} ${midY} ${pa[0]} ${pa[1]}`,
    };
  }, [v]);

  const pulse = 14 + 14 * Math.sin(frame * 0.22);

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        <rect width={1920} height={1080} fill="#06101E" />
        <path d={landPath} fill="#10253A" stroke={C.cyan} strokeWidth="2" strokeOpacity="0.55" />

        {/* Missouri Proffit Mountain / Johnson's Shut-Ins Pin */}
        <circle cx={moPt[0]} cy={moPt[1]} r={pulse} fill="none" stroke={C.orange} strokeWidth="3.5" opacity="0.7" />
        <circle cx={moPt[0]} cy={moPt[1]} r="10" fill={C.yellow} stroke={C.bg} strokeWidth="3" />
        <rect x={moPt[0] - 190} y={moPt[1] + 24} width="380" height="62" rx="10" fill="rgba(7,11,20,0.9)" stroke={C.yellow} strokeWidth="2.5" />
        <text x={moPt[0]} y={moPt[1] + 62} textAnchor="middle" fill={C.yellow} fontSize="22" fontWeight="900" fontFamily="Montserrat, sans-serif">
          PROFFIT MOUNTAIN, MISSOURI
        </text>

        {/* Missouri -> Johnstown PA Animated Jump Arc */}
        {v === "mo_to_pa_jump" && (
          <g>
            <path
              d={arcPath}
              fill="none"
              stroke={C.crimson}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray="1200"
              strokeDashoffset={1200 * (1 - drawP(frame, 10, 48))}
            />
            {frame >= 42 && (
              <g opacity={drawP(frame, 42, 18)}>
                <circle cx={paPt[0]} cy={paPt[1]} r={pulse} fill="none" stroke={C.crimson} strokeWidth="3.5" opacity="0.8" />
                <circle cx={paPt[0]} cy={paPt[1]} r="11" fill={C.crimson} stroke={C.white} strokeWidth="3" />
                <rect x={paPt[0] - 200} y={paPt[1] - 96} width="400" height="68" rx="10" fill="rgba(7,11,20,0.92)" stroke={C.crimson} strokeWidth="3" />
                <text x={paPt[0]} y={paPt[1] - 54} textAnchor="middle" fill={C.crimson} fontSize="24" fontWeight="900" fontFamily="Montserrat, sans-serif">
                  JOHNSTOWN, PA · 1889 (2,209 DEAD)
                </text>
              </g>
            )}
          </g>
        )}

        {/* Missouri Relief Flood Path Overlay */}
        {v === "missouri_relief" && (
          <g>
            <path
              d={`M ${moPt[0]} ${moPt[1]} Q ${moPt[0] - 85} ${moPt[1] + 45} ${moPt[0] - 185} ${moPt[1] + 135}`}
              fill="none"
              stroke={C.crimson}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray="320"
              strokeDashoffset={320 * (1 - drawP(frame, 12, 40))}
            />
            <circle cx={moPt[0] - 185} cy={moPt[1] + 135} r="10" fill={C.cyan} stroke={C.white} strokeWidth="3" />
            <text x={moPt[0] - 185} y={moPt[1] + 174} textAnchor="middle" fill={C.cyan} fontSize="22" fontWeight="900" fontFamily="JetBrains Mono, monospace">
              JOHNSON'S SHUT-INS (1 MILE BELOW)
            </text>
          </g>
        )}

        {/* US Reservoir Grid Night Beacons */}
        {v === "us_reservoir_grid" &&
          [
            [-114.7, 36.0], [-118.9, 47.9], [-121.4, 40.7], [-90.8, 37.5],
            [-78.9, 40.3], [-84.0, 35.9], [-73.9, 41.4], [-105.5, 40.2],
          ].map((ll, idx) => {
            const proj = d3Geo.geoMercator().center([-95.5, 38.5]).scale(1450).translate([960, 540]);
            const pt = proj(ll as [number, number]);
            if (!pt) return null;
            const r = 7 + 5 * Math.sin(frame * 0.18 + idx);
            return <circle key={idx} cx={pt[0]} cy={pt[1]} r={r} fill={idx === 3 ? C.yellow : C.cyan} opacity="0.85" />;
          })}
      </svg>

      {/* Top Left Map Header */}
      <div
        style={{
          position: "absolute",
          top: 56,
          left: 68,
          backgroundColor: "rgba(7,11,20,0.88)",
          border: `2.5px solid ${C.cyan}`,
          borderRadius: 14,
          padding: "16px 26px",
        }}
      >
        <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 16, fontWeight: 800, color: C.cyan, letterSpacing: "0.12em" }}>
          {scene.subtitle}
        </div>
        <div style={{ fontFamily: "Montserrat, sans-serif", fontSize: 34, fontWeight: 900, color: C.yellow, marginTop: 4 }}>
          {scene.title}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 16:9 ORIGIN LOOP BOLD SEMANTIC KINETIC CAPTIONS OVERLAY
// ---------------------------------------------------------------------------
const KineticCaptions16x9: React.FC<{ captions: WordCaption[]; globalFrame: number }> = ({
  captions,
  globalFrame,
}) => {
  const { fps } = useVideoConfig();
  const currentMs = (globalFrame / fps) * 1000;

  const pages = useMemo(() => {
    const out: { words: WordCaption[]; startMs: number; endMs: number }[] = [];
    let cur: WordCaption[] = [];
    for (const w of captions) {
      cur.push(w);
      if (cur.length >= 5 || w.pageBreakAfter) {
        out.push({ words: cur, startMs: cur[0].startMs, endMs: cur[cur.length - 1].endMs });
        cur = [];
      }
    }
    if (cur.length) {
      out.push({ words: cur, startMs: cur[0].startMs, endMs: cur[cur.length - 1].endMs });
    }
    return out;
  }, [captions]);

  const activePage = pages.find((p) => currentMs >= p.startMs - 55 && currentMs <= p.endMs + 210);
  if (!activePage) return null;

  return (
    <AbsoluteFill style={{ backgroundColor: "transparent", pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          left: 140,
          right: 140,
          bottom: 44,
          display: "flex",
          justifyContent: "center",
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
            borderRadius: 16,
            padding: "14px 32px",
            boxShadow: "0 12px 32px rgba(0,0,0,0.78)",
          }}
        >
          {activePage.words.map((w, idx) => {
            const isActive = currentMs >= w.startMs - 20 && currentMs <= w.endMs + 60;
            const upper = w.word.toUpperCase();
            const bare = upper.replace(/^[^A-Z0-9\$€£¥]+|[^A-Z0-9%°\+]+$/g, "");
            const isDanger = DANGER_WORDS.has(upper) || DANGER_WORDS.has(bare);
            const isMetric = METRIC_RE.test(bare);
            const isEmph = EMPHASIS_WORDS.has(upper) || EMPHASIS_WORDS.has(bare);
            const color = isDanger ? C.crimson : isMetric ? C.orange : isActive || isEmph ? C.yellow : C.white;
            return (
              <span
                key={`${w.startMs}-${idx}`}
                style={{
                  display: "inline-block",
                  whiteSpace: "nowrap",
                  fontFamily: "Montserrat, Inter, system-ui, sans-serif",
                  fontSize: 42,
                  fontWeight: 900,
                  textTransform: "uppercase",
                  letterSpacing: "0.025em",
                  color,
                  transform: isActive ? "scale(1.06)" : "scale(1.0)",
                  textShadow: "0 4px 12px rgba(0,0,0,0.95)",
                }}
              >
                {w.word}
              </span>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// MAIN DYNAMIC BLOCK COMPOSITION (Renders any contiguous slice + captions!)
// ---------------------------------------------------------------------------
const TaumSaukBlock: React.FC<BlockCompositionProps> = ({
  blockStartFrame,
  scenes,
  captions,
  transparent = false,
}) => {
  const localFrame = useCurrentFrame();
  const globalFrame = blockStartFrame + localFrame;

  return (
    <AbsoluteFill style={{ backgroundColor: transparent ? "transparent" : C.bg }}>
      {!transparent &&
        scenes.map((sc) => (
          <Sequence
            key={sc.id}
            from={sc.startFrame - blockStartFrame}
            durationInFrames={sc.durationInFrames}
          >
            {sc.module === "NANO_STILL" && <AnimatedNanoStill16x9 scene={sc} />}
            {sc.module === "LIVE_WHITEBOARD" && <LiveWhiteboard16x9 scene={sc} />}
            {sc.module === "CONCEPT_3D" && <Concept3D16x9 scene={sc} />}
            {sc.module === "EXPLAINER_MAP" && <ExplainerMap16x9 scene={sc} />}
            {sc.isChapterStart && <ChapterPill label={sc.sectionLabel} />}
          </Sequence>
        ))}
      <KineticCaptions16x9 captions={captions} globalFrame={globalFrame} />
    </AbsoluteFill>
  );
};

const Root: React.FC = () => (
  <>
    <Composition
      id="TaumSaukBlock"
      component={TaumSaukBlock as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={300}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{
        blockStartFrame: 0,
        blockDurationInFrames: 300,
        scenes: [],
        captions: [],
        transparent: false,
      }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(1, Number((props as unknown as BlockCompositionProps).blockDurationInFrames) || 300),
      })}
    />
  </>
);

registerRoot(Root);
