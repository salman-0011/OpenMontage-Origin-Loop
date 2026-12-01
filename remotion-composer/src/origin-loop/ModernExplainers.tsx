import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

/**
 * Origin Loop (@OriginLoop) — Reusable Modern Documentary Explainer Modules (v3)
 * Vox / Veritasium-grade broadcast layouts with strict anti-clutter & anti-template-spam rules:
 *  - ZERO oversized empty card boxes (ModernStepBreakdown is compact & content-hugging with engineering icons)
 *  - ZERO repetitive fake loading bars on StatImpactCard (3 distinct layouts: kinetic_counter, split_comparison, timeline_marker)
 *  - ZERO random diagonal/stock-chart lines behind or crossing text
 *  - ZERO arbitrary timers — every revealFrame / wordTriggerFrame binds to exact aligned word timestamps
 *  - Hard QC Gate #12: StatImpactCard <= 3 Long-Form (<= 1 Short); ModernStepBreakdown <= 2 Long-Form (<= 1 Short)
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
// Compact Vector Engineering Icons for ModernStepBreakdown
// ---------------------------------------------------------------------------
export type StepIconKind =
  | "stone"
  | "clay"
  | "triangle"
  | "spillway"
  | "turbine"
  | "gauge"
  | "drain"
  | "warning"
  | "concrete";

const StepIcon: React.FC<{ kind?: StepIconKind; color: string }> = ({ kind = "concrete", color }) => {
  switch (kind) {
    case "stone":
      return (
        <svg width="54" height="54" viewBox="0 0 54 54">
          <polygon points="8,44 18,22 36,24 44,44" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="2.6" />
          <polygon points="16,24 27,10 38,24" fill={color} fillOpacity="0.34" stroke={color} strokeWidth="2.6" />
        </svg>
      );
    case "clay":
      return (
        <svg width="54" height="54" viewBox="0 0 54 54">
          <rect x="8" y="14" width="38" height="7" rx="3" fill={color} fillOpacity="0.32" stroke={color} strokeWidth="2.2" />
          <rect x="12" y="25" width="34" height="7" rx="3" fill={color} fillOpacity="0.45" stroke={color} strokeWidth="2.2" />
          <rect x="8" y="36" width="38" height="7" rx="3" fill={color} fillOpacity="0.32" stroke={color} strokeWidth="2.2" />
        </svg>
      );
    case "triangle":
      return (
        <svg width="54" height="54" viewBox="0 0 54 54">
          <polygon points="10,44 22,12 28,12 46,44" fill={color} fillOpacity="0.25" stroke={color} strokeWidth="2.6" />
          <line x1="6" y1="22" x2="18" y2="22" stroke={C.cyan} strokeWidth="2.5" />
          <line x1="4" y1="32" x2="16" y2="32" stroke={C.orange} strokeWidth="2.8" />
          <line x1="2" y1="41" x2="14" y2="41" stroke={C.crimson} strokeWidth="3.2" />
        </svg>
      );
    case "spillway":
      return (
        <svg width="54" height="54" viewBox="0 0 54 54">
          <path d="M6 18 L22 18 Q32 18 36 30 L46 42" fill="none" stroke={C.cyan} strokeWidth="4" strokeLinecap="round" />
          <polygon points="14,44 22,22 30,22 38,44" fill={color} fillOpacity="0.24" stroke={color} strokeWidth="2.4" />
        </svg>
      );
    case "turbine":
      return (
        <svg width="54" height="54" viewBox="0 0 54 54">
          <circle cx="27" cy="27" r="14" fill={color} fillOpacity="0.2" stroke={color} strokeWidth="2.8" />
          <circle cx="27" cy="27" r="5" fill={color} />
          <line x1="27" y1="6" x2="27" y2="14" stroke={color} strokeWidth="3" />
          <line x1="27" y1="40" x2="27" y2="48" stroke={color} strokeWidth="3" />
          <line x1="6" y1="27" x2="14" y2="27" stroke={color} strokeWidth="3" />
          <line x1="40" y1="27" x2="48" y2="27" stroke={color} strokeWidth="3" />
        </svg>
      );
    case "gauge":
      return (
        <svg width="54" height="54" viewBox="0 0 54 54">
          <circle cx="27" cy="30" r="17" fill={color} fillOpacity="0.16" stroke={color} strokeWidth="2.6" />
          <line x1="27" y1="30" x2="38" y2="19" stroke={C.crimson} strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="27" cy="30" r="3.5" fill={C.white} />
        </svg>
      );
    case "drain":
      return (
        <svg width="54" height="54" viewBox="0 0 54 54">
          <rect x="8" y="21" width="38" height="12" rx="6" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="2.6" />
          <line x1="16" y1="12" x2="38" y2="42" stroke={C.crimson} strokeWidth="3.4" strokeLinecap="round" />
        </svg>
      );
    case "warning":
      return (
        <svg width="54" height="54" viewBox="0 0 54 54">
          <polygon points="27,8 48,44 6,44" fill={color} fillOpacity="0.2" stroke={color} strokeWidth="2.8" />
          <line x1="27" y1="21" x2="27" y2="33" stroke={color} strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="27" cy="39" r="2.2" fill={color} />
        </svg>
      );
    default:
      return (
        <svg width="54" height="54" viewBox="0 0 54 54">
          <rect x="8" y="12" width="38" height="30" rx="6" fill={color} fillOpacity="0.2" stroke={color} strokeWidth="2.6" />
          <line x1="8" y1="22" x2="46" y2="22" stroke={color} strokeWidth="2" />
          <line x1="8" y1="32" x2="46" y2="32" stroke={color} strokeWidth="2" />
        </svg>
      );
  }
};

// ---------------------------------------------------------------------------
// 1. ModernStepBreakdown (v3 Compact Content-Hugging — ZERO Giant Empty Boxes!)
//    Max 2 per Long-Form / Max 1 per Short (enforced by Hard QC Gate #12).
// ---------------------------------------------------------------------------
export interface StepNode {
  number: string;
  title: string;
  detail: string;
  revealFrame: number; // Must come from exact word_triggers timestamp
  status?: "active" | "ok" | "warning" | "missing";
  icon?: StepIconKind;
}

export interface ModernStepBreakdownProps {
  kicker: string;
  headline: string;
  steps: StepNode[];
  activeIndex?: number;
  accent?: string;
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
    <AbsoluteFill
      style={{
        backgroundColor: C.bg,
        padding: "82px 96px 170px 96px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
      }}
    >
      {/* Clean Top Header */}
      <div
        style={{
          opacity: hdrIn,
          transform: `translateY(${interpolate(hdrIn, [0, 1], [-14, 0]).toFixed(1)}px)`,
          marginBottom: 42,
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

      {/* Compact Content-Hugging Cards with Vector Icons & Animated Connectors */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 18,
        }}
      >
        {steps.map((st, idx) => {
          if (frame < st.revealFrame) {
            return <div key={st.number} style={{ flex: 1 }} />;
          }
          const pop = spring({
            frame: frame - st.revealFrame,
            fps,
            config: { damping: 15, stiffness: 165 },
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
            <React.Fragment key={st.number}>
              {idx > 0 && (
                <svg width="34" height="34" viewBox="0 0 34 34" style={{ flexShrink: 0, opacity: pop }}>
                  <line x1="2" y1="17" x2="24" y2="17" stroke={borderCol} strokeWidth="3.5" strokeLinecap="round" />
                  <polyline points="18,9 28,17 18,25" fill="none" stroke={borderCol} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
              <div
                style={{
                  flex: 1,
                  height: "auto",
                  opacity: pop,
                  transform: `translateY(${interpolate(pop, [0, 1], [22, 0]).toFixed(1)}px) scale(${interpolate(
                    pop,
                    [0, 1],
                    [0.95, isFocused ? 1.03 : 1.0]
                  ).toFixed(3)})`,
                  backgroundColor: isMissing ? "rgba(230,57,70,0.14)" : "rgba(11,22,40,0.95)",
                  border: `3px solid ${borderCol}`,
                  borderRadius: 20,
                  padding: "24px 22px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 16,
                  boxShadow: isFocused ? "0 18px 40px rgba(0,0,0,0.65)" : "0 10px 24px rgba(0,0,0,0.45)",
                }}
              >
                {/* Top Row: Number Pill + Custom Vector Engineering Icon */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div
                    style={{
                      padding: "6px 14px",
                      borderRadius: 999,
                      backgroundColor: "rgba(7,11,20,0.94)",
                      border: `2.5px solid ${borderCol}`,
                      fontFamily: "JetBrains Mono, monospace",
                      fontSize: 22,
                      fontWeight: 900,
                      color: borderCol,
                    }}
                  >
                    {st.number}
                  </div>
                  <StepIcon kind={st.icon} color={borderCol} />
                </div>

                {/* Tight Typography */}
                <div>
                  <div
                    style={{
                      fontFamily: "Montserrat, Inter, sans-serif",
                      fontSize: steps.length >= 5 ? 24 : 28,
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
                      fontSize: steps.length >= 5 ? 18 : 20,
                      fontWeight: 600,
                      color: C.muted,
                      marginTop: 8,
                      lineHeight: 1.35,
                    }}
                  >
                    {st.detail}
                  </div>
                </div>

                {/* Compact Status Pill */}
                <div
                  style={{
                    alignSelf: "flex-start",
                    padding: "5px 14px",
                    borderRadius: 999,
                    backgroundColor: isMissing
                      ? "rgba(230,57,70,0.22)"
                      : isOk
                        ? "rgba(34,197,94,0.18)"
                        : "rgba(56,189,248,0.16)",
                    border: `1.5px solid ${borderCol}`,
                    fontFamily: "JetBrains Mono, monospace",
                    fontSize: 14,
                    fontWeight: 800,
                    color: borderCol,
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                  }}
                >
                  {isMissing ? "MISSING STEP" : isWarn ? "CRITICAL RISK" : isOk ? "LOCKED IN" : "ACTIVE BEAT"}
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// 2. AnnotatedCalloutBoard — Split-Screen Cutaway + Word-Synced Callouts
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
// 3. StatImpactCard (v3 — NO Fake Loading Bar, 3 Varied Layouts!)
//    Max 3 per Long-Form / Max 1 per Short (enforced by Hard QC Gate #12).
//    ONLY for rare emotional or historical punctuation — NEVER physical physics!
// ---------------------------------------------------------------------------
export interface StatImpactCardProps {
  kicker: string;
  statText: string;
  contextLine: string;
  subDetail?: string;
  layout?: "kinetic_counter" | "split_comparison" | "timeline_marker";
  compareLeft?: string;
  compareRight?: string;
  timelineYearStart?: string;
  timelineYearEnd?: string;
  accent?: string;
}

export const StatImpactCard: React.FC<StatImpactCardProps> = ({
  kicker,
  statText,
  contextLine,
  subDetail,
  layout = "kinetic_counter",
  compareLeft,
  compareRight,
  timelineYearStart = "1889",
  timelineYearEnd = "2005",
  accent = C.yellow,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cardIn = spring({ frame, fps, config: { damping: 18, stiffness: 120 } });
  const nodeP = interpolate(frame, [6, 34], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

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
          width: 1380,
          opacity: cardIn,
          transform: `scale(${interpolate(cardIn, [0, 1], [0.95, 1]).toFixed(3)})`,
          backgroundColor: "rgba(11, 22, 40, 0.94)",
          border: `3px solid ${accent}`,
          borderRadius: 24,
          padding: "52px 72px",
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
            fontSize: 20,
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
            fontSize: 98,
            fontWeight: 900,
            color: accent,
            lineHeight: 1.05,
            marginTop: 18,
          }}
        >
          {statText}
        </div>
        <div
          style={{
            fontFamily: "Montserrat, Inter, sans-serif",
            fontSize: 34,
            fontWeight: 800,
            color: C.white,
            marginTop: 16,
            maxWidth: 1120,
            lineHeight: 1.25,
          }}
        >
          {contextLine}
        </div>

        {layout === "timeline_marker" && (
          <div style={{ width: "80%", marginTop: 34, display: "flex", alignItems: "center", gap: 18 }}>
            <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 22, fontWeight: 900, color: C.crimson }}>
              {timelineYearStart}
            </span>
            <div style={{ flex: 1, height: 4, backgroundColor: "rgba(148,163,184,0.28)", position: "relative" }}>
              <div style={{ width: `${(nodeP * 100).toFixed(1)}%`, height: "100%", backgroundColor: accent }} />
              <div
                style={{
                  position: "absolute",
                  left: `${(nodeP * 100).toFixed(1)}%`,
                  top: -7,
                  width: 18,
                  height: 18,
                  borderRadius: "50%",
                  backgroundColor: accent,
                  transform: "translateX(-50%)",
                }}
              />
            </div>
            <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 22, fontWeight: 900, color: accent }}>
              {timelineYearEnd}
            </span>
          </div>
        )}

        {layout === "split_comparison" && compareLeft && compareRight && (
          <div style={{ width: "86%", marginTop: 30, display: "flex", gap: 24 }}>
            <div style={{ flex: 1, padding: "16px 20px", borderRadius: 12, backgroundColor: "rgba(7,11,20,0.85)", borderLeft: `5px solid ${C.cyan}`, textAlign: "left", fontFamily: "Inter, sans-serif", fontSize: 21, fontWeight: 700, color: C.white }}>
              {compareLeft}
            </div>
            <div style={{ flex: 1, padding: "16px 20px", borderRadius: 12, backgroundColor: "rgba(7,11,20,0.85)", borderLeft: `5px solid ${accent}`, textAlign: "left", fontFamily: "Inter, sans-serif", fontSize: 21, fontWeight: 700, color: C.white }}>
              {compareRight}
            </div>
          </div>
        )}

        {layout === "kinetic_counter" && (
          <div style={{ width: 120, height: 4, borderRadius: 99, backgroundColor: accent, marginTop: 28, opacity: 0.9 }} />
        )}

        {subDetail && (
          <div
            style={{
              fontFamily: "JetBrains Mono, monospace",
              fontSize: 19,
              fontWeight: 700,
              color: C.muted,
              marginTop: 20,
            }}
          >
            {subDetail}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
