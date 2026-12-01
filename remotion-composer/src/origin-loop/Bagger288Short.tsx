import React from "react";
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

export interface CaptionOverlayProps {
  captions: WordCaption[];
}

// Origin Loop Brand Tokens (styles/origin-loop.yaml)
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
  soil: "#4A3525",
  soilDark: "#2E2016",
  grass: "#2D9A4E",
  steel: "#64748B",
  steelDark: "#334155",
  steelLight: "#CBD5E1",
};

const METRIC_RE =
  /^([\$€£¥~]?\d[\d,\.\-–]*([%°\+kKmMbBtT]|[\u00A0 ]?(TONS?|TON|KM|M|BAR|DM))?|1978|2001|2001:|288|61,|13,500-TON|1\.71|96|220|15M)$/i;

const EMPHASIS_WORDS = new Set([
  "MONSTER",
  "TWENTY-TWO",
  "KILOMETRES",
  "BOLT?",
  "HIGHWAY",
  "WALK",
  "IT.",
  "BAGGER",
  "SKYSCRAPER",
  "FOOTBALL",
  "FIELDS,",
  "CRAWLING",
  "HAMBACH",
  "GARZWEILER.",
  "SEVENTY",
  "AUTOBAHN",
  "RAILWAY",
  "ERFT",
  "STEEL",
  "PIPES",
  "SINK",
  "TWELVE",
  "TRACKS",
  "BAR.",
  "GRASS",
  "SHALLOWER",
  "FOOT.",
  "FIFTEEN",
  "MILLION",
  "WHOLE",
  "CHEAPER",
  "APART.",
]);

// ---------------------------------------------------------------------------
// Shared Blueprint Grid Background (9:16 1080x1920)
// ---------------------------------------------------------------------------
const BlueprintGridBg: React.FC = () => (
  <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
    <defs>
      <pattern id="b288-grid-sm" width="45" height="45" patternUnits="userSpaceOnUse">
        <path d="M 45 0 L 0 0 0 45" fill="none" stroke="rgba(56,189,248,0.07)" strokeWidth="1" />
      </pattern>
      <pattern id="b288-grid-lg" width="225" height="225" patternUnits="userSpaceOnUse">
        <rect width="225" height="225" fill="url(#b288-grid-sm)" />
        <path d="M 225 0 L 0 0 0 225" fill="none" stroke="rgba(56,189,248,0.16)" strokeWidth="1.5" />
      </pattern>
      <radialGradient id="b288-rad" cx="46%" cy="40%" r="68%">
        <stop offset="0%" stopColor="#0C2436" stopOpacity="0.9" />
        <stop offset="100%" stopColor={C.bg} stopOpacity="1" />
      </radialGradient>
    </defs>
    <rect width={1080} height={1920} fill="url(#b288-rad)" />
    <rect width={1080} height={1920} fill="url(#b288-grid-lg)" />
  </svg>
);

