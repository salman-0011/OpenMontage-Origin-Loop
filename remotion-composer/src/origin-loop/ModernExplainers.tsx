import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

/**
 * Origin Loop (@OriginLoop) — Reusable Modern Documentary Explainer Modules
 * Vox / Veritasium-grade broadcast layouts with strict anti-clutter rules:
 *  - ZERO random diagonal/stock-chart lines behind or crossing text
 *  - ZERO empty pre-rendered boxes (every node/callout mounts on its narration beat)
 *  - ZERO debug badges
 *  - Designed to pair with crisp UI tick/click SFX on node reveal frames
 */

export const OL_COLORS = {
  bg: "#070B14",
  panel: "#0B1628",
  panelAlt: "#0F1E36",
  teal: "#0B3B45",
  cyan: "#38BDF8",
  white: "#FFFFFF",
  yellow: "#FFD400",
  orange: "#FF7A00",
  crimson: "#E63946",
  green: "#22C55E",
  muted: "#94A3B8",
};

const C = OL_COLORS;

// ---------------------------------------------------------------------------
// 1. ModernStepBreakdown — Progressive Numbered Nodes (01 -> 02 -> 03...)
//    Pops/reveals ONE beat at a time synced to narration + subtle UI tick SFX
// ---------------------------------------------------------------------------
export interface StepNode {
  number: string;
  title: string;
  detail: string;
  revealFrame: number;
  status?: "active" | "ok" | "warning" | "missing";
}

export interface ModernStepBreakdownProps {
  kicker: string;
  headline: string;
  steps: StepNode[];
  activeIndex?: number;
  accent?: string;
  layout?: "horizontal" | "radial";
}

