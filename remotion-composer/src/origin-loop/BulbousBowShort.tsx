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
  teal: "#0B3B45",
  cyan: "#38BDF8",
  white: "#FFFFFF",
  yellow: "#FFD400",
  orange: "#FF7A00",
  crimson: "#F43F5E",
  muted: "#94A3B8",
};

const METRIC_RE =
  /^([\$€£¥]?\d[\d,\.\-–]*([%°\+kKmMbBtT]|[\u00A0 ]?(KNOTS?|TON|ATM|KM|SHP))?|1910|1935|12[\-–]15%|25[\-–]30%|30\+|200,000-TON)$/i;

const EMPHASIS_WORDS = new Set([
  "BLUNTER",
  "FASTER",
  "FASTER.",
  "BULBOUS",
  "BOW",
  "BOW,",
  "NOISE",
  "CANCELLING",
  "HEADPHONES.",
  "DRAGS",
  "PHASE.",
  "TROUGH",
  "CANCELS",
  "FLAT,",
  "NORMANDIE",
  "CATCH?",
  "FRICTION",
  "SLOWS",
  "WHY...",
]);

// ---------------------------------------------------------------------------
// Shared Blueprint Grid Background (9:16 1080x1920)
// ---------------------------------------------------------------------------
const BlueprintGridBg: React.FC = () => (
  <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
    <defs>
      <pattern id="ol-grid-sm" width="45" height="45" patternUnits="userSpaceOnUse">
        <path d="M 45 0 L 0 0 0 45" fill="none" stroke="rgba(56,189,248,0.08)" strokeWidth="1" />
      </pattern>
      <pattern id="ol-grid-lg" width="225" height="225" patternUnits="userSpaceOnUse">
        <rect width="225" height="225" fill="url(#ol-grid-sm)" />
        <path d="M 225 0 L 0 0 0 225" fill="none" stroke="rgba(56,189,248,0.18)" strokeWidth="1.5" />
      </pattern>
      <radialGradient id="ol-rad" cx="46%" cy="42%" r="65%">
        <stop offset="0%" stopColor="#0C2436" stopOpacity="0.85" />
        <stop offset="100%" stopColor={C.bg} stopOpacity="1" />
      </radialGradient>
    </defs>
    <rect width={1080} height={1920} fill="url(#ol-rad)" />
    <rect width={1080} height={1920} fill="url(#ol-grid-lg)" />
  </svg>
);

// ---------------------------------------------------------------------------
// ANIMATED NANO STILL COMPONENT (Smooth 2.5D parallax motion, ZERO static holds!)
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
  showWaterlinePulse?: boolean;
}

