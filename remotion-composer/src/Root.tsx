import React from "react";
import { CalculateMetadataFunction, Composition } from "remotion";
import {
  OriginLoopShort,
  OriginLoopShortProps,
} from "./origin-loop/OriginLoopShort";
import { CaptionOverlay, WordCaption } from "./components/CaptionOverlay";

const calcOriginLoopMeta: CalculateMetadataFunction<OriginLoopShortProps> = async ({
  props,
}) => {
  const total = (props.scenes || []).reduce(
    (sum, s) => sum + Math.max(1, s.durationInFrames || 90),
    0
  );
  return {
    durationInFrames: Math.max(30, total),
    fps: 30,
  };
};

const defaultShortProps: OriginLoopShortProps = {
  title: "Origin Loop Short Preview",
  scenes: [],
  captions: [],
  techWords: [],
  enableCutFlash: true,
};

export const Root: React.FC = () => {
  return (
    <>
      {/* Primary 9:16 YouTube Shorts — 9/10 Origin Loop Signature Visual System */}
      <Composition
        id="OriginLoopShort"
        component={OriginLoopShort}
        durationInFrames={1200}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultShortProps}
        calculateMetadata={calcOriginLoopMeta}
      />

      {/* Primary 16:9 Long-Form Documentary — Origin Loop Signature Visual System */}
      <Composition
        id="OriginLoopLong"
        component={OriginLoopShort}
        durationInFrames={3600}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={defaultShortProps}
        calculateMetadata={calcOriginLoopMeta}
      />

      {/* Standalone Transparent RGBA Kinetic Captions Overlay (used by remotion_caption_burn) */}
      <Composition
        id="CaptionOverlay"
        component={CaptionOverlay}
        durationInFrames={300}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{
          words: [] as WordCaption[],
          wordsPerPage: 3,
          fontSize: 56,
          color: "#FFFFFF",
          highlightColor: "#FFD400",
          backgroundColor: "rgba(7, 11, 20, 0.82)",
        }}
      />
    </>
  );
};