export const ModernStepBreakdown: React.FC<ModernStepBreakdownProps> = ({
  kicker,
  headline,
  steps,
  activeIndex,
  accent = C.cyan,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const hdrIn = spring({ frame, fps, config: { damping: 18, stiffness: 130 } });

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg, padding: "76px 104px 180px 104px" }}>
      {/* Clean Top Header */}
      <div
        style={{
          opacity: hdrIn,
          transform: `translateY(${interpolate(hdrIn, [0, 1], [-14, 0]).toFixed(1)}px)`,
          marginBottom: 46,
        }}
      >
        <div
          style={{
            fontFamily: "JetBrains Mono, monospace",
            fontSize: 18,
            fontWeight: 800,
            color: accent,
            letterSpacing: "0.14em",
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
            marginTop: 6,
          }}
        >
          {headline}
        </div>
      </div>

      {/* Horizontal Connected Pill / Circle Nodes */}
      <div
        style={{
          display: "flex",
          alignItems: "stretch",
          justifyContent: "space-between",
          gap: 28,
          flex: 1,
          marginTop: 18,
        }}
      >
        {steps.map((st, idx) => {
          if (frame < st.revealFrame) {
            return <div key={st.number} style={{ flex: 1 }} />;
          }
          const pop = spring({
            frame: frame - st.revealFrame,
            fps,
            config: { damping: 15, stiffness: 155 },
          });
          const isMissing = st.status === "missing";
          const isWarn = st.status === "warning";
          const isOk = st.status === "ok";
          const isFocused = activeIndex === idx;
          const borderCol = isMissing
            ? C.crimson
            : isWarn
            ? C.orange
            : isOk
            ? C.green
            : isFocused
            ? C.yellow
            : accent;

          return (
            <div
              key={st.number}
              style={{
                flex: 1,
                opacity: pop,
                transform: `translateY(${interpolate(pop, [0, 1], [28, 0]).toFixed(1)}px) scale(${interpolate(
                  pop,
                  [0, 1],
                  [0.94, isFocused ? 1.03 : 1.0]
                ).toFixed(3)})`,
                backgroundColor: isMissing ? "rgba(230,57,70,0.12)" : "rgba(11,22,40,0.92)",
                border: `3px solid ${borderCol}`,
                borderRadius: 22,
                padding: "32px 28px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                boxShadow: isFocused ? `0 18px 42px rgba(0,0,0,0.65)` : "0 10px 26px rgba(0,0,0,0.45)",
              }}
            >
              <div>
                {/* Circular Number Pill */}
                <div
                  style={{
                    width: 68,
                    height: 68,
                    borderRadius: "50%",
                    backgroundColor: "rgba(7,11,20,0.92)",
                    border: `3px solid ${borderCol}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: "JetBrains Mono, monospace",
                    fontSize: 28,
                    fontWeight: 900,
                    color: borderCol,
                    marginBottom: 24,
                  }}
                >
                  {st.number}
                </div>
                <div
                  style={{
                    fontFamily: "Montserrat, Inter, sans-serif",
                    fontSize: 30,
                    fontWeight: 900,
                    color: C.white,
                    lineHeight: 1.15,
                  }}
                >
                  {st.title}
                </div>
                <div
                  style={{
                    fontFamily: "Inter, sans-serif",
                    fontSize: 22,
                    fontWeight: 600,
                    color: C.muted,
                    marginTop: 14,
                    lineHeight: 1.38,
                  }}
                >
                  {st.detail}
                </div>
              </div>

              {/* Clean Status Pill */}
              <div
                style={{
                  alignSelf: "flex-start",
                  marginTop: 24,
                  padding: "7px 16px",
                  borderRadius: 999,
                  backgroundColor: isMissing
                    ? "rgba(230,57,70,0.22)"
                    : isOk
                    ? "rgba(34,197,94,0.18)"
                    : "rgba(56,189,248,0.16)",
                  border: `1.5px solid ${borderCol}`,
                  fontFamily: "JetBrains Mono, monospace",
                  fontSize: 15,
                  fontWeight: 800,
                  color: borderCol,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                }}
              >
                {isMissing ? "MISSING STEP" : isWarn ? "CRITICAL RISK" : isOk ? "LOCKED IN" : "ACTIVE BEAT"}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 2. AnnotatedCalloutBoard — Split-Screen or Spotlight Cutaway with Crisp
//    Labeled Arrows, Badges & Zoom Rings (ZERO lines crossing text!)
// ---------------------------------------------------------------------------
export interface CalloutItem {
  label: string;
  detail: string;
  revealFrame: number;
  tone?: "info" | "warn" | "danger" | "ok";
  targetX?: number;
  targetY?: number;
}

export interface AnnotatedCalloutBoardProps {
  kicker: string;
  headline: string;
  imageFile?: string;
  callouts: CalloutItem[];
  accent?: string;
}

export const AnnotatedCalloutBoard: React.FC<AnnotatedCalloutBoardProps> = ({
  kicker,
  headline,
  imageFile,
  callouts,
  accent = C.cyan,
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const t = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const imgScale = interpolate(t, [0, 1], [1.02, 1.1]);

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg, padding: "68px 88px 165px 88px", flexDirection: "row", gap: 44 }}>
      {/* Left Spotlight Cutaway Frame (60% width) */}
      <div
        style={{
          flex: 1.45,
          borderRadius: 22,
          overflow: "hidden",
          position: "relative",
          border: `3px solid ${C.teal}`,
          backgroundColor: C.panel,
          boxShadow: "0 18px 46px rgba(0,0,0,0.65)",
        }}
      >
        {imageFile && (
          <Img
            src={staticFile(imageFile)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${imgScale.toFixed(4)})`,
            }}
          />
        )}
        {/* Crisp Glowing Focus Rings strictly inside the image pane */}
        <svg width="100%" height="100%" viewBox="0 0 1000 760" style={{ position: "absolute", inset: 0 }}>
          {callouts.map((c, idx) => {
            if (frame < c.revealFrame || c.targetX === undefined || c.targetY === undefined) return null;
            const pop = spring({ frame: frame - c.revealFrame, fps, config: { damping: 16, stiffness: 140 } });
            const col =
              c.tone === "danger" ? C.crimson : c.tone === "warn" ? C.orange : c.tone === "ok" ? C.green : C.yellow;
            const pulseR = 34 + 6 * Math.sin(frame * 0.2 + idx);
            return (
              <g key={idx} opacity={pop}>
                <circle cx={c.targetX} cy={c.targetY} r={pulseR} fill="none" stroke={col} strokeWidth="4" opacity="0.85" />
                <circle cx={c.targetX} cy={c.targetY} r="10" fill={col} stroke={C.bg} strokeWidth="3" />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Right Clean Annotated Callout Column (40% width — strictly ZERO lines over text) */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 22 }}>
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
            {kicker}
          </div>
          <div
            style={{
              fontFamily: "Montserrat, Inter, sans-serif",
              fontSize: 40,
              fontWeight: 900,
              color: C.white,
              marginTop: 6,
              lineHeight: 1.12,
            }}
          >
            {headline}
          </div>
        </div>

        {callouts.map((c, idx) => {
          if (frame < c.revealFrame) return null;
          const pop = spring({ frame: frame - c.revealFrame, fps, config: { damping: 17, stiffness: 135 } });
          const col =
            c.tone === "danger" ? C.crimson : c.tone === "warn" ? C.orange : c.tone === "ok" ? C.green : C.cyan;
          return (
            <div
              key={idx}
              style={{
                opacity: pop,
                transform: `translateX(${interpolate(pop, [0, 1], [24, 0]).toFixed(1)}px)`,
                backgroundColor: "rgba(11,22,40,0.92)",
                borderLeft: `6px solid ${col}`,
                borderRadius: "6px 14px 14px 6px",
                padding: "18px 24px",
              }}
            >
              <div
                style={{
                  fontFamily: "Montserrat, Inter, sans-serif",
                  fontSize: 24,
                  fontWeight: 900,
                  color: col,
                  textTransform: "uppercase",
                }}
              >
                {c.label}
              </div>
              <div
                style={{
                  fontFamily: "Inter, sans-serif",
                  fontSize: 20,
                  fontWeight: 600,
                  color: C.white,
                  opacity: 0.92,
                  marginTop: 6,
                  lineHeight: 1.35,
                }}
              >
                {c.detail}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 3. StatImpactCard — Clean Kinetic Number Counter + 1-Line Context + Bar
//    (STRICTLY ZERO diagonal lines or background charts crossing text!)
// ---------------------------------------------------------------------------
export interface StatImpactCardProps {
  kicker: string;
  statText: string;
  contextLine: string;
  subDetail?: string;
  progressPct?: number; // 0..100
  accent?: string;
}

export const StatImpactCard: React.FC<StatImpactCardProps> = ({
  kicker,
  statText,
  contextLine,
  subDetail,
  progressPct = 100,
  accent = C.yellow,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cardIn = spring({ frame, fps, config: { damping: 18, stiffness: 120 } });
  const barP = interpolate(frame, [10, 44], [0, Math.max(0, Math.min(100, progressPct))], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: C.bg,
        justifyContent: "center",
        alignItems: "center",
        paddingBottom: 95,
      }}
    >
      <div
        style={{
          width: 1420,
          opacity: cardIn,
          transform: `scale(${interpolate(cardIn, [0, 1], [0.95, 1]).toFixed(3)})`,
          backgroundColor: "rgba(11, 22, 40, 0.94)",
          border: `3px solid ${accent}`,
          borderRadius: 28,
          padding: "64px 82px",
          boxShadow: "0 24px 64px rgba(0,0,0,0.7)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        <div
          style={{
            fontFamily: "JetBrains Mono, monospace",
            fontSize: 22,
            fontWeight: 800,
            color: C.cyan,
            letterSpacing: "0.16em",
            textTransform: "uppercase",
          }}
        >
          {kicker}
        </div>
        <div
          style={{
            fontFamily: "Montserrat, Inter, sans-serif",
            fontSize: 108,
            fontWeight: 900,
            color: accent,
            lineHeight: 1.05,
            marginTop: 22,
          }}
        >
          {statText}
        </div>
        <div
          style={{
            fontFamily: "Montserrat, Inter, sans-serif",
            fontSize: 38,
            fontWeight: 800,
            color: C.white,
            marginTop: 20,
            maxWidth: 1120,
            lineHeight: 1.25,
          }}
        >
          {contextLine}
        </div>
        {/* Clean Horizontal Progress Indicator Bar (zero lines crossing text!) */}
        <div
          style={{
            width: "76%",
            height: 14,
            borderRadius: 999,
            backgroundColor: "rgba(148,163,184,0.20)",
            marginTop: 38,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${barP.toFixed(1)}%`,
              height: "100%",
              borderRadius: 999,
              backgroundColor: accent,
            }}
          />
        </div>
        {subDetail && (
          <div
            style={{
              fontFamily: "JetBrains Mono, monospace",
              fontSize: 20,
              fontWeight: 700,
              color: C.muted,
              marginTop: 24,
            }}
          >
            {subDetail}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