// ---------------------------------------------------------------------------
// Reusable Safe-Zone Header Strip (strictly inside y=280..410, x=84..900)
// ---------------------------------------------------------------------------
const SceneHeader: React.FC<{
  kicker: string;
  headline: string;
  accent?: string;
  appearFrame?: number;
}> = ({ kicker, headline, accent = C.cyan, appearFrame = 0 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < appearFrame) return null;
  const p = spring({ frame: frame - appearFrame, fps, config: { damping: 18, stiffness: 150 } });
  return (
    <div
      style={{
        position: "absolute",
        left: 84,
        top: 282,
        width: 820,
        opacity: p,
        transform: `translateY(${interpolate(p, [0, 1], [-18, 0]).toFixed(1)}px)`,
      }}
    >
      <div
        style={{
          display: "inline-block",
          padding: "7px 16px",
          borderRadius: 8,
          backgroundColor: "rgba(11,59,69,0.75)",
          border: `2px solid ${accent}`,
          fontFamily: "JetBrains Mono, monospace",
          fontSize: 20,
          fontWeight: 800,
          color: accent,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
        }}
      >
        {kicker}
      </div>
      <div
        style={{
          fontFamily: "Montserrat, Inter, sans-serif",
          fontSize: 48,
          fontWeight: 900,
          color: C.white,
          lineHeight: 1.1,
          marginTop: 12,
          textShadow: "0 4px 20px rgba(0,0,0,0.8)",
        }}
      >
        {headline}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 1. ANIMATED NANO STILL (Smooth 2.5D parallax motion — ZERO static holds!)
// ---------------------------------------------------------------------------
interface AnimatedStillProps {
  src: string;
  scaleRange: [number, number];
  txRange: [number, number];
  tyRange: [number, number];
  badgeTitle?: string;
  badgeSub?: string;
  badgeAppearFrame?: number;
  accentColor?: string;
  showScaleCaliper?: boolean;
  showBootCallout?: boolean;
}

const AnimatedNanoStill: React.FC<AnimatedStillProps> = ({
  src,
  scaleRange,
  txRange,
  tyRange,
  badgeTitle,
  badgeSub,
  badgeAppearFrame = 12,
  accentColor = C.yellow,
  showScaleCaliper = false,
  showBootCallout = false,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const t = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const eased = 1 - Math.pow(1 - t, 2.0);
  const sc = interpolate(eased, [0, 1], scaleRange);
  const tx = interpolate(eased, [0, 1], txRange);
  const ty = interpolate(eased, [0, 1], tyRange);

  const badgeIn = spring({
    frame: Math.max(0, frame - badgeAppearFrame),
    fps,
    config: { damping: 16, stiffness: 145 },
  });
  const calDraw = interpolate(frame, [8, 42], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const sheenX = interpolate(t, [0, 1], [-320, 1280]);

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg, overflow: "hidden" }}>
      <Img
        src={staticFile(src)}
        style={{
          width: 1080,
          height: 1920,
          objectFit: "cover",
          transform: `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`,
          transformOrigin: "50% 50%",
        }}
      />
      {/* Top/Bottom cinema vignette gradient for mobile readability */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(7,11,20,0.52) 0%, rgba(7,11,20,0.0) 24%, rgba(7,11,20,0.08) 62%, rgba(7,11,20,0.78) 100%)",
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: sheenX,
          width: 240,
          background:
            "linear-gradient(90deg, rgba(255,212,0,0) 0%, rgba(255,212,0,0.08) 50%, rgba(255,212,0,0) 100%)",
          transform: "skewX(-14deg)",
          pointerEvents: "none",
        }}
      />

      {/* Scene 02: Vertical Steel Truss Height Caliper */}
      {showScaleCaliper && frame >= 8 && (
        <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
          <line
            x1="120"
            y1="1180"
            x2="120"
            y2={1180 - 680 * calDraw}
            stroke={C.yellow}
            strokeWidth="4"
            strokeDasharray="10 8"
          />
          <line x1="98" y1="1180" x2="142" y2="1180" stroke={C.yellow} strokeWidth="4" />
          <line
            x1="98"
            y1={1180 - 680 * calDraw}
            x2="142"
            y2={1180 - 680 * calDraw}
            stroke={C.yellow}
            strokeWidth="4"
          />
          {frame >= 22 && (
            <g opacity={interpolate(frame, [22, 34], [0, 1], { extrapolateRight: "clamp" })}>
              <rect x="148" y="545" width="270" height="82" rx="12" fill="rgba(7,11,20,0.88)" stroke={C.orange} strokeWidth="3" />
              <text x="168" y="582" fill={C.orange} fontFamily="Montserrat, sans-serif" fontSize="30" fontWeight="900">
                13,500 TONS
              </text>
              <text x="168" y="612" fill={C.cyan} fontFamily="JetBrains Mono, monospace" fontSize="18" fontWeight="700">
                ZERO DISMANTLING
              </text>
            </g>
          )}
        </svg>
      )}

      {/* Scene 13: Ground-Level Boot vs Track Callout Rings */}
      {showBootCallout && frame >= 10 && (
        <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
          {/* Deep boot print highlight ring (lower-left) */}
          <g opacity={interpolate(frame, [10, 22], [0, 1], { extrapolateRight: "clamp" })}>
            <circle cx="320" cy="1160" r={46 + 5 * Math.sin(frame * 0.25)} fill="none" stroke={C.crimson} strokeWidth="4" />
            <rect x="88" y="990" width="295" height="72" rx="12" fill="rgba(7,11,20,0.9)" stroke={C.crimson} strokeWidth="3" />
            <text x="108" y="1024" fill={C.crimson} fontFamily="Montserrat, sans-serif" fontSize="24" fontWeight="900">
              HUMAN BOOT
            </text>
            <text x="108" y="1049" fill={C.white} fontFamily="JetBrains Mono, monospace" fontSize="17" fontWeight="700">
              DEEPER MUD IMPRINT
            </text>
          </g>
          {/* Shallow crawler track mark ring (center-right) */}
          {frame >= 22 && (
            <g opacity={interpolate(frame, [22, 34], [0, 1], { extrapolateRight: "clamp" })}>
              <circle cx="660" cy="1080" r={50 + 5 * Math.sin(frame * 0.25 + 1.5)} fill="none" stroke={C.cyan} strokeWidth="4" />
              <rect x="520" y="885" width="365" height="72" rx="12" fill="rgba(7,11,20,0.9)" stroke={C.cyan} strokeWidth="3" />
              <text x="540" y="919" fill={C.cyan} fontFamily="Montserrat, sans-serif" fontSize="24" fontWeight="900">
                BAGGER 288 TRACK
              </text>
              <text x="540" y="944" fill={C.yellow} fontFamily="JetBrains Mono, monospace" fontSize="17" fontWeight="700">
                1.71 BAR · GRASS INTACT
              </text>
            </g>
          )}
        </svg>
      )}

      {/* Clean Timed Spec Stamp in Top Safe Zone */}
      {badgeTitle && frame >= badgeAppearFrame && (
        <div
          style={{
            position: "absolute",
            left: 84,
            top: 288,
            opacity: badgeIn,
            transform: `translateY(${interpolate(badgeIn, [0, 1], [-16, 0]).toFixed(1)}px)`,
            backgroundColor: "rgba(7,11,20,0.88)",
            borderLeft: `6px solid ${accentColor}`,
            borderRadius: "6px 14px 14px 6px",
            padding: "16px 26px",
            boxShadow: "0 14px 36px rgba(0,0,0,0.65)",
          }}
        >
          <div
            style={{
              fontFamily: "Montserrat, sans-serif",
              fontSize: 32,
              fontWeight: 900,
              color: accentColor,
              letterSpacing: "0.02em",
            }}
          >
            {badgeTitle}
          </div>
          {badgeSub && (
            <div
              style={{
                fontFamily: "JetBrains Mono, monospace",
                fontSize: 19,
                fontWeight: 700,
                color: C.white,
                marginTop: 4,
              }}
            >
              {badgeSub}
            </div>
          )}
        </div>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 2. SCENE 04 (120f): LIVE_WHITEBOARD — 96 m Bagger 288 vs 30-Story Skyscraper
// Word triggers (scene starts f=255):
//   local f=10 (f=265) "Krupp" / f=20 (f=275) "1978" -> Header & KRUPP stamp
//   local f=61 (f=316) "Bagger 288" -> Bagger 288 silhouette rises
//   local f=89 (f=344) "ninety-six metres" -> 96 m dimension beam locks
// ---------------------------------------------------------------------------
const Scene04HeightScale: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const bldgRise = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 16, stiffness: 100 } });
  const baggerRise = spring({ frame: Math.max(0, frame - 24), fps, config: { damping: 15, stiffness: 95 } });
  const heightLock = spring({ frame: Math.max(0, frame - 82), fps, config: { damping: 14, stiffness: 160 } });
  const wheelAngle = frame * 1.4;

  const baseLineY = 1230;
  const maxHeightPx = 620; // represents 96 m

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />
      <SceneHeader
        kicker="1978 · KRUPP GERMANY"
        headline="A 30-STORY SKYSCRAPER ON TRACKS"
        accent={C.yellow}
        appearFrame={0}
      />

      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        {/* Ground datum */}
        <line x1="84" y1={baseLineY} x2="910" y2={baseLineY} stroke={C.cyan} strokeWidth="3" />
        {[0, 25, 50, 75, 96].map((m) => {
          const y = baseLineY - (m / 96) * maxHeightPx;
          return (
            <g key={m}>
              <line x1="84" y1={y} x2="900" y2={y} stroke="rgba(56,189,248,0.16)" strokeWidth="1.5" strokeDasharray="8 8" />
              <text x="86" y={y - 6} fill={C.muted} fontFamily="JetBrains Mono, monospace" fontSize="17" fontWeight="700">
                {m}m
              </text>
            </g>
          );
        })}

        {/* LEFT: 30-Story Skyscraper (96 m reference) */}
        <g transform={`translate(0, ${((1 - bldgRise) * 180).toFixed(1)})`} opacity={bldgRise}>
          <rect x="155" y={baseLineY - maxHeightPx} width="175" height={maxHeightPx} rx="6" fill="#0F2942" stroke={C.cyan} strokeWidth="3" />
          {/* Lit office window floors */}
          {Array.from({ length: 15 }).map((_, row) => (
            <g key={row}>
              {[0, 1, 2, 3].map((col) => (
                <rect
                  key={col}
                  x={175 + col * 37}
                  y={baseLineY - maxHeightPx + 24 + row * 38}
                  width="22"
                  height="18"
                  rx="2"
                  fill={(row + col) % 3 === 0 ? C.yellow : "rgba(56,189,248,0.45)"}
                  opacity={(row + col) % 3 === 0 ? 0.85 : 0.65}
                />
              ))}
            </g>
          ))}
          <text x="242" y={baseLineY + 42} textAnchor="middle" fill={C.cyan} fontFamily="Montserrat, sans-serif" fontSize="24" fontWeight="900">
            30 STORIES
          </text>
          <text x="242" y={baseLineY + 68} textAnchor="middle" fill={C.muted} fontFamily="JetBrains Mono, monospace" fontSize="18" fontWeight="700">
            ~96 METRES
          </text>
        </g>

        {/* RIGHT: Detailed Colored Bagger 288 Elevation (96 m) */}
        <g transform={`translate(0, ${((1 - baggerRise) * 200).toFixed(1)})`} opacity={baggerRise}>
          {/* 12-track crawler base */}
          <rect x="465" y={baseLineY - 46} width="260" height="44" rx="20" fill={C.steelDark} stroke={C.steelLight} strokeWidth="3" />
          {[0, 1, 2, 3, 4, 5].map((k) => (
            <circle key={k} cx={492 + k * 41} cy={baseLineY - 24} r="12" fill={C.panel} stroke={C.orange} strokeWidth="2.5" />
          ))}
          {/* Turntable & machinery house */}
          <rect x="515" y={baseLineY - 145} width="165" height="98" rx="8" fill="#1E293B" stroke={C.cyan} strokeWidth="3" />
          <rect x="535" y={baseLineY - 122} width="45" height="32" rx="4" fill={C.yellow} opacity="0.85" />
          {/* Main A-frame steel lattice mast reaching 96m! */}
          <polygon
            points={`545,${baseLineY - 145} 615,${baseLineY - maxHeightPx} 655,${baseLineY - maxHeightPx} 668,${baseLineY - 145}`}
            fill="rgba(51,65,85,0.75)"
            stroke={C.steelLight}
            strokeWidth="4"
          />
          {/* Cross bracing */}
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const y1 = baseLineY - 170 - i * 74;
            const y2 = y1 - 74;
            return (
              <g key={i}>
                <line x1="560" y1={y1} x2="652" y2={y2} stroke={C.cyan} strokeWidth="2.5" opacity="0.7" />
                <line x1="652" y1={y1} x2="560" y2={y2} stroke={C.cyan} strokeWidth="2.5" opacity="0.7" />
              </g>
            );
          })}
          {/* Bucket-wheel boom extending right */}
          <polygon
            points={`635,${baseLineY - 250} 825,${baseLineY - 385} 825,${baseLineY - 345} 645,${baseLineY - 205}`}
            fill="#1E293B"
            stroke={C.steelLight}
            strokeWidth="3.5"
          />
          {/* Tension cables from 96m mast peak to wheel */}
          <line x1="645" y1={baseLineY - maxHeightPx + 10} x2="825" y2={baseLineY - 385} stroke={C.yellow} strokeWidth="3" />
          <line x1="620" y1={baseLineY - maxHeightPx + 10} x2="430" y2={baseLineY - 230} stroke={C.yellow} strokeWidth="2.5" />
          {/* Counterweight boom left */}
          <polygon
            points={`530,${baseLineY - 210} 420,${baseLineY - 245} 420,${baseLineY - 205} 530,${baseLineY - 165}`}
            fill="#1E293B"
            stroke={C.steelLight}
            strokeWidth="3"
          />
          {/* Rotating 21.6m Bucket Wheel */}
          <g transform={`translate(822, ${baseLineY - 365}) rotate(${wheelAngle.toFixed(1)})`}>
            <circle cx="0" cy="0" r="66" fill="rgba(15,23,42,0.9)" stroke={C.orange} strokeWidth="6" />
            <circle cx="0" cy="0" r="24" fill={C.steelDark} stroke={C.yellow} strokeWidth="3" />
            {Array.from({ length: 12 }).map((_, b) => {
              const ang = (b * 30 * Math.PI) / 180;
              return (
                <g key={b} transform={`rotate(${b * 30})`}>
                  <line x1="24" y1="0" x2="64" y2="0" stroke={C.steelLight} strokeWidth="2.5" />
                  <rect x="64" y="-9" width="16" height="18" rx="3" fill={C.yellow} stroke={C.bg} strokeWidth="1.5" />
                </g>
              );
            })}
          </g>
          <text x="615" y={baseLineY + 42} textAnchor="middle" fill={C.yellow} fontFamily="Montserrat, sans-serif" fontSize="26" fontWeight="900">
            BAGGER 288
          </text>
          <text x="615" y={baseLineY + 68} textAnchor="middle" fill={C.orange} fontFamily="JetBrains Mono, monospace" fontSize="19" fontWeight="800">
            96 m TALL · 13,500 T
          </text>
        </g>

        {/* Synced 96 m Peak Height Beam (mounts strictly at local f=82 near 'ninety-six metres') */}
        {frame >= 82 && (
          <g opacity={heightLock}>
            <line x1="155" y1={baseLineY - maxHeightPx} x2="860" y2={baseLineY - maxHeightPx} stroke={C.orange} strokeWidth="4" strokeDasharray="12 6" />
            <rect x="348" y={baseLineY - maxHeightPx - 62} width="230" height="52" rx="10" fill={C.orange} />
            <text x="463" y={baseLineY - maxHeightPx - 27} textAnchor="middle" fill={C.bg} fontFamily="Montserrat, sans-serif" fontSize="28" fontWeight="900">
              96 METRES
            </text>
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 3. SCENE 05 (109f): LIVE_WHITEBOARD — 220 m Length vs Two Football Fields
// Word triggers (scene starts f=375):
//   local f=16 (f=391) "thirty-story skyscraper" -> Top spec pill
//   local f=64 (f=439) "longer" -> Bagger 288 220m bar extends across pitches
//   local f=84 (f=459) "two football fields" -> Both pitches flash emerald + 220m lock
// ---------------------------------------------------------------------------
const Scene05LengthScale: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const pitchIn = spring({ frame: Math.max(0, frame - 6), fps, config: { damping: 17, stiffness: 120 } });
  const barProg = interpolate(frame, [38, 86], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const badgePop = spring({ frame: Math.max(0, frame - 78), fps, config: { damping: 14, stiffness: 165 } });

  const pitchX = 112;
  const pitchW = 735; // represents 210 m (2 x 105 m)
  const baggerW = 770; // represents 220 m!

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />
      <SceneHeader
        kicker="OVERHEAD FOOTPRINT COMPARISON"
        headline="LONGER THAN TWO FOOTBALL FIELDS"
        accent={C.green}
        appearFrame={0}
      />

      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        {/* TWO EMERALD SOCCER PITCHES SIDE-BY-SIDE (2 x 105 m = 210 m) */}
        <g opacity={pitchIn} transform={`translate(0, ${((1 - pitchIn) * 35).toFixed(1)})`}>
          {[0, 1].map((idx) => {
            const x0 = pitchX + idx * (pitchW / 2 + 6);
            const w = pitchW / 2 - 3;
            const y0 = 620;
            const h = 230;
            return (
              <g key={idx}>
                <rect x={x0} y={y0} width={w} height={h} rx="8" fill="#0F4D2A" stroke={C.green} strokeWidth="3.5" />
                {/* Mowed turf stripes */}
                {[0, 1, 2, 3, 4].map((s) => (
                  <rect
                    key={s}
                    x={x0 + s * (w / 5)}
                    y={y0 + 2}
                    width={w / 10}
                    height={h - 4}
                    fill="rgba(34,197,94,0.14)"
                  />
                ))}
                {/* Center line & circle */}
                <line x1={x0 + w / 2} y1={y0} x2={x0 + w / 2} y2={y0 + h} stroke="rgba(255,255,255,0.65)" strokeWidth="2.5" />
                <circle cx={x0 + w / 2} cy={y0 + h / 2} r="32" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="2.5" />
                {/* Penalty boxes */}
                <rect x={x0} y={y0 + 55} width="44" height="120" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="2" />
                <rect x={x0 + w - 44} y={y0 + 55} width="44" height="120" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="2" />
                <text x={x0 + w / 2} y={y0 - 16} textAnchor="middle" fill={C.green} fontFamily="JetBrains Mono, monospace" fontSize="20" fontWeight="800">
                  FIELD #{idx + 1} · 105 m
                </text>
              </g>
            );
          })}
          {/* Combined 210 m bracket */}
          <line x1={pitchX} y1="882" x2={pitchX + pitchW} y2="882" stroke={C.green} strokeWidth="3" />
          <text x={pitchX + pitchW / 2} y="914" textAnchor="middle" fill={C.white} fontFamily="JetBrains Mono, monospace" fontSize="22" fontWeight="800">
            2 FOOTBALL FIELDS = 210 METRES
          </text>
        </g>

        {/* BAGGER 288 220 m TOP-DOWN ENGINEERING PROFILE */}
        <g transform="translate(0, 995)">
          <rect
            x={pitchX}
            y="45"
            width={baggerW * barProg}
            height="120"
            rx="16"
            fill="rgba(11,22,40,0.94)"
            stroke={C.orange}
            strokeWidth="4"
          />
          {barProg > 0.2 && (
            <g opacity={Math.min(1, (barProg - 0.2) * 2)}>
              {/* Conveyor & counterweight spine */}
              <rect x={pitchX + 36} y="88" width={Math.max(20, (baggerW - 140) * barProg)} height="34" rx="6" fill={C.steelDark} stroke={C.cyan} strokeWidth="2.5" />
              {/* Central 12-track crawler deck */}
              <rect x={pitchX + 275} y="58" width="160" height="94" rx="10" fill="#1E293B" stroke={C.yellow} strokeWidth="3" />
              {/* 21.6 m Bucket Wheel at front tip */}
              <circle cx={pitchX + baggerW * barProg - 44} cy="105" r="40" fill={C.panel} stroke={C.orange} strokeWidth="6" />
              <circle cx={pitchX + baggerW * barProg - 44} cy="105" r="14" fill={C.yellow} />
            </g>
          )}
          {/* 220 m Measurement Callout Bar */}
          {frame >= 60 && (
            <g opacity={interpolate(frame, [60, 74], [0, 1], { extrapolateRight: "clamp" })}>
              <line x1={pitchX} y1="200" x2={pitchX + baggerW} y2="200" stroke={C.yellow} strokeWidth="4" />
              <line x1={pitchX} y1="184" x2={pitchX} y2="216" stroke={C.yellow} strokeWidth="4" />
              <line x1={pitchX + baggerW} y1="184" x2={pitchX + baggerW} y2="216" stroke={C.yellow} strokeWidth="4" />
              <rect x={pitchX + 215} y="220" width="340" height="62" rx="12" fill={C.orange} transform={`scale(${badgePop.toFixed(3)})`} style={{ transformOrigin: `${pitchX + 385}px 251px` }} />
              <text x={pitchX + 385} y="261" textAnchor="middle" fill={C.bg} fontFamily="Montserrat, sans-serif" fontSize="32" fontWeight="900">
                220 METRES LONG
              </text>
            </g>
          )}
        </g>
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 4. SCENES 07 & 08 (200f): EXPLAINER_MAP — Real d3-geo Rhineland 22km Route
// Continuous 2-beat geography:
//   Beat 1 (local f=0..82): Germany/NRW context -> Hambach (50.90N, 6.50E) -> Garzweiler (51.03N, 6.52E), 0->22 KM
//   Beat 2 (local f=82..200): Zoom into Bergheim/Bedburg crossing corridor:
//     local f=82 (f=626) "Seventy workers" -> 70 WORKERS · 3 WEEKS badge
//     local f=143 (f=687) "Autobahn 61" -> AUTOBAHN 61 pulsing marker
//     local f=180 (f=724) "railway line" -> RAILWAY LINE + RIVER ERFT markers
// ---------------------------------------------------------------------------
const Scene07And08RhinelandMap: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Build real d3-geo Germany land context using world-atlas
  const countries = React.useMemo(() => {
    const fc = topojson.feature(
      worldAtlas as unknown as Parameters<typeof topojson.feature>[0],
      (worldAtlas as unknown as { objects: { countries: Parameters<typeof topojson.feature>[1] } }).objects.countries
    ) as unknown as GeoJSON.FeatureCollection;
    return fc;
  }, []);

  // Smooth zoom from Beat 1 (Rhineland region) into Beat 2 (Crossing corridor)
  const zoomP = interpolate(frame, [74, 118], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const zoomEased = zoomP * zoomP * (3 - 2 * zoomP);

  // Project coordinates strictly via d3-geo Mercator centered on Hambach-Garzweiler corridor
  const scale = interpolate(zoomEased, [0, 1], [62000, 132000]);
  const centerLon = interpolate(zoomEased, [0, 1], [6.54, 6.57]);
  const centerLat = interpolate(zoomEased, [0, 1], [50.96, 50.968]);

  const projection = d3Geo
    .geoMercator()
    .center([centerLon, centerLat])
    .scale(scale)
    .translate([490, 910]);

  const pathGen = d3Geo.geoPath(projection);

  // Real verified geographic waypoints (Hambach -> Elsdorf -> Bergheim/Erft/A61 -> Bedburg -> Garzweiler)
  const routeGeo: [number, number][] = [
    [6.502, 50.908], // Tagebau Hambach
    [6.535, 50.928], // East of Elsdorf
    [6.565, 50.946], // Approach to Autobahn 61
    [6.588, 50.962], // Autobahn 61 crossing near Bergheim
    [6.596, 50.974], // Railway line crossing
    [6.582, 50.989], // River Erft crossing
    [6.555, 51.008], // Bedburg farmland corridor
    [6.525, 51.032], // Tagebau Garzweiler
  ];

  // Autobahn 61 real alignment (NW-SE through Bergheim/Bedburg)
  const a61Geo: [number, number][] = [
    [6.44, 51.06],
    [6.52, 51.01],
    [6.588, 50.962],
    [6.66, 50.91],
    [6.74, 50.86],
  ];

  // River Erft winding alignment
  const erftGeo: [number, number][] = [
    [6.68, 50.90],
    [6.63, 50.94],
    [6.60, 50.972],
    [6.582, 50.989],
    [6.56, 51.02],
    [6.59, 51.06],
  ];

  // Regional railway line alignment
  const railGeo: [number, number][] = [
    [6.46, 50.95],
    [6.54, 50.962],
    [6.596, 50.974],
    [6.67, 50.99],
  ];

  const toPath = (pts: [number, number][]) =>
    pts
      .map((p, i) => {
        const xy = projection(p) || [0, 0];
        return `${i === 0 ? "M" : "L"} ${xy[0].toFixed(1)} ${xy[1].toFixed(1)}`;
      })
      .join(" ");

  const routeProg = interpolate(frame, [26, 78], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const kmVal = (routeProg * 22.0).toFixed(1);

  const pHambach = projection(routeGeo[0]) || [0, 0];
  const pGarzweiler = projection(routeGeo[routeGeo.length - 1]) || [0, 0];
  const pA61 = projection([6.588, 50.962]) || [0, 0];
  const pRail = projection([6.596, 50.974]) || [0, 0];
  const pErft = projection([6.582, 50.989]) || [0, 0];

  // Current excavator dot moving smoothly along the 22 km corridor
  const segFloat = routeProg * (routeGeo.length - 1);
  const segIdx = Math.min(routeGeo.length - 2, Math.floor(segFloat));
  const segT = segFloat - segIdx;
  const curLon = routeGeo[segIdx][0] + (routeGeo[segIdx + 1][0] - routeGeo[segIdx][0]) * segT;
  const curLat = routeGeo[segIdx][1] + (routeGeo[segIdx + 1][1] - routeGeo[segIdx][1]) * segT;
  const pCur = projection([curLon, curLat]) || [0, 0];

  const showCrew = frame >= 82;
  const showA61 = frame >= 134;
  const showRail = frame >= 170;
  const showErft = frame >= 184;

  const crewPop = spring({ frame: Math.max(0, frame - 82), fps, config: { damping: 16, stiffness: 140 } });

  return (
    <AbsoluteFill style={{ backgroundColor: "#060D1A" }}>
      {/* Topographic Map Canvas */}
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <radialGradient id="map-glow" cx="48%" cy="48%" r="55%">
            <stop offset="0%" stopColor="#0E2A3F" />
            <stop offset="100%" stopColor="#050A14" />
          </radialGradient>
        </defs>
        <rect width={1080} height={1920} fill="url(#map-glow)" />

        {/* Real d3-geo country base geometry */}
        {countries.features.map((feat, i) => (
          <path
            key={i}
            d={pathGen(feat) || ""}
            fill="#0A1A2B"
            stroke="rgba(56,189,248,0.22)"
            strokeWidth="1.5"
          />
        ))}

        {/* Topographic lat/lon grid */}
        {[6.45, 6.50, 6.55, 6.60, 6.65].map((lon) => {
          const p1 = projection([lon, 50.85]) || [0, 0];
          const p2 = projection([lon, 51.10]) || [0, 0];
          return <line key={lon} x1={p1[0]} y1={p1[1]} x2={p2[0]} y2={p2[1]} stroke="rgba(56,189,248,0.1)" strokeWidth="1.2" />;
        })}
        {[50.90, 50.95, 51.00, 51.05].map((lat) => {
          const p1 = projection([6.35, lat]) || [0, 0];
          const p2 = projection([6.80, lat]) || [0, 0];
          return <line key={lat} x1={p1[0]} y1={p1[1]} x2={p2[0]} y2={p2[1]} stroke="rgba(56,189,248,0.1)" strokeWidth="1.2" />;
        })}

        {/* Hambach & Garzweiler Open-Pit Mine Terraced Rings */}
        <g>
          <ellipse cx={pHambach[0]} cy={pHambach[1]} rx={58 + zoomEased * 32} ry={40 + zoomEased * 22} fill="rgba(255,122,0,0.16)" stroke={C.orange} strokeWidth="2.5" strokeDasharray="6 4" />
          <ellipse cx={pGarzweiler[0]} cy={pGarzweiler[1]} rx={62 + zoomEased * 34} ry={44 + zoomEased * 24} fill="rgba(56,189,248,0.14)" stroke={C.cyan} strokeWidth="2.5" strokeDasharray="6 4" />
        </g>

        {/* REAL INFRASTRUCTURE LAYERS: River Erft, Autobahn 61, Railway Line */}
        <path d={toPath(erftGeo)} fill="none" stroke="#0EA5E9" strokeWidth={showErft ? 12 : 8} strokeLinecap="round" opacity={showErft ? 0.95 : 0.65} />
        <path d={toPath(a61Geo)} fill="none" stroke={showA61 ? C.crimson : "#64748B"} strokeWidth={showA61 ? 9 : 6} strokeLinecap="round" />
        <path d={toPath(railGeo)} fill="none" stroke={showRail ? C.yellow : "#94A3B8"} strokeWidth="4.5" strokeDasharray="10 8" />

        {/* THE 22 KM EXCAVATOR ROUTE VECTOR */}
        <path
          d={toPath(routeGeo)}
          fill="none"
          stroke={C.orange}
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.28"
          pathLength={100}
          strokeDasharray="100"
          strokeDashoffset={(1 - routeProg) * 100}
        />
        <path
          d={toPath(routeGeo)}
          fill="none"
          stroke={C.yellow}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={100}
          strokeDasharray="100"
          strokeDashoffset={(1 - routeProg) * 100}
        />

        {/* Moving Bagger 288 Marker */}
        <circle cx={pCur[0]} cy={pCur[1]} r={16 + 4 * Math.sin(frame * 0.3)} fill="rgba(255,212,0,0.3)" />
        <circle cx={pCur[0]} cy={pCur[1]} r="9" fill={C.yellow} stroke={C.bg} strokeWidth="3" />

        {/* Hambach Origin Pin (non-colliding left offset) */}
        {frame >= 26 && (
          <g>
            <circle cx={pHambach[0]} cy={pHambach[1]} r="9" fill={C.orange} stroke={C.white} strokeWidth="3" />
            <rect x={Math.max(86, pHambach[0] - 255)} y={pHambach[1] - 26} width="230" height="52" rx="10" fill="rgba(7,11,20,0.92)" stroke={C.orange} strokeWidth="2.5" />
            <text x={Math.max(86, pHambach[0] - 255) + 16} y={pHambach[1] + 6} fill={C.orange} fontFamily="Montserrat, sans-serif" fontSize="22" fontWeight="900">
              HAMBACH MINE
            </text>
          </g>
        )}

        {/* Garzweiler Destination Pin */}
        {frame >= 48 && (
          <g>
            <circle cx={pGarzweiler[0]} cy={pGarzweiler[1]} r="9" fill={C.cyan} stroke={C.white} strokeWidth="3" />
            <rect x={Math.max(86, pGarzweiler[0] - 265)} y={pGarzweiler[1] - 28} width="242" height="52" rx="10" fill="rgba(7,11,20,0.92)" stroke={C.cyan} strokeWidth="2.5" />
            <text x={Math.max(86, pGarzweiler[0] - 265) + 16} y={pGarzweiler[1] + 5} fill={C.cyan} fontFamily="Montserrat, sans-serif" fontSize="22" fontWeight="900">
              GARZWEILER
            </text>
          </g>
        )}

        {/* BEAT 2 PULSING OBSTACLE PINS (Strict non-overlapping stacked callouts on left side) */}
        {showA61 && (
          <g>
            <circle cx={pA61[0]} cy={pA61[1]} r={24 + 5 * Math.sin(frame * 0.3)} fill="none" stroke={C.crimson} strokeWidth="4" />
            <circle cx={pA61[0]} cy={pA61[1]} r="8" fill={C.crimson} />
            <line x1={pA61[0] - 12} y1={pA61[1]} x2="365" y2="1040" stroke={C.crimson} strokeWidth="3" />
            <rect x="86" y="1008" width="280" height="62" rx="10" fill="rgba(7,11,20,0.94)" stroke={C.crimson} strokeWidth="3" />
            <text x="104" y="1038" fill={C.crimson} fontFamily="Montserrat, sans-serif" fontSize="22" fontWeight="900">
              AUTOBAHN 61
            </text>
            <text x="104" y="1060" fill={C.white} fontFamily="JetBrains Mono, monospace" fontSize="15" fontWeight="700">
              CLOSED · GRAVEL CUSHION
            </text>
          </g>
        )}

        {showRail && (
          <g>
            <circle cx={pRail[0]} cy={pRail[1]} r={22 + 5 * Math.sin(frame * 0.3 + 1)} fill="none" stroke={C.yellow} strokeWidth="4" />
            <circle cx={pRail[0]} cy={pRail[1]} r="8" fill={C.yellow} />
            <line x1={pRail[0] - 12} y1={pRail[1]} x2="365" y2="915" stroke={C.yellow} strokeWidth="3" />
            <rect x="86" y="885" width="280" height="58" rx="10" fill="rgba(7,11,20,0.94)" stroke={C.yellow} strokeWidth="3" />
            <text x="104" y="922" fill={C.yellow} fontFamily="Montserrat, sans-serif" fontSize="22" fontWeight="900">
              RAILWAY LINE
            </text>
          </g>
        )}

        {showErft && (
          <g>
            <circle cx={pErft[0]} cy={pErft[1]} r={24 + 5 * Math.sin(frame * 0.3 + 2)} fill="none" stroke={C.cyan} strokeWidth="4" />
            <circle cx={pErft[0]} cy={pErft[1]} r="8" fill={C.cyan} />
            <line x1={pErft[0] - 12} y1={pErft[1]} x2="365" y2="795" stroke={C.cyan} strokeWidth="3" />
            <rect x="86" y="762" width="280" height="62" rx="10" fill="rgba(7,11,20,0.94)" stroke={C.cyan} strokeWidth="3" />
            <text x="104" y="792" fill={C.cyan} fontFamily="Montserrat, sans-serif" fontSize="22" fontWeight="900">
              RIVER ERFT
            </text>
            <text x="104" y="814" fill={C.white} fontFamily="JetBrains Mono, monospace" fontSize="15" fontWeight="700">
              STEEL PIPE EMBANKMENT
            </text>
          </g>
        )}
      </svg>

      {/* Top Safe-Zone Telemetry Header */}
      <SceneHeader
        kicker="FEBRUARY 2001 · RHINELAND, GERMANY"
        headline={showCrew ? "70 WORKERS · 3 WEEKS" : "THE 22 KM OVERLAND MARCH"}
        accent={showCrew ? C.orange : C.yellow}
        appearFrame={0}
      />

      {/* Live Odometer Pill (upper-right inside x<=895 safe zone) */}
      <div
        style={{
          position: "absolute",
          left: 84,
          top: 470,
          display: "flex",
          gap: 16,
          opacity: showCrew ? crewPop : 1,
        }}
      >
        <div
          style={{
            backgroundColor: "rgba(7,11,20,0.9)",
            border: `2.5px solid ${C.yellow}`,
            borderRadius: 12,
            padding: "12px 22px",
          }}
        >
          <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 15, fontWeight: 700, color: C.muted }}>
            DISTANCE
          </div>
          <div style={{ fontFamily: "Montserrat, sans-serif", fontSize: 34, fontWeight: 900, color: C.yellow }}>
            {kmVal} KM
          </div>
        </div>
        <div
          style={{
            backgroundColor: "rgba(7,11,20,0.9)",
            border: `2.5px solid ${C.cyan}`,
            borderRadius: 12,
            padding: "12px 22px",
          }}
        >
          <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 15, fontWeight: 700, color: C.muted }}>
            TOP SPEED
          </div>
          <div style={{ fontFamily: "Montserrat, sans-serif", fontSize: 34, fontWeight: 900, color: C.cyan }}>
            10 m/MIN
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 5. SCENE 10 (80f): LIVE_WHITEBOARD — Colored River Erft Steel-Pipe Cutaway
// Word triggers (scene starts f=831):
//   local f=0  -> Embankment cross-section builds cleanly
//   local f=38 (f=869) "sink" -> Downward load vectors fan safely over steel pipes!
// ---------------------------------------------------------------------------
const Scene10RiverPipeCutaway: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const buildIn = spring({ frame, fps, config: { damping: 16, stiffness: 115 } });
  const loadIn = spring({ frame: Math.max(0, frame - 32), fps, config: { damping: 14, stiffness: 150 } });
  const waterShift = (frame * 5) % 48;

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />
      <SceneHeader
        kicker="CIVIL ENGINEERING CROSS-SECTION"
        headline="HOW IT CROSSED WITHOUT SINKING"
        accent={C.cyan}
        appearFrame={0}
      />

      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        <g opacity={buildIn}>
          {/* Riverbed Clay & Bedrock Base */}
          <rect x="86" y="1085" width="808" height="145" rx="10" fill={C.soilDark} stroke="#5C4033" strokeWidth="2.5" />
          <text x="490" y="1180" textAnchor="middle" fill={C.muted} fontFamily="JetBrains Mono, monospace" fontSize="20" fontWeight="800">
            RIVER ERFT BED
          </text>

          {/* Compacted Rock & Gravel Embankment Layer */}
          <polygon points="86,1085 160,820 820,820 894,1085" fill="#475569" stroke={C.steelLight} strokeWidth="3" />
          {/* Pebble texture dots */}
          {Array.from({ length: 34 }).map((_, i) => (
            <circle
              key={i}
              cx={175 + ((i * 73) % 630)}
              cy={846 + ((i * 41) % 210)}
              r={6 + (i % 4) * 2}
              fill={i % 2 === 0 ? "#64748B" : "#334155"}
            />
          ))}

          {/* Seeded Special Grass Cushion Mat on Top */}
          <rect x="155" y="796" width="670" height="28" rx="8" fill={C.grass} stroke="#4ADE80" strokeWidth="2.5" />

          {/* 3 Giant Corrugated Steel Culvert Pipes with Animated Cyan Water Inside */}
          {[285, 490, 695].map((cx, idx) => (
            <g key={idx}>
              <circle cx={cx} cy="995" r="76" fill="#0C2D48" stroke={C.steelLight} strokeWidth="10" />
              <circle cx={cx} cy="995" r="65" fill="#071E33" stroke={C.cyan} strokeWidth="3" strokeDasharray="10 6" />
              {/* Animated flowing River Erft water wave */}
              <path
                d={`M ${cx - 58} 1002 Q ${cx - 25} ${986 + 6 * Math.sin(frame * 0.25 + idx)} ${cx} 1002 T ${cx + 58} 1002 L ${cx + 58} 1055 L ${cx - 58} 1055 Z`}
                fill="#0EA5E9"
                opacity="0.72"
              />
              {/* Animated flow dashes */}
              <line
                x1={cx - 34 + (waterShift % 20)}
                y1="1018"
                x2={cx - 10 + (waterShift % 20)}
                y2="1018"
                stroke="#E0F2FE"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            </g>
          ))}

          {/* Bagger 288 Heavy Crawler Track Shoe Resting on Grass Top */}
          <rect x="265" y="710" width="450" height="82" rx="34" fill="#1E293B" stroke={C.yellow} strokeWidth="4.5" />
          {[0, 1, 2, 3, 4, 5, 6].map((r) => (
            <circle key={r} cx={312 + r * 59} cy="751" r="18" fill={C.bg} stroke={C.orange} strokeWidth="3" />
          ))}
        </g>

        {/* Synced Downward Load Dispersion Arrows (mounts at local f=32 near 'sink') */}
        {frame >= 32 && (
          <g opacity={loadIn}>
            {[-210, -105, 0, 105, 210].map((dx, i) => (
              <g key={i}>
                <line
                  x1={490 + dx * 0.72}
                  y1="620"
                  x2={490 + dx * 0.92}
                  y2="700"
                  stroke={C.orange}
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <polygon
                  points={`${490 + dx * 0.92},706 ${490 + dx * 0.92 - 11},688 ${490 + dx * 0.92 + 11},688`}
                  fill={C.orange}
                />
                {/* Arch dispersion lines spreading load AROUND pipes */}
                <path
                  d={`M ${490 + dx * 0.85} 825 Q ${490 + dx * 1.1} 885 ${490 + dx * 1.25} 950`}
                  fill="none"
                  stroke={C.yellow}
                  strokeWidth="3.5"
                  strokeDasharray="8 6"
                />
              </g>
            ))}
            {/* Crisp Clean Layer Labels */}
            <rect x="86" y="545" width="320" height="54" rx="10" fill="rgba(7,11,20,0.92)" stroke={C.orange} strokeWidth="2.5" />
            <text x="106" y="580" fill={C.orange} fontFamily="Montserrat, sans-serif" fontSize="22" fontWeight="900">
              13,500-TON LOAD
            </text>
            <rect x="525" y="545" width="368" height="54" rx="10" fill="rgba(7,11,20,0.92)" stroke={C.cyan} strokeWidth="2.5" />
            <text x="545" y="580" fill={C.cyan} fontFamily="Montserrat, sans-serif" fontSize="21" fontWeight="900">
              STEEL CULVERT ARCHES
            </text>
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 6. SCENE 11 (114f): CONCEPT_3D — Shaded, Lit & Labeled 3D 12-Track Undercarriage
// ZERO generic wireframe prisms! True 3D depth-sorted lit metallic track blocks!
// Word triggers (scene starts f=911):
//   local f=0  (f=911) "Twelve massive tracks" -> 3x4 = 12 shaded 3D tracks light up
//   local f=51 (f=962) "four metres wide" -> 3.8 m WIDE dimension caliper locks
//   local f=86 (f=997) "spread the entire load" -> Pressure wave disperses orange->cyan across all 12 pads
// ---------------------------------------------------------------------------
const Scene11Undercarriage3D: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const yaw = interpolate(frame, [0, 113], [-0.48, 0.32]);
  const pitch = interpolate(frame, [0, 113], [0.56, 0.44]);
  const spreadP = interpolate(frame, [78, 108], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const widthPop = spring({ frame: Math.max(0, frame - 48), fps, config: { damping: 15, stiffness: 155 } });

  // 3D orthographic-perspective projection helper
  const project = (x: number, y: number, z: number): [number, number, number] => {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const rx = x * cy - z * sy;
    const rz = x * sy + z * cy;
    const ry = y * cp - rz * sp;
    const depth = y * sp + rz * cp;
    const fov = 920 / (920 + depth * 0.35);
    return [495 + rx * fov, 910 - ry * fov, depth];
  };

  // Build 12 shaded metallic caterpillar tracks arranged in Bagger 288's real 3-group x 4-track triangular chassis!
  // Group 1 (front-left 4), Group 2 (front-right 4), Group 3 (rear steering 4)
  const trackSpecs: { cx: number; cz: number; id: number }[] = [];
  const groups: [number, number][] = [
    [-135, -135],
    [135, -135],
    [0, 155],
  ];
  let tid = 0;
  for (const [gx, gz] of groups) {
    for (const dx of [-52, 52]) {
      for (const dz of [-48, 48]) {
        trackSpecs.push({ cx: gx + dx, cz: gz + dz, id: tid++ });
      }
    }
  }

  // Sort tracks back-to-front by projected depth
  const sortedTracks = trackSpecs
    .map((tr) => ({ ...tr, p: project(tr.cx, 0, tr.cz) }))
    .sort((a, b) => b.p[2] - a.p[2]);

  const drawBox = (
    cx: number,
    cy: number,
    cz: number,
    wx: number,
    hy: number,
    dz: number,
    topCol: string,
    leftCol: string,
    rightCol: string,
    strokeCol: string
  ) => {
    const x0 = cx - wx / 2, x1 = cx + wx / 2;
    const y0 = cy - hy / 2, y1 = cy + hy / 2;
    const z0 = cz - dz / 2, z1 = cz + dz / 2;
    const pts = {
      t0: project(x0, y1, z0),
      t1: project(x1, y1, z0),
      t2: project(x1, y1, z1),
      t3: project(x0, y1, z1),
      b0: project(x0, y0, z0),
      b1: project(x1, y0, z0),
      b2: project(x1, y0, z1),
      b3: project(x0, y0, z1),
    };
    const poly = (arr: [number, number, number][]) => arr.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    return (
      <g>
        <polygon points={poly([pts.b0, pts.b3, pts.t3, pts.t0])} fill={leftCol} stroke={strokeCol} strokeWidth="1.8" />
        <polygon points={poly([pts.b1, pts.b2, pts.t2, pts.t1])} fill={rightCol} stroke={strokeCol} strokeWidth="1.8" />
        <polygon points={poly([pts.b3, pts.b2, pts.t2, pts.t3])} fill={rightCol} stroke={strokeCol} strokeWidth="1.8" />
        <polygon points={poly([pts.t0, pts.t1, pts.t2, pts.t3])} fill={topCol} stroke={strokeCol} strokeWidth="2" />
      </g>
    );
  };

  const pCore = project(0, 88, 0);

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />
      <SceneHeader
        kicker="3D UNDERCARRIAGE LOAD DISTRIBUTION"
        headline="12 MASSIVE CRAWLER TRACKS"
        accent={C.cyan}
        appearFrame={0}
      />

      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        {/* Shaded Ground Plane Grid */}
        {(() => {
          const g0 = project(-310, -26, -290);
          const g1 = project(310, -26, -290);
          const g2 = project(310, -26, 290);
          const g3 = project(-310, -26, 290);
          return (
            <polygon
              points={`${g0[0]},${g0[1]} ${g1[0]},${g1[1]} ${g2[0]},${g2[1]} ${g3[0]},${g3[1]}`}
              fill="rgba(11,59,69,0.28)"
              stroke="rgba(56,189,248,0.4)"
              strokeWidth="2.5"
            />
          );
        })()}

        {/* 12 Shaded, Lit Metallic 3D Track Assemblies + Animated Pressure Pads */}
        {sortedTracks.map((tr) => {
          const lit = frame >= tr.id * 3;
          const padCol = spreadP > 0.25 ? C.cyan : C.orange;
          const p0 = project(tr.cx - 34, -24, tr.cz - 36);
          const p1 = project(tr.cx + 34, -24, tr.cz - 36);
          const p2 = project(tr.cx + 34, -24, tr.cz + 36);
          const p3 = project(tr.cx - 34, -24, tr.cz + 36);
          return (
            <g key={tr.id} opacity={lit ? 1 : 0.25}>
              {/* Illuminated ground contact pressure pad */}
              <polygon
                points={`${p0[0]},${p0[1]} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]} ${p3[0]},${p3[1]}`}
                fill={padCol}
                opacity={0.22 + 0.35 * spreadP}
                stroke={padCol}
                strokeWidth="2"
              />
              {drawBox(
                tr.cx,
                0,
                tr.cz,
                56,
                38,
                64,
                lit ? "#475569" : "#1E293B",
                "#1E293B",
                "#334155",
                lit ? (spreadP > 0.3 ? C.cyan : C.yellow) : "#475569"
              )}
            </g>
          );
        })}

        {/* Central Triangular Steel Bridge & Shaded Turntable Core (13,500 t Load Source) */}
        {groups.map(([gx, gz], idx) => {
          const a = project(gx, 24, gz);
          const b = project(0, 62, 0);
          return (
            <g key={idx}>
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={C.steelLight} strokeWidth="14" strokeLinecap="round" />
              <line
                x1={a[0]}
                y1={a[1]}
                x2={b[0]}
                y2={b[1]}
                stroke={spreadP > 0.2 ? C.cyan : C.orange}
                strokeWidth="5"
                strokeDasharray="12 10"
                strokeDashoffset={-frame * 2.5}
              />
            </g>
          );
        })}
        {drawBox(0, 74, 0, 128, 48, 128, "#334155", "#0F172A", "#1E293B", C.yellow)}

        {/* Turntable Core Label */}
        <rect x={pCore[0] - 135} y={pCore[1] - 88} width="270" height="58" rx="12" fill="rgba(7,11,20,0.92)" stroke={C.orange} strokeWidth="3" />
        <text x={pCore[0]} y={pCore[1] - 51} textAnchor="middle" fill={C.orange} fontFamily="Montserrat, sans-serif" fontSize="26" fontWeight="900">
          13,500 TONS
        </text>

        {/* Synced 3.8 m Track Width Callout (mounts at local f=48 near 'nearly four metres wide') */}
        {frame >= 48 && (
          <g opacity={widthPop}>
            <rect x="84" y="1145" width="380" height="92" rx="14" fill="rgba(11,22,40,0.95)" stroke={C.yellow} strokeWidth="3" />
            <text x="108" y="1186" fill={C.yellow} fontFamily="Montserrat, sans-serif" fontSize="30" fontWeight="900">
              3.8 m WIDE EACH
            </text>
            <text x="108" y="1218" fill={C.white} fontFamily="JetBrains Mono, monospace" fontSize="19" fontWeight="700">
              3 GROUPS × 4 TRACKS = 12
            </text>
          </g>
        )}

        {/* Synced Even Load Dispersion Indicator (local f=82 near 'spread the entire load') */}
        {frame >= 82 && (
          <g opacity={interpolate(frame, [82, 96], [0, 1], { extrapolateRight: "clamp" })}>
            <rect x="492" y="1145" width="402" height="92" rx="14" fill="rgba(11,59,69,0.92)" stroke={C.cyan} strokeWidth="3" />
            <text x="516" y="1186" fill={C.cyan} fontFamily="Montserrat, sans-serif" fontSize="28" fontWeight="900">
              LOAD EVENLY SPREAD
            </text>
            <text x="516" y="1218" fill={C.yellow} fontFamily="JetBrains Mono, monospace" fontSize="19" fontWeight="800">
              P = FORCE ÷ HUGE AREA
            </text>
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 7. SCENE 12 (96f): LIVE_WHITEBOARD — 1.71 BAR Gauge + Boot vs Track Soil Cutaway
// Word triggers (scene starts f=1025):
//   local f=7  (f=1032) "1.71" -> Live pressure dial sweeps & locks at 1.71 BAR
//   local f=58 (f=1087) "gentle enough to roll over grass" -> Side-by-side soil cutaway animates
// ---------------------------------------------------------------------------
const Scene12PressurePhysics: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const dialP = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 16, stiffness: 110 } });
  const soilIn = spring({ frame: Math.max(0, frame - 46), fps, config: { damping: 16, stiffness: 120 } });
  const pressP = interpolate(frame, [52, 82], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  // Needle sweeps from high pressure (right) down to low 1.71 bar (left-cyan zone!)
  const needleDeg = interpolate(dialP, [0, 1], [68, -48]);
  const barVal = interpolate(dialP, [0, 1], [8.5, 1.71]).toFixed(2);

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />
      <SceneHeader
        kicker="GROUND PRESSURE PHYSICS"
        headline="JUST 1.71 BAR ON SOFT EARTH"
        accent={C.orange}
        appearFrame={0}
      />

      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        {/* TOP HALF: Precision Pressure Gauge Arc */}
        <g transform="translate(490, 735)">
          {/* Gauge background arc */}
          <path d="M -210 0 A 210 210 0 0 1 210 0" fill="none" stroke="#1E293B" strokeWidth="28" strokeLinecap="round" />
          {/* Low pressure safe cyan arc */}
          <path d="M -210 0 A 210 210 0 0 1 -55 -202" fill="none" stroke={C.cyan} strokeWidth="28" strokeLinecap="round" />
          {/* Medium yellow arc */}
          <path d="M -45 -204 A 210 210 0 0 1 115 -176" fill="none" stroke={C.yellow} strokeWidth="28" />
          {/* High danger crimson arc */}
          <path d="M 125 -168 A 210 210 0 0 1 210 0" fill="none" stroke={C.crimson} strokeWidth="28" strokeLinecap="round" />

          {/* Sweeping Gauge Needle */}
          <g transform={`rotate(${needleDeg.toFixed(1)})`}>
            <line x1="0" y1="10" x2="0" y2="-178" stroke={C.white} strokeWidth="8" strokeLinecap="round" />
            <circle cx="0" cy="0" r="18" fill={C.orange} stroke={C.white} strokeWidth="4" />
          </g>

          {/* Digital 1.71 BAR Readout */}
          <rect x="-175" y="28" width="350" height="82" rx="14" fill="rgba(11,22,40,0.96)" stroke={C.cyan} strokeWidth="3.5" />
          <text x="0" y="84" textAnchor="middle" fill={C.yellow} fontFamily="Montserrat, sans-serif" fontSize="50" fontWeight="900">
            {barVal} BAR
          </text>
          <text x="0" y="138" textAnchor="middle" fill={C.muted} fontFamily="JetBrains Mono, monospace" fontSize="20" fontWeight="700">
            17.1 N/cm² · ~24.8 PSI (LESS THAN A CAR TIRE)
          </text>
        </g>

        {/* BOTTOM HALF: Colored Side-by-Side Soil-Profile Cutaway (Human Boot vs Wide Track) */}
        <g opacity={soilIn} transform={`translate(0, ${((1 - soilIn) * 40).toFixed(1)})`}>
          {/* LEFT PANEL: Human Boot Sinking Deeper */}
          <g transform="translate(86, 940)">
            <rect x="0" y="0" width="388" height="310" rx="18" fill="rgba(11,22,40,0.92)" stroke={C.crimson} strokeWidth="3" />
            <text x="194" y="42" textAnchor="middle" fill={C.crimson} fontFamily="Montserrat, sans-serif" fontSize="24" fontWeight="900">
              HUMAN BOOT
            </text>
            {/* Soil & grass turf with deep depression */}
            <path
              d={`M 24 200 L 125 200 Q 194 ${200 + 62 * pressP} 263 200 L 364 200 L 364 286 L 24 286 Z`}
              fill={C.soil}
            />
            <path
              d={`M 24 200 L 125 200 Q 194 ${200 + 62 * pressP} 263 200 L 364 200`}
              fill="none"
              stroke={C.grass}
              strokeWidth="10"
            />
            {/* Concentrated Boot Heel pressing down */}
            <g transform={`translate(0, ${(52 * pressP).toFixed(1)})`}>
              <path d="M 148 92 L 222 92 L 222 152 L 248 168 L 248 196 L 148 196 Z" fill="#9A3412" stroke={C.white} strokeWidth="3" />
            </g>
            <text x="194" y="272" textAnchor="middle" fill={C.white} fontFamily="JetBrains Mono, monospace" fontSize="18" fontWeight="800">
              SMALL AREA → DEEP PRINT
            </text>
          </g>

          {/* RIGHT PANEL: Bagger 288 Wide Track Over Grass */}
          <g transform="translate(506, 940)">
            <rect x="0" y="0" width="388" height="310" rx="18" fill="rgba(11,22,40,0.92)" stroke={C.cyan} strokeWidth="3" />
            <text x="194" y="42" textAnchor="middle" fill={C.cyan} fontFamily="Montserrat, sans-serif" fontSize="24" fontWeight="900">
              BAGGER 288 TRACK
            </text>
            {/* Soil & grass turf with tiny shallow depression */}
            <path
              d={`M 24 200 L 58 200 Q 194 ${200 + 16 * pressP} 330 200 L 364 200 L 364 286 L 24 286 Z`}
              fill={C.soil}
            />
            <path
              d={`M 24 200 L 58 200 Q 194 ${200 + 16 * pressP} 330 200 L 364 200`}
              fill="none"
              stroke={C.grass}
              strokeWidth="10"
            />
            {/* Wide Track Shoe Spreading Load Evenly */}
            <g transform={`translate(0, ${(12 * pressP).toFixed(1)})`}>
              <rect x="52" y="132" width="284" height="62" rx="20" fill={C.steelDark} stroke={C.yellow} strokeWidth="3.5" />
              {[0, 1, 2, 3].map((k) => (
                <circle key={k} cx={96 + k * 64} cy="163" r="14" fill={C.panel} stroke={C.cyan} strokeWidth="2.5" />
              ))}
            </g>
            <text x="194" y="272" textAnchor="middle" fill={C.yellow} fontFamily="JetBrains Mono, monospace" fontSize="18" fontWeight="800">
              HUGE AREA → SHALLOW MARK
            </text>
          </g>
        </g>
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 8. SCENE 14 (120f): Single Allowed StatImpactCard (split_comparison layout)
// Word triggers (scene starts f=1195):
//   local f=8  (f=1203) "fifteen million" -> Hero ~15M DM pops
//   local f=59 (f=1254) "moving it whole" -> WALKING INTACT card mounts
//   local f=87 (f=1282) "cheaper" -> CHEAPER ✓ winner glow
//   local f=96 (f=1291) "than taking it apart" -> DISMANTLE card mounts
// ---------------------------------------------------------------------------
const Scene14CostStatImpact: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardIn = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 16, stiffness: 125 } });
  const leftIn = spring({ frame: Math.max(0, frame - 52), fps, config: { damping: 16, stiffness: 140 } });
  const winPop = spring({ frame: Math.max(0, frame - 84), fps, config: { damping: 12, stiffness: 180 } });
  const rightIn = spring({ frame: Math.max(0, frame - 92), fps, config: { damping: 16, stiffness: 140 } });

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />

      <div
        style={{
          position: "absolute",
          left: 84,
          top: 295,
          width: 816, // strictly inside 9:16 mobile safe zone!
          opacity: cardIn,
          transform: `scale(${interpolate(cardIn, [0, 1], [0.94, 1]).toFixed(3)})`,
          backgroundColor: "rgba(11, 22, 40, 0.95)",
          border: `3.5px solid ${C.yellow}`,
          borderRadius: 24,
          padding: "40px 44px",
          boxShadow: "0 24px 64px rgba(0,0,0,0.75)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        <div
          style={{
            fontFamily: "JetBrains Mono, monospace",
            fontSize: 20,
            fontWeight: 800,
            color: C.cyan,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
          }}
        >
          FEBRUARY 2001 RELOCATION COST
        </div>
        <div
          style={{
            fontFamily: "Montserrat, sans-serif",
            fontSize: 94,
            fontWeight: 900,
            color: C.yellow,
            lineHeight: 1.05,
            marginTop: 14,
          }}
        >
          ~15M DM
        </div>
        <div
          style={{
            fontFamily: "Montserrat, sans-serif",
            fontSize: 30,
            fontWeight: 800,
            color: C.white,
            marginTop: 10,
          }}
        >
          NEARLY 15 MILLION GERMAN MARKS
        </div>

        {/* Vertical-mobile stacked split comparison (zero fake progress bars!) */}
        <div style={{ width: "100%", marginTop: 34, display: "flex", flexDirection: "column", gap: 20 }}>
          {frame >= 52 && (
            <div
              style={{
                opacity: leftIn,
                transform: `translateY(${interpolate(leftIn, [0, 1], [18, 0]).toFixed(1)}px)`,
                padding: "22px 26px",
                borderRadius: 16,
                backgroundColor: "rgba(14, 58, 42, 0.45)",
                borderLeft: `7px solid ${C.green}`,
                border: `2.5px solid ${C.green}`,
                textAlign: "left",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ fontFamily: "Montserrat, sans-serif", fontSize: 26, fontWeight: 900, color: C.green }}>
                  WALKING IT WHOLE
                </div>
                <div style={{ fontFamily: "Inter, sans-serif", fontSize: 20, fontWeight: 700, color: C.white, marginTop: 4 }}>
                  3 weeks · 70 crew · Operational Day 1
                </div>
              </div>
              {frame >= 84 && (
                <div
                  style={{
                    transform: `scale(${winPop.toFixed(3)})`,
                    padding: "8px 16px",
                    borderRadius: 999,
                    backgroundColor: C.green,
                    color: C.bg,
                    fontFamily: "Montserrat, sans-serif",
                    fontSize: 20,
                    fontWeight: 900,
                  }}
                >
                  CHEAPER ✓
                </div>
              )}
            </div>
          )}

          {frame >= 92 && (
            <div
              style={{
                opacity: rightIn,
                transform: `translateY(${interpolate(rightIn, [0, 1], [18, 0]).toFixed(1)}px)`,
                padding: "22px 26px",
                borderRadius: 16,
                backgroundColor: "rgba(230, 57, 70, 0.14)",
                border: `2.5px solid ${C.crimson}`,
                textAlign: "left",
              }}
            >
              <div style={{ fontFamily: "Montserrat, sans-serif", fontSize: 26, fontWeight: 900, color: C.crimson }}>
                DISMANTLE & REBUILD
              </div>
              <div style={{ fontFamily: "Inter, sans-serif", fontSize: 20, fontWeight: 700, color: C.muted, marginTop: 4 }}>
                Higher cost · Months of lost mine output
              </div>
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 9:16 MOBILE SAFE-ZONE KINETIC CAPTIONS + SCENE HERO CALLOUTS (RGBA Pass!)
// Strictly inside safe zone: x: 84..899, bottom: 505px (clears bottom 24% & right rail!)
// ---------------------------------------------------------------------------
const Bagger288Captions: React.FC<CaptionOverlayProps> = ({ captions }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;

  // Crisp 3-word pages respecting sentence breaks
  const pages: { words: WordCaption[]; startMs: number; endMs: number }[] = [];
  let cur: WordCaption[] = [];
  for (const w of captions) {
    cur.push(w);
    if (cur.length >= 3 || w.pageBreakAfter) {
      pages.push({ words: cur, startMs: cur[0].startMs, endMs: cur[cur.length - 1].endMs });
      cur = [];
    }
  }
  if (cur.length) {
    pages.push({ words: cur, startMs: cur[0].startMs, endMs: cur[cur.length - 1].endMs });
  }

  const activePage = pages.find((p) => currentMs >= p.startMs - 55 && currentMs <= p.endMs + 180);

  // Crisp Timed Kinetic Callout Stamps on the 4 AI_CINEMATIC_CLIP hero scenes (strictly <= 3.8s!)
  const clipStamp =
    frame >= 20 && frame <= 112
      ? { kicker: "GERMANY · 2001", text: "13,500 TONS · 22 KM", color: C.yellow }
      : frame >= 198 && frame <= 252
        ? { kicker: "AUTOBAHN 61 CLOSED", text: "THEY WALKED IT", color: C.orange }
        : frame >= 492 && frame <= 542
          ? { kicker: "TOP CRAWL SPEED", text: "10 m / MINUTE", color: C.cyan }
          : frame >= 752 && frame <= 828
            ? { kicker: "RIVER ERFT CROSSING", text: "BURIED STEEL PIPES", color: C.cyan }
            : null;

  return (
    <AbsoluteFill style={{ backgroundColor: "transparent", pointerEvents: "none" }}>
      {/* Timed Clip Spec Stamp (only on photorealistic Flow clips, never duplicating procedural headers) */}
      {clipStamp && (
        <div
          style={{
            position: "absolute",
            left: 84,
            top: 288,
            backgroundColor: "rgba(7,11,20,0.88)",
            borderLeft: `6px solid ${clipStamp.color}`,
            borderRadius: "6px 14px 14px 6px",
            padding: "14px 24px",
            boxShadow: "0 12px 32px rgba(0,0,0,0.7)",
          }}
        >
          <div
            style={{
              fontFamily: "JetBrains Mono, monospace",
              fontSize: 18,
              fontWeight: 800,
              color: C.white,
              letterSpacing: "0.1em",
            }}
          >
            {clipStamp.kicker}
          </div>
          <div
            style={{
              fontFamily: "Montserrat, sans-serif",
              fontSize: 34,
              fontWeight: 900,
              color: clipStamp.color,
              marginTop: 2,
            }}
          >
            {clipStamp.text}
          </div>
        </div>
      )}

      {/* Word-Synced Semantic Kinetic Captions */}
      {activePage && (
        <div
          style={{
            position: "absolute",
            left: 84,
            width: 815,
            bottom: 505,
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
              columnGap: 20,
              rowGap: 10,
              backgroundColor: "rgba(7, 11, 20, 0.88)",
              border: `2.5px solid ${C.teal}`,
              borderRadius: 16,
              padding: "16px 30px",
              boxShadow: "0 12px 34px rgba(0,0,0,0.78)",
            }}
          >
            {activePage.words.map((w, idx) => {
              const isActive = currentMs >= w.startMs - 20 && currentMs <= w.endMs + 60;
              const upper = w.word.toUpperCase();
              const bare = upper.replace(/^[^A-Z0-9\$€£¥~]+|[^A-Z0-9%°\+:\?\.]+$/g, "");
              const isMetric = METRIC_RE.test(bare) || METRIC_RE.test(upper);
              const isEmph = EMPHASIS_WORDS.has(upper) || EMPHASIS_WORDS.has(bare);
              const color = isMetric ? C.orange : isActive || isEmph ? C.yellow : C.white;
              return (
                <span
                  key={`${w.startMs}-${idx}`}
                  style={{
                    display: "inline-block",
                    whiteSpace: "nowrap",
                    fontFamily: "Montserrat, Inter, system-ui, sans-serif",
                    fontSize: 48,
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
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// CONTIGUOUS REMOTION BLOCK COMPOSITIONS (Zero OffthreadVideo -> Blazing Fast!)
// ---------------------------------------------------------------------------
// Block A (69f = 2.300s): Scene 02 Animated Nano Still (Bolted Steel Lattice Scale)
const BlockA: React.FC = () => (
  <AnimatedNanoStill
    src="scene_02.png"
    scaleRange={[1.22, 1.04]}
    txRange={[0, 0]}
    tyRange={[-52, 16]}
    showScaleCaliper={true}
  />
);

// Block B (229f = 7.633s): Scene 04 (120f, 96m Height) + Scene 05 (109f, 220m Length)
const BlockB: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: C.bg }}>
    <Sequence from={0} durationInFrames={120}>
      <Scene04HeightScale />
    </Sequence>
    <Sequence from={120} durationInFrames={109}>
      <Scene05LengthScale />
    </Sequence>
  </AbsoluteFill>
);

// Block C (200f = 6.667s): Scenes 07 & 08 (Continuous d3-geo Rhineland 22km Map + Obstacles)
const BlockC: React.FC = () => <Scene07And08RhinelandMap />;

// Block D (569f = 18.967s): Scenes 10..15 (River Cutaway + 3D 12-Track + 1.71 Bar Physics + Boot Still + 15M DM Card + Garzweiler Arrival)
const BlockD: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: C.bg }}>
    <Sequence from={0} durationInFrames={80}>
      <Scene10RiverPipeCutaway />
    </Sequence>
    <Sequence from={80} durationInFrames={114}>
      <Scene11Undercarriage3D />
    </Sequence>
    <Sequence from={194} durationInFrames={96}>
      <Scene12PressurePhysics />
    </Sequence>
    <Sequence from={290} durationInFrames={74}>
      <AnimatedNanoStill
        src="scene_13.png"
        scaleRange={[1.04, 1.18]}
        txRange={[14, -18]}
        tyRange={[22, -26]}
        showBootCallout={true}
      />
    </Sequence>
    <Sequence from={364} durationInFrames={120}>
      <Scene14CostStatImpact />
    </Sequence>
    <Sequence from={484} durationInFrames={85}>
      <AnimatedNanoStill
        src="scene_15.png"
        scaleRange={[1.05, 1.18]}
        txRange={[-24, 26]}
        tyRange={[16, -24]}
        badgeTitle="GARZWEILER · ARRIVED INTACT"
        badgeSub="22 KM COMPLETED IN ONE PIECE"
        badgeAppearFrame={8}
        accentColor={C.yellow}
      />
    </Sequence>
  </AbsoluteFill>
);

const Root: React.FC = () => (
  <>
    <Composition id="BaggerBlockA" component={BlockA} durationInFrames={69} fps={30} width={1080} height={1920} />
    <Composition id="BaggerBlockB" component={BlockB} durationInFrames={229} fps={30} width={1080} height={1920} />
    <Composition id="BaggerBlockC" component={BlockC} durationInFrames={200} fps={30} width={1080} height={1920} />
    <Composition id="BaggerBlockD" component={BlockD} durationInFrames={569} fps={30} width={1080} height={1920} />
    <Composition
      id="BaggerCaptions"
      component={Bagger288Captions}
      durationInFrames={1400}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ captions: [] }}
    />
  </>
);

registerRoot(Root);