const AnimatedNanoStill: React.FC<AnimatedStillProps> = ({
  src,
  scaleRange,
  txRange,
  tyRange,
  badgeTitle,
  badgeSub,
  badgeAppearFrame = 18,
  accentColor = C.cyan,
  showScaleCaliper = false,
  showWaterlinePulse = false,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const t = interpolate(frame, [0, durationInFrames - 1], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  // Smooth cinematic cubic ease-out motion
  const eased = 1 - Math.pow(1 - t, 2.1);

  const sc = interpolate(eased, [0, 1], scaleRange);
  const tx = interpolate(eased, [0, 1], txRange);
  const ty = interpolate(eased, [0, 1], tyRange);

  const badgeIn = spring({
    frame: Math.max(0, frame - badgeAppearFrame),
    fps,
    config: { damping: 18, stiffness: 130 },
  });

  const calDraw = interpolate(frame, [16, 48], [0, 1], {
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

      {/* Subtle cinematic atmosphere light sweep & edge depth */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(7,11,20,0.42) 0%, rgba(7,11,20,0.0) 24%, rgba(7,11,20,0.08) 64%, rgba(7,11,20,0.72) 100%)",
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: sheenX,
          width: 260,
          background:
            "linear-gradient(90deg, rgba(56,189,248,0) 0%, rgba(56,189,248,0.09) 50%, rgba(56,189,248,0) 100%)",
          transform: "skewX(-14deg)",
          pointerEvents: "none",
        }}
      />

      {/* Scene 02: Progressive Dry-Dock Scale Caliper (left safe zone x=108..260, y=680..1180) */}
      {showScaleCaliper && frame >= 16 && (
        <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
          <g opacity={calDraw}>
            <line
              x1="126"
              y1="820"
              x2="126"
              y2={820 + 340 * calDraw}
              stroke={C.yellow}
              strokeWidth="4"
              strokeLinecap="round"
            />
            <line x1="106" y1="820" x2="152" y2="820" stroke={C.yellow} strokeWidth="4" />
            <line
              x1="106"
              y1={820 + 340 * calDraw}
              x2="152"
              y2={820 + 340 * calDraw}
              stroke={C.yellow}
              strokeWidth="4"
            />
            {calDraw > 0.55 && (
              <g opacity={interpolate(calDraw, [0.55, 1], [0, 1])}>
                <rect
                  x="156"
                  y="952"
                  width="228"
                  height="76"
                  rx="10"
                  fill="rgba(7,11,20,0.88)"
                  stroke={C.yellow}
                  strokeWidth="2.5"
                />
                <text
                  x="270"
                  y="988"
                  textAnchor="middle"
                  fill={C.yellow}
                  fontSize="26"
                  fontWeight="900"
                  fontFamily="Montserrat, Inter, sans-serif"
                >
                  BULBOUS BOW
                </text>
                <text
                  x="270"
                  y="1014"
                  textAnchor="middle"
                  fill={C.white}
                  fontSize="16"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  SUBMERGED FOREFOOT
                </text>
              </g>
            )}
          </g>
        </svg>
      )}

      {/* Scene 10: Subtle Cyan Underwater Bulb Highlight Ring */}
      {showWaterlinePulse && frame >= 12 && (
        <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
          <g
            opacity={interpolate(frame, [12, 26], [0, 0.9], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            })}
          >
            <circle
              cx="355"
              cy="1325"
              r={72 + Math.sin(frame * 0.25) * 10}
              fill="none"
              stroke={C.cyan}
              strokeWidth="4"
              strokeDasharray="14 10"
            />
            <circle cx="355" cy="1325" r={10} fill={C.yellow} />
          </g>
        </svg>
      )}

      {/* Progressive Historical / Engineering Label — strictly inside top-left safe zone */}
      {badgeTitle && frame >= badgeAppearFrame && (
        <div
          style={{
            position: "absolute",
            top: 290,
            left: 88,
            opacity: badgeIn,
            transform: `translateY(${interpolate(badgeIn, [0, 1], [-18, 0]).toFixed(1)}px)`,
            backgroundColor: "rgba(7, 11, 20, 0.88)",
            borderLeft: `6px solid ${accentColor}`,
            borderTop: `1.5px solid rgba(56,189,248,0.35)`,
            borderRight: `1.5px solid rgba(56,189,248,0.35)`,
            borderBottom: `1.5px solid rgba(56,189,248,0.35)`,
            borderRadius: 12,
            padding: "16px 26px",
            boxShadow: "0 12px 32px rgba(0,0,0,0.65)",
            maxWidth: 740,
          }}
        >
          <div
            style={{
              fontFamily: "Montserrat, Inter, sans-serif",
              fontSize: 30,
              fontWeight: 900,
              color: accentColor,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
            }}
          >
            {badgeTitle}
          </div>
          {badgeSub && (
            <div
              style={{
                fontFamily: "JetBrains Mono, monospace",
                fontSize: 18,
                fontWeight: 700,
                color: C.white,
                marginTop: 4,
                letterSpacing: "0.04em",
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
// SCENE 04 (147f): LIVE_WHITEBOARD — Sharp Bow Wave Drag
// ---------------------------------------------------------------------------
const Scene04SharpBowDrag: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const draw = (s: number, d: number) =>
    interpolate(frame, [s, s + d], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const pWater = draw(4, 24);
  const pHull = draw(10, 32);
  const pBowWave = draw(38, 38);
  const pDragArrows = draw(72, 26);

  const cardIn = spring({
    frame: Math.max(0, frame - 82),
    fps,
    config: { damping: 16, stiffness: 130 },
  });

  // Animated wave heave once drawn
  const phase = frame * 0.14;
  const wavePath = (() => {
    const pts: string[] = [];
    for (let x = 95; x <= 885; x += 12) {
      // Big orange crest piling up ahead of the sharp bow around x=410
      const dist = (x - 410) / 145;
      const env = Math.exp(-dist * dist * 0.9);
      const y = 780 - env * 185 * pBowWave * (0.9 + 0.1 * Math.sin(phase - x * 0.02)) + Math.sin(x * 0.035 + phase) * 14 * pBowWave;
      pts.push(`${x === 95 ? "M" : "L"} ${x} ${y.toFixed(1)}`);
    }
    return pts.join(" ");
  })();

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        {/* Header inside top safe zone (y=305) */}
        <text
          x="96"
          y="332"
          fill={C.cyan}
          fontSize="24"
          fontWeight="800"
          letterSpacing="3"
          fontFamily="JetBrains Mono, monospace"
          opacity={draw(0, 14)}
        >
          CONVENTIONAL SHARP BOW
        </text>
        <text
          x="96"
          y="392"
          fill={C.white}
          fontSize="48"
          fontWeight="900"
          fontFamily="Montserrat, Inter, sans-serif"
          opacity={draw(4, 16)}
        >
          THE BOW WAVE TRAP
        </text>

        {/* Equilibrium Waterline */}
        <line
          x1="95"
          y1="780"
          x2={95 + 790 * pWater}
          y2="780"
          stroke="rgba(56,189,248,0.45)"
          strokeWidth="3"
          strokeDasharray="12 10"
        />

        {/* Sharp Conventional Ship Hull Profile (pointing left <- moving forward) */}
        <path
          d="M 885 570 L 435 570 L 495 935 L 885 935 Z"
          fill={`rgba(11, 59, 69, ${(0.72 * pHull).toFixed(3)})`}
          stroke={C.white}
          strokeWidth="5"
          strokeLinejoin="round"
          strokeDasharray="1500"
          strokeDashoffset={1500 * (1 - pHull)}
        />
        {/* Deck details */}
        <line
          x1="468"
          y1="640"
          x2={468 + 410 * pHull}
          y2="640"
          stroke={C.cyan}
          strokeWidth="2.5"
          opacity={0.7}
        />
        {/* Forward motion arrow */}
        {pHull > 0.7 && (
          <g opacity={interpolate(pHull, [0.7, 1], [0, 1])}>
            <line x1="690" y1="510" x2="540" y2="510" stroke={C.cyan} strokeWidth="5" strokeLinecap="round" />
            <polygon points="520,510 552,494 552,526" fill={C.cyan} />
            <text
              x="710"
              y="518"
              fill={C.cyan}
              fontSize="22"
              fontWeight="800"
              fontFamily="JetBrains Mono, monospace"
            >
              SHIP MOTION
            </text>
          </g>
        )}

        {/* Giant Orange Bow Wave Crest */}
        <path
          d={wavePath}
          fill="none"
          stroke={C.orange}
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={wavePath}
          fill="none"
          stroke={C.orange}
          strokeWidth="20"
          opacity={0.22}
          strokeLinecap="round"
        />

        {/* Backward Drag Force Arrows */}
        {[0, 1, 2].map((idx) => {
          const ap = draw(72 + idx * 8, 16);
          const ay = 640 + idx * 62;
          const len = 135 * ap;
          return (
            <g key={idx} opacity={ap}>
              <line
                x1={315}
                y1={ay}
                x2={315 + len}
                y2={ay}
                stroke={C.orange}
                strokeWidth="7"
                strokeLinecap="round"
              />
              {ap > 0.6 && (
                <polygon
                  points={`${315 + len + 20},${ay} ${315 + len - 2},${ay - 13} ${315 + len - 2},${ay + 13}`}
                  fill={C.orange}
                />
              )}
            </g>
          );
        })}

        {/* Progressive Callout Card — mounts STRICTLY at frame 82 when "drags the ship backward" hits! */}
        {frame >= 82 && (
          <g
            opacity={cardIn}
            transform={`translate(0, ${interpolate(cardIn, [0, 1], [20, 0]).toFixed(1)})`}
          >
            <rect
              x="96"
              y="1010"
              width="780"
              height="148"
              rx="16"
              fill="rgba(11, 24, 42, 0.92)"
              stroke={C.orange}
              strokeWidth="3.5"
            />
            <text
              x="486"
              y="1072"
              textAnchor="middle"
              fill={C.orange}
              fontSize="44"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              MASSIVE WAVE DRAG
            </text>
            <text
              x="486"
              y="1122"
              textAnchor="middle"
              fill={C.white}
              fontSize="24"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              PILES UP WATER → PULLS HULL BACKWARD
            </text>
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// SCENE 05 (147f): LIVE_WHITEBOARD — Bulbous Bow Projects 180° Out-Of-Phase Wave
// ---------------------------------------------------------------------------
const Scene05OutOfPhase: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const draw = (s: number, d: number) =>
    interpolate(frame, [s, s + d], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const pBulb = draw(6, 30);
  const pCyanWave = draw(34, 46);
  const cardIn = spring({
    frame: Math.max(0, frame - 74),
    fps,
    config: { damping: 16, stiffness: 130 },
  });

  const phase = frame * 0.12;
  const makeSine = (amp: number, shiftRad: number, progress: number) => {
    const pts: string[] = [];
    const maxX = 110 + 770 * progress;
    for (let x = 110; x <= maxX; x += 10) {
      const k = (x - 260) * 0.022;
      const env = Math.exp(-Math.pow((x - 450) / 310, 2));
      const y = 785 - Math.sin(k + shiftRad - phase * 0.4) * amp * env;
      pts.push(`${x === 110 ? "M" : "L"} ${x} ${y.toFixed(1)}`);
    }
    return pts.join(" ");
  };

  const orangeWave = makeSine(138, 0, 1);
  const cyanWave = makeSine(138, Math.PI, pCyanWave);

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        <text
          x="96"
          y="332"
          fill={C.cyan}
          fontSize="24"
          fontWeight="800"
          letterSpacing="3"
          fontFamily="JetBrains Mono, monospace"
        >
          HYDRODYNAMIC INTERFERENCE
        </text>
        <text
          x="96"
          y="392"
          fill={C.white}
          fontSize="46"
          fontWeight="900"
          fontFamily="Montserrat, Inter, sans-serif"
        >
          SECOND WAVE: 180° SHIFT
        </text>

        {/* Equilibrium Waterline */}
        <line
          x1="96"
          y1="785"
          x2="886"
          y2="785"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="2.5"
          strokeDasharray="10 10"
        />

        {/* Ship Hull + Progressive Rounded Submerged Bulbous Nose */}
        <path
          d="M 885 570 L 495 570 L 530 815 C 460 815, 365 825, 365 885 C 365 942, 460 950, 545 945 L 885 945 Z"
          fill="rgba(11, 59, 69, 0.72)"
          stroke={C.white}
          strokeWidth="4.5"
          strokeLinejoin="round"
        />
        {/* Glowing highlight tracing the bulbous nose specifically */}
        <path
          d="M 528 815 C 458 815, 365 825, 365 885 C 365 942, 460 950, 545 945"
          fill={`rgba(56, 189, 248, ${(0.34 * pBulb).toFixed(3)})`}
          stroke={C.cyan}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray="520"
          strokeDashoffset={520 * (1 - pBulb)}
        />

        {/* Main Hull Wave (Orange) */}
        <path d={orangeWave} fill="none" stroke={C.orange} strokeWidth="6.5" strokeLinecap="round" opacity={0.92} />

        {/* Second Bulb Wave (Cyan, 180° Out of Phase!) */}
        {pCyanWave > 0.02 && (
          <>
            <path d={cyanWave} fill="none" stroke={C.cyan} strokeWidth="18" opacity={0.22} strokeLinecap="round" />
            <path d={cyanWave} fill="none" stroke={C.cyan} strokeWidth="7.5" strokeLinecap="round" />
          </>
        )}

        {/* Legend pills */}
        <g opacity={draw(20, 16)}>
          <rect x="96" y="454" width="320" height="48" rx="8" fill="rgba(255,122,0,0.16)" stroke={C.orange} strokeWidth="2" />
          <text x="256" y="486" textAnchor="middle" fill={C.orange} fontSize="20" fontWeight="900" fontFamily="JetBrains Mono, monospace">
            — MAIN BOW WAVE
          </text>
        </g>
        {frame >= 38 && (
          <g opacity={draw(38, 16)}>
            <rect x="440" y="454" width="380" height="48" rx="8" fill="rgba(56,189,248,0.16)" stroke={C.cyan} strokeWidth="2" />
            <text x="630" y="486" textAnchor="middle" fill={C.cyan} fontSize="20" fontWeight="900" fontFamily="JetBrains Mono, monospace">
              — BULB WAVE (180° SHIFT)
            </text>
          </g>
        )}

        {/* Progressive Phase-Shift Card — mounts strictly at frame 74 when "perfectly out of phase" is spoken */}
        {frame >= 74 && (
          <g
            opacity={cardIn}
            transform={`translate(0, ${interpolate(cardIn, [0, 1], [18, 0]).toFixed(1)})`}
          >
            <rect
              x="96"
              y="1010"
              width="780"
              height="148"
              rx="16"
              fill="rgba(11, 59, 69, 0.88)"
              stroke={C.cyan}
              strokeWidth="3.5"
            />
            <text
              x="486"
              y="1072"
              textAnchor="middle"
              fill={C.yellow}
              fontSize="44"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              180° OUT OF PHASE
            </text>
            <text
              x="486"
              y="1122"
              textAnchor="middle"
              fill={C.white}
              fontSize="24"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              BULB TROUGH ALIGNS WITH BOW CREST
            </text>
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// SCENE 06 (108f): LIVE_WHITEBOARD — Live Wave Cancellation (CREST + TROUGH = 0)
// ---------------------------------------------------------------------------
const Scene06Cancellation: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Merge progress: 0..56 collapses orange crest + cyan trough into flat white line!
  const cancelP = interpolate(frame, [10, 56], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const easedCancel = cancelP * cancelP * (3 - 2 * cancelP);

  const eqIn = spring({
    frame: Math.max(0, frame - 34),
    fps,
    config: { damping: 16, stiffness: 135 },
  });

  const amp = interpolate(easedCancel, [0, 1], [136, 4]);
  const phase = frame * 0.1;

  const makeWave = (sign: number, currentAmp: number) => {
    const pts: string[] = [];
    for (let x = 100; x <= 880; x += 10) {
      const k = (x - 260) * 0.022;
      const env = Math.exp(-Math.pow((x - 490) / 310, 2));
      const y = 760 - sign * Math.sin(k - phase * 0.3) * currentAmp * env;
      pts.push(`${x === 100 ? "M" : "L"} ${x} ${y.toFixed(1)}`);
    }
    return pts.join(" ");
  };

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        <text
          x="96"
          y="332"
          fill={C.yellow}
          fontSize="24"
          fontWeight="800"
          letterSpacing="3"
          fontFamily="JetBrains Mono, monospace"
        >
          DESTRUCTIVE INTERFERENCE
        </text>
        <text
          x="96"
          y="392"
          fill={C.white}
          fontSize="48"
          fontWeight="900"
          fontFamily="Montserrat, Inter, sans-serif"
        >
          WAVE DRAG WIPED OUT
        </text>

        {/* Collapsing Orange Bow Wave + Cyan Bulb Wave */}
        <path
          d={makeWave(1, amp)}
          fill="none"
          stroke={C.orange}
          strokeWidth="7"
          opacity={1 - easedCancel * 0.72}
          strokeLinecap="round"
        />
        <path
          d={makeWave(-1, amp)}
          fill="none"
          stroke={C.cyan}
          strokeWidth="7"
          opacity={1 - easedCancel * 0.72}
          strokeLinecap="round"
        />

        {/* Resulting Flat White Equilibrium Line glowing bright as cancellation completes */}
        <line
          x1="100"
          y1="760"
          x2="880"
          y2="760"
          stroke={C.cyan}
          strokeWidth={18 * easedCancel}
          opacity={0.28 * easedCancel}
          strokeLinecap="round"
        />
        <line
          x1="100"
          y1="760"
          x2="880"
          y2="760"
          stroke={C.white}
          strokeWidth={3 + 5 * easedCancel}
          opacity={0.35 + 0.65 * easedCancel}
          strokeLinecap="round"
        />

        {/* Cancellation Spark Rings along the flattened crest points */}
        {easedCancel > 0.55 &&
          [320, 490, 660].map((cx, i) => {
            const p = interpolate(easedCancel, [0.55, 1], [0, 1]);
            return (
              <g key={i} opacity={1 - p * 0.4}>
                <circle cx={cx} cy={760} r={14 + p * 34} fill="none" stroke={C.yellow} strokeWidth="3" />
                <circle cx={cx} cy={760} r="7" fill={C.white} />
              </g>
            );
          })}

        {/* Progressive Equation Card — mounts STRICTLY at frame 34 right as waves flatten! */}
        {frame >= 34 && (
          <g
            opacity={eqIn}
            transform={`translate(0, ${interpolate(eqIn, [0, 1], [24, 0]).toFixed(1)})`}
          >
            <rect
              x="96"
              y="965"
              width="780"
              height="185"
              rx="18"
              fill="rgba(11, 59, 69, 0.90)"
              stroke={C.yellow}
              strokeWidth="4"
            />
            <text
              x="486"
              y="1055"
              textAnchor="middle"
              fill={C.yellow}
              fontSize="54"
              fontWeight="900"
              fontFamily="JetBrains Mono, monospace"
            >
              CREST + TROUGH = 0
            </text>
            <text
              x="486"
              y="1114"
              textAnchor="middle"
              fill={C.white}
              fontSize="24"
              fontWeight="800"
              letterSpacing="2"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              FLAT WATERLINE · ZERO BOW WAVE DRAG
            </text>
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 3D HELPER FOR CONCEPT_3D (Scenes 07, 08, 15) — Real 3D Hull + Bulbous Bow
// ---------------------------------------------------------------------------
interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function proj3D(p: Vec3, yaw: number, pitch: number, cx: number, cy: number, fov = 860, camDist = 6.6) {
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const x1 = p.x * cyaw - p.z * syaw;
  const z1 = p.x * syaw + p.z * cyaw;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = p.y * cp - z1 * sp;
  const z2 = p.y * sp + z1 * cp;
  const depth = camDist + z2;
  const scale = fov / Math.max(1.0, depth);
  return { x: cx + x1 * scale, y: cy - y2 * scale, z: z2, scale };
}

const Hull3DStage: React.FC<{
  yawStart: number;
  yawEnd: number;
  pitchStart: number;
  pitchEnd: number;
  mode: "laminar" | "savings" | "friction";
}> = ({ yawStart, yawEnd, pitchStart, pitchEnd, mode }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const t = frame / Math.max(1, durationInFrames - 1);

  const yaw = interpolate(t, [0, 1], [yawStart, yawEnd]);
  const pitch = interpolate(t, [0, 1], [pitchStart, pitchEnd]);
  const cx = 485; // Shifted gently left of right-hand Shorts rail (safe zone x: 86..900)
  const cy = 795;

  // Build 3D ship forebody ribs (x from -2.1 bulb tip to +2.3 midship)
  const ribPaths: { d: string; color: string; width: number; opacity: number }[] = [];
  const xStations = [-2.05, -1.85, -1.55, -1.15, -0.7, -0.2, 0.35, 0.95, 1.55, 2.15];

  for (const xs of xStations) {
    const pts: Vec3[] = [];
    const isBulbZone = xs < -0.75;
    for (let k = 0; k <= 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      if (isBulbZone) {
        // Teardrop bulbous nose cross-section centered below waterline (y=-0.65)
        const u = Math.max(0, Math.min(1, (xs + 2.15) / 1.45));
        const r = Math.sin(Math.pow(u, 0.65) * Math.PI * 0.85) * 0.56;
        pts.push({ x: xs, y: -0.62 + Math.sin(a) * r, z: Math.cos(a) * r });
      } else {
        // Flared container ship bow cross-section
        const u = (xs + 0.75) / 2.95;
        const halfBeam = 0.28 + Math.pow(u, 0.72) * 0.95;
        const s = (k / 28) * 2 - 1; // -1..+1 across hull
        const z = s * halfBeam;
        const y = -1.1 + Math.pow(Math.abs(s), 1.45) * 2.15;
        pts.push({ x: xs, y, z });
      }
    }
    const d = pts
      .map((p, idx) => {
        const pr = proj3D(p, yaw, pitch, cx, cy);
        return `${idx === 0 ? "M" : "L"} ${pr.x.toFixed(1)} ${pr.y.toFixed(1)}`;
      })
      .join(" ");
    const frictionHot = mode === "friction" && frame >= 32;
    ribPaths.push({
      d: isBulbZone ? d + " Z" : d,
      color: isBulbZone ? (frictionHot ? C.orange : C.yellow) : C.cyan,
      width: isBulbZone ? 3.8 : 2.6,
      opacity: isBulbZone ? 0.95 : 0.76,
    });
  }

  // Longitudinal keel + deck + waterline stringers
  for (const zSign of [-1, 0, 1]) {
    const pts: Vec3[] = [];
    for (let i = 0; i <= 24; i++) {
      const xs = -2.05 + (i / 24) * 4.2;
      if (xs < -0.75) {
        const u = Math.max(0, Math.min(1, (xs + 2.15) / 1.45));
        const r = Math.sin(Math.pow(u, 0.65) * Math.PI * 0.85) * 0.56;
        pts.push({ x: xs, y: -0.62 + (zSign === 0 ? -r : 0), z: zSign * r });
      } else {
        const u = (xs + 0.75) / 2.95;
        const halfBeam = 0.28 + Math.pow(u, 0.72) * 0.95;
        pts.push({ x: xs, y: zSign === 0 ? -1.1 : 0.95, z: zSign * halfBeam });
      }
    }
    const d = pts
      .map((p, idx) => {
        const pr = proj3D(p, yaw, pitch, cx, cy);
        return `${idx === 0 ? "M" : "L"} ${pr.x.toFixed(1)} ${pr.y.toFixed(1)}`;
      })
      .join(" ");
    ribPaths.push({ d, color: C.white, width: 2.2, opacity: 0.5 });
  }

  // 3D Floor Reference Grid
  const floorLines: { p0: ReturnType<typeof proj3D>; p1: ReturnType<typeof proj3D> }[] = [];
  for (let i = -3; i <= 3; i++) {
    floorLines.push({
      p0: proj3D({ x: i * 0.9, y: -1.65, z: -2.4 }, yaw, pitch, cx, cy),
      p1: proj3D({ x: i * 0.9, y: -1.65, z: 2.4 }, yaw, pitch, cx, cy),
    });
    floorLines.push({
      p0: proj3D({ x: -2.7, y: -1.65, z: i * 0.8 }, yaw, pitch, cx, cy),
      p1: proj3D({ x: 2.7, y: -1.65, z: i * 0.8 }, yaw, pitch, cx, cy),
    });
  }

  // Flowing Hydrodynamic Particles gliding over the bulbous bow
  const frictionBlend =
    mode === "friction"
      ? interpolate(frame, [24, 52], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      : 0;
  const speedKts =
    mode === "friction"
      ? interpolate(frame, [8, 56], [22, 8.2], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      : 21.5;

  const particles = Array.from({ length: 56 }, (_, i) => {
    const lane = (i % 7) - 3;
    const flowSpeed = mode === "friction" ? interpolate(frictionBlend, [0, 1], [1.4, 0.45]) : 1.5;
    const pPhase = (t * flowSpeed + (i * 0.137)) % 1.0;
    const px = interpolate(pPhase, [0, 1], [-2.8, 2.5]);
    const pz = lane * 0.34 + Math.sin(px * 1.1 + i) * (0.08 + frictionBlend * 0.22);
    const py = -0.62 + Math.cos(i * 1.7) * 0.42 + (px > -0.7 ? 0.22 : 0);
    const pr = proj3D({ x: px, y: py, z: pz }, yaw, pitch, cx, cy);
    const isOrange = mode === "friction" ? pPhase < frictionBlend + 0.15 : mode === "savings" && frame < 28 && i % 5 === 0;
    return { ...pr, color: isOrange ? C.orange : C.cyan, alpha: Math.sin(pPhase * Math.PI) };
  }).sort((a, b) => b.z - a.z);

  const cardIn = spring({
    frame: Math.max(0, frame - (mode === "savings" ? 26 : 56)),
    fps,
    config: { damping: 16, stiffness: 130 },
  });

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 46% 44%, #0D293D 0%, ${C.bg} 74%)`,
      }}
    >
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        {/* Header inside top safe zone */}
        <text
          x="92"
          y="330"
          fill={mode === "friction" && frictionBlend > 0.5 ? C.orange : C.cyan}
          fontSize="24"
          fontWeight="800"
          letterSpacing="3"
          fontFamily="JetBrains Mono, monospace"
        >
          {mode === "friction" ? "LOW-SPEED PENALTY" : "3D LAMINAR HULL FLOW"}
        </text>
        <text
          x="92"
          y="390"
          fill={C.white}
          fontSize="46"
          fontWeight="900"
          fontFamily="Montserrat, Inter, sans-serif"
        >
          {mode === "friction" ? "BELOW 12 KNOTS" : mode === "savings" ? "VOYAGE EFFICIENCY" : "SMOOTH WATER FLOW"}
        </text>

        {/* 3D Floor Grid */}
        {floorLines.map((gl, idx) => (
          <line
            key={idx}
            x1={gl.p0.x}
            y1={gl.p0.y}
            x2={gl.p1.x}
            y2={gl.p1.y}
            stroke="rgba(56,189,248,0.16)"
            strokeWidth="1.5"
          />
        ))}

        {/* 3D Hull + Bulbous Forebody Wireframe */}
        {ribPaths.map((rb, idx) => (
          <path
            key={idx}
            d={rb.d}
            fill="none"
            stroke={rb.color}
            strokeWidth={rb.width}
            opacity={rb.opacity}
            strokeLinecap="round"
          />
        ))}

        {/* 3D Streamline Particles */}
        {particles.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r={Math.max(3, pt.scale * 0.052)}
            fill={pt.color}
            opacity={pt.alpha * 0.92}
          />
        ))}

        {/* Scene 08 Progressive Metric Card: 12-15% FUEL SAVED */}
        {mode === "savings" && frame >= 26 && (
          <g
            opacity={cardIn}
            transform={`translate(0, ${interpolate(cardIn, [0, 1], [22, 0]).toFixed(1)})`}
          >
            <rect
              x="92"
              y="1015"
              width="770"
              height="168"
              rx="18"
              fill="rgba(7, 11, 20, 0.92)"
              stroke={C.orange}
              strokeWidth="4"
            />
            <text
              x="477"
              y="1100"
              textAnchor="middle"
              fill={C.orange}
              fontSize="74"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              12–15% LESS FUEL
            </text>
            <text
              x="477"
              y="1152"
              textAnchor="middle"
              fill={C.white}
              fontSize="23"
              fontWeight="800"
              letterSpacing="2"
              fontFamily="JetBrains Mono, monospace"
            >
              SAVED ACROSS EVERY OCEAN VOYAGE
            </text>
          </g>
        )}

        {/* Scene 15 Live Speed Gauge + Progressive Surface Friction Penalty Card */}
        {mode === "friction" && (
          <>
            <g>
              <rect
                x="92"
                y="436"
                width="360"
                height="92"
                rx="14"
                fill="rgba(7, 11, 20, 0.90)"
                stroke={speedKts < 12 ? C.orange : C.cyan}
                strokeWidth="3"
              />
              <text
                x="120"
                y="474"
                fill={C.muted}
                fontSize="17"
                fontWeight="800"
                fontFamily="JetBrains Mono, monospace"
              >
                CRUISING SPEED
              </text>
              <text
                x="120"
                y="514"
                fill={speedKts < 12 ? C.orange : C.cyan}
                fontSize="36"
                fontWeight="900"
                fontFamily="JetBrains Mono, monospace"
              >
                {speedKts.toFixed(1)} KNOTS
              </text>
            </g>

            {frame >= 56 && (
              <g
                opacity={cardIn}
                transform={`translate(0, ${interpolate(cardIn, [0, 1], [22, 0]).toFixed(1)})`}
              >
                <rect
                  x="92"
                  y="1020"
                  width="770"
                  height="160"
                  rx="18"
                  fill="rgba(26, 12, 16, 0.92)"
                  stroke={C.orange}
                  strokeWidth="4"
                />
                <text
                  x="477"
                  y="1088"
                  textAnchor="middle"
                  fill={C.orange}
                  fontSize="44"
                  fontWeight="900"
                  fontFamily="Montserrat, Inter, sans-serif"
                >
                  SURFACE FRICTION PENALTY
                </text>
                <text
                  x="477"
                  y="1142"
                  textAnchor="middle"
                  fill={C.white}
                  fontSize="23"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  EXTRA WETTED HULL SLOWS SHIPS &lt; 12 KTS
                </text>
              </g>
            )}
          </>
        )}
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// SCENE 12 (123f): LIVE_WHITEBOARD — 1935 SS Normandie vs RMS Queen Mary Bars
// ---------------------------------------------------------------------------
const Scene12NormandieChart: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const draw = (s: number, d: number) =>
    interpolate(frame, [s, s + d], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const barQueen = draw(10, 34);
  const barNorm = draw(20, 34);
  const badgeIn = spring({
    frame: Math.max(0, frame - 52),
    fps,
    config: { damping: 16, stiffness: 130 },
  });

  const baseY = 955;
  const maxBarH = 420;
  const qH = maxBarH * barQueen; // ~200K SHP
  const nH = maxBarH * 0.74 * barNorm; // ~160K SHP

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <BlueprintGridBg />
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        <text
          x="96"
          y="330"
          fill={C.cyan}
          fontSize="24"
          fontWeight="800"
          letterSpacing="3"
          fontFamily="JetBrains Mono, monospace"
        >
          1935 TRANSATLANTIC RIVALRY
        </text>
        <text
          x="96"
          y="390"
          fill={C.white}
          fontSize="46"
          fontWeight="900"
          fontFamily="Montserrat, Inter, sans-serif"
        >
          SAME 30+ KNOTS · LESS POWER
        </text>

        {/* Chart Baseline */}
        <line x1="96" y1={baseY} x2="870" y2={baseY} stroke={C.white} strokeWidth="3.5" />

        {/* RMS Queen Mary Bar (Orange) */}
        <rect
          x="160"
          y={baseY - qH}
          width="245"
          height={qH}
          rx="12"
          fill="rgba(255,122,0,0.28)"
          stroke={C.orange}
          strokeWidth="4.5"
        />
        {barQueen > 0.35 && (
          <g opacity={interpolate(barQueen, [0.35, 1], [0, 1])}>
            <text
              x="282"
              y={baseY - qH - 22}
              textAnchor="middle"
              fill={C.orange}
              fontSize="36"
              fontWeight="900"
              fontFamily="JetBrains Mono, monospace"
            >
              ~200K SHP
            </text>
            <text
              x="282"
              y={baseY + 42}
              textAnchor="middle"
              fill={C.white}
              fontSize="24"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              QUEEN MARY
            </text>
            <text
              x="282"
              y={baseY + 72}
              textAnchor="middle"
              fill={C.muted}
              fontSize="18"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              CONVENTIONAL BOW
            </text>
          </g>
        )}

        {/* SS Normandie Bar (Cyan) */}
        <rect
          x="525"
          y={baseY - nH}
          width="245"
          height={nH}
          rx="12"
          fill="rgba(56,189,248,0.28)"
          stroke={C.cyan}
          strokeWidth="4.5"
        />
        {barNorm > 0.35 && (
          <g opacity={interpolate(barNorm, [0.35, 1], [0, 1])}>
            <text
              x="647"
              y={baseY - nH - 22}
              textAnchor="middle"
              fill={C.cyan}
              fontSize="36"
              fontWeight="900"
              fontFamily="JetBrains Mono, monospace"
            >
              ~160K SHP
            </text>
            <text
              x="647"
              y={baseY + 42}
              textAnchor="middle"
              fill={C.yellow}
              fontSize="24"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              SS NORMANDIE
            </text>
            <text
              x="647"
              y={baseY + 72}
              textAnchor="middle"
              fill={C.cyan}
              fontSize="18"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              BULBOUS FOREFOOT
            </text>
          </g>
        )}

        {/* Progressive Callout Card — mounts strictly at frame 52 when "25 to 30% less engine power" hits */}
        {frame >= 52 && (
          <g
            opacity={badgeIn}
            transform={`translate(0, ${interpolate(badgeIn, [0, 1], [20, 0]).toFixed(1)})`}
          >
            <rect
              x="96"
              y="1062"
              width="774"
              height="132"
              rx="16"
              fill="rgba(11, 59, 69, 0.92)"
              stroke={C.yellow}
              strokeWidth="4"
            />
            <text
              x="483"
              y="1128"
              textAnchor="middle"
              fill={C.yellow}
              fontSize="48"
              fontWeight="900"
              fontFamily="Montserrat, Inter, sans-serif"
            >
              ~25–30% LESS POWER
            </text>
            <text
              x="483"
              y="1170"
              textAnchor="middle"
              fill={C.white}
              fontSize="22"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              BLUE RIBAND SPEED AT FRACTION OF ENGINE LOAD
            </text>
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// SCENES 13-14 (93f): EXPLAINER_MAP — 100% Ocean-Accurate Shanghai -> New York
// Permanent Rule: Maritime routes NEVER cut across dry land!
// ---------------------------------------------------------------------------
const countriesGeo = topojson.feature(
  worldAtlas as any,
  (worldAtlas as any).objects.countries
) as any;

function buildOceanSpline(
  waypoints: [number, number][],
  projection: d3Geo.GeoProjection
): { pathD: string; approxLength: number } {
  const pts: [number, number][] = [];
  for (const c of waypoints) {
    const xy = projection(c);
    if (xy && Number.isFinite(xy[0]) && Number.isFinite(xy[1])) {
      pts.push([xy[0], xy[1]]);
    }
  }
  if (pts.length < 2) return { pathD: "", approxLength: 0 };
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  let total = 0;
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
    total += Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * 1.07;
  }
  return { pathD: d, approxLength: Math.max(100, total) };
}

// Verified open-water shipping trunk waypoints: Shanghai -> South China Sea -> Malacca ->
// South of Sri Lanka -> Arabian Sea -> Bab el-Mandeb -> Red Sea -> Suez -> Med -> Gibraltar -> Atlantic -> New York
const SHANGHAI_TO_NY_OCEAN_WAYPOINTS: [number, number][] = [
  [121.8, 31.1],  // Shanghai (Yangtze mouth)
  [122.4, 24.5],  // East China Sea / Taiwan Strait East
  [117.0, 18.2],  // Northern South China Sea
  [111.0, 9.8],   // Central South China Sea
  [104.6, 1.3],   // Singapore Strait
  [100.3, 3.6],   // Strait of Malacca
  [95.0, 6.2],    // Andaman Sea exit
  [81.2, 5.2],    // South of Sri Lanka (Indian Ocean)
  [75.5, 6.8],    // South of India
  [63.0, 12.0],   // Arabian Sea
  [50.2, 12.8],   // Gulf of Aden
  [43.3, 12.6],   // Bab el-Mandeb
  [38.4, 20.6],   // Central Red Sea
  [33.8, 27.6],   // Gulf of Suez
  [32.3, 31.3],   // Suez Canal / Port Said
  [23.0, 34.4],   // South of Crete (Med)
  [12.4, 36.5],   // Strait of Sicily
  [2.5, 37.6],    // Western Mediterranean
  [-5.6, 35.95],  // Strait of Gibraltar
  [-12.0, 36.8],  // Eastern North Atlantic
  [-32.0, 38.5],  // Mid-Atlantic
  [-54.0, 39.8],  // Western North Atlantic
  [-73.9, 40.5],  // New York Harbor
];

const Scene13And14OceanMap: React.FC = () => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const t = frame / Math.max(1, durationInFrames - 1);

  // Smooth camera glide from Asia/Indian Ocean across Suez toward New York (keeping route centered in safe zone)
  const mapScale = interpolate(t, [0, 0.55, 1], [300, 345, 290]);
  const centerLon = interpolate(t, [0, 0.55, 1], [62, 34, 18]);
  const centerLat = interpolate(t, [0, 1], [20, 26]);

  const projection = d3Geo
    .geoNaturalEarth1()
    .scale(mapScale)
    .center([centerLon, centerLat])
    .translate([490, 820]);

  const pathGen = d3Geo.geoPath().projection(projection);
  const { pathD, approxLength } = buildOceanSpline(SHANGHAI_TO_NY_OCEAN_WAYPOINTS, projection);
  const dashTotal = Math.ceil(approxLength * 1.18);
  const progress = interpolate(t, [0.02, 0.90], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const pins: { label: string; coord: [number, number]; at: number; dy: number }[] = [
    { label: "SHANGHAI", coord: [121.8, 31.1], at: 0.02, dy: -46 },
    { label: "MALACCA", coord: [103.8, 1.3], at: 0.22, dy: 24 },
    { label: "SUEZ", coord: [32.3, 31.3], at: 0.50, dy: -46 },
    { label: "NEW YORK", coord: [-73.9, 40.5], at: 0.78, dy: -46 },
  ];

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(ellipse at 48% 45%, #0A293B 0%, ${C.bg} 78%)`,
      }}
    >
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        {/* Continents */}
        <g>
          {countriesGeo.features.map((feat: any, idx: number) => (
            <path
              key={idx}
              d={pathGen(feat) || ""}
              fill="#112E3F"
              stroke="rgba(56,189,248,0.36)"
              strokeWidth="1.2"
            />
          ))}
        </g>

        {/* Glowing Physically Accurate Ocean Trade Route */}
        <path
          d={pathD}
          fill="none"
          stroke={C.yellow}
          strokeWidth="14"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.28}
          strokeDasharray={dashTotal}
          strokeDashoffset={dashTotal * (1 - progress)}
        />
        <path
          d={pathD}
          fill="none"
          stroke={C.yellow}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={dashTotal}
          strokeDashoffset={dashTotal * (1 - progress)}
        />

        {/* Pulsing Maritime Pins */}
        {pins.map((pin) => {
          const xy = projection(pin.coord);
          if (!xy) return null;
          const alpha = interpolate(t, [pin.at, pin.at + 0.12], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          if (alpha <= 0.02) return null;
          const pulse = 12 + Math.sin(frame * 0.28) * 4.5;
          const lw = Math.max(108, pin.label.length * 13 + 26);
          return (
            <g key={pin.label} opacity={alpha}>
              <circle cx={xy[0]} cy={xy[1]} r={pulse} fill="none" stroke={C.orange} strokeWidth="3.5" opacity={0.8} />
              <circle cx={xy[0]} cy={xy[1]} r="8" fill={C.orange} stroke={C.white} strokeWidth="2.5" />
              <rect
                x={xy[0] - lw / 2}
                y={xy[1] + pin.dy}
                width={lw}
                height="32"
                rx="7"
                fill="rgba(7,11,20,0.92)"
                stroke={C.cyan}
                strokeWidth="2"
              />
              <text
                x={xy[0]}
                y={xy[1] + pin.dy + 22}
                textAnchor="middle"
                fill={C.white}
                fontSize="16"
                fontWeight="900"
                fontFamily="Montserrat, Inter, sans-serif"
              >
                {pin.label}
              </text>
            </g>
          );
        })}

        {/* Safe-zone Map Header */}
        <rect
          x="88"
          y="292"
          width="750"
          height="112"
          rx="14"
          fill="rgba(7, 11, 20, 0.88)"
          stroke={C.cyan}
          strokeWidth="2.5"
        />
        <text
          x="118"
          y="336"
          fill={C.cyan}
          fontSize="20"
          fontWeight="800"
          letterSpacing="2.5"
          fontFamily="JetBrains Mono, monospace"
        >
          GLOBAL MARITIME CORRIDOR
        </text>
        <text
          x="118"
          y="382"
          fill={C.yellow}
          fontSize="36"
          fontWeight="900"
          fontFamily="Montserrat, Inter, sans-serif"
        >
          SHANGHAI → SUEZ → NEW YORK
        </text>
      </svg>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 9:16 MOBILE SAFE-ZONE KINETIC CAPTIONS OVERLAY (Transparent Alpha Pass!)
// Strictly inside safe zone: x: 86..896 (clear of right-hand Shorts rail),
// bottom: 505px (clear of bottom 24% = 461px Shorts title/description UI!)
// ---------------------------------------------------------------------------
const BulbousBowCaptions: React.FC<CaptionOverlayProps> = ({ captions }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;

  // Crisp 3-word pages respecting sentence breaks for punchy vertical mobile readability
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

  const activePage = pages.find((p) => currentMs >= p.startMs - 55 && currentMs <= p.endMs + 190);
  if (!activePage) return null;

  return (
    <AbsoluteFill style={{ backgroundColor: "transparent", pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          left: 84,
          width: 815, // Strictly inside x: 0.078 -> 0.832 (clears lower-right 15% Shorts icon rail!)
          bottom: 505, // Strictly above bottom 26.3% (clears bottom 24% Shorts title/audio UI!)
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
            backgroundColor: "rgba(7, 11, 20, 0.86)",
            border: `2.5px solid ${C.teal}`,
            borderRadius: 16,
            padding: "16px 30px",
            boxShadow: "0 12px 34px rgba(0,0,0,0.75)",
          }}
        >
          {activePage.words.map((w, idx) => {
            const isActive = currentMs >= w.startMs - 20 && currentMs <= w.endMs + 60;
            const upper = w.word.toUpperCase();
            const bare = upper.replace(/^[^A-Z0-9\$€£¥]+|[^A-Z0-9%°\+]+$/g, "");
            const isMetric = METRIC_RE.test(bare);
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
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// CONTIGUOUS REMOTION BLOCK COMPOSITIONS (Zero OffthreadVideo -> Blazing Fast!)
// ---------------------------------------------------------------------------
// Block A (89f = 2.967s): Scene 02 Animated Nano Still (Dry-Dock Scale Reveal)
const BlockA: React.FC = () => (
  <AnimatedNanoStill
    src="scene_02.png"
    scaleRange={[1.25, 1.04]}
    txRange={[0, 0]}
    tyRange={[-65, 18]}
    showScaleCaliper={true}
  />
);

// Block B (688f = 22.933s): Scenes 04..10 (Whiteboard + 3D + 2 Animated Historical Stills)
const BlockB: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: C.bg }}>
    <Sequence from={0} durationInFrames={147}>
      <Scene04SharpBowDrag />
    </Sequence>
    <Sequence from={147} durationInFrames={147}>
      <Scene05OutOfPhase />
    </Sequence>
    <Sequence from={294} durationInFrames={108}>
      <Scene06Cancellation />
    </Sequence>
    <Sequence from={402} durationInFrames={58}>
      <Hull3DStage yawStart={0.25} yawEnd={1.35} pitchStart={0.32} pitchEnd={0.44} mode="laminar" />
    </Sequence>
    <Sequence from={460} durationInFrames={99}>
      <Hull3DStage yawStart={1.35} yawEnd={2.65} pitchStart={0.44} pitchEnd={0.22} mode="savings" />
    </Sequence>
    <Sequence from={559} durationInFrames={74}>
      <AnimatedNanoStill
        src="scene_09.png"
        scaleRange={[1.08, 1.24]}
        txRange={[36, -34]}
        tyRange={[14, -22]}
        badgeTitle="1910 · DAVID W. TAYLOR"
        badgeSub="U.S. NAVY TOWING TANK MODEL"
        badgeAppearFrame={10}
        accentColor={C.yellow}
      />
    </Sequence>
    <Sequence from={633} durationInFrames={55}>
      <AnimatedNanoStill
        src="scene_10.png"
        scaleRange={[1.04, 1.22]}
        txRange={[0, 22]}
        tyRange={[24, -56]}
        badgeTitle="USS DELAWARE · 1910"
        badgeSub="FIRST BULBOUS FOREFOOT WARSHIP"
        badgeAppearFrame={6}
        accentColor={C.cyan}
        showWaterlinePulse={true}
      />
    </Sequence>
  </AbsoluteFill>
);

// Block C (351f = 11.700s): Scenes 12..15 (1935 Bar Chart + Ocean Map + <12 Kts 3D Twist)
const BlockC: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: C.bg }}>
    <Sequence from={0} durationInFrames={123}>
      <Scene12NormandieChart />
    </Sequence>
    <Sequence from={123} durationInFrames={93}>
      <Scene13And14OceanMap />
    </Sequence>
    <Sequence from={216} durationInFrames={135}>
      <Hull3DStage yawStart={2.2} yawEnd={3.4} pitchStart={0.28} pitchEnd={0.42} mode="friction" />
    </Sequence>
  </AbsoluteFill>
);

const Root: React.FC = () => (
  <>
    <Composition id="BulbousBowBlockA" component={BlockA} durationInFrames={89} fps={30} width={1080} height={1920} />
    <Composition id="BulbousBowBlockB" component={BlockB} durationInFrames={688} fps={30} width={1080} height={1920} />
    <Composition id="BulbousBowBlockC" component={BlockC} durationInFrames={351} fps={30} width={1080} height={1920} />
    <Composition
      id="BulbousBowCaptions"
      component={BulbousBowCaptions}
      durationInFrames={1500}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ captions: [] }}
    />
  </>
);

registerRoot(Root);
