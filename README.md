# OpenMontage — Origin Loop Edition (`@OriginLoop`)

Lean, customized documentary & YouTube Shorts production studio built for **Origin Loop** (engineering, science, machines, everyday hidden designs, and forgotten inventions).

## Quick Start

1. **Launch the All-in-One Studio Control Center UI:**
   ```bash
   .venv/bin/python studio.py ui
   ```
   Open **http://127.0.0.1:8765** in your browser.
2. **Full Step-by-Step Commands & Daily Workflow:**
   Read [`studio-guide/HOW_TO_RUN.md`](studio-guide/HOW_TO_RUN.md).
3. **Production Rules & Craft Bible:**
   Read [`ORIGIN_LOOP_BIBLE.md`](ORIGIN_LOOP_BIBLE.md).

## Core Architecture

- **Weekly Locked Topic Studio (`lib/topic_scout.py`, `lib/weekly_ui.py`, `studio.db`):**
  - Pulls real English Tier-1 YouTube Shorts outliers (`YOUTUBE_API_KEY` + 12 curated YouTube RSS channels + US Autocomplete + HN engineering filter).
  - Strict **7-of-7 Lock**: next 7 topics unlock only after all 7 current topics are permanently **Marked Done** (saved to Permanent History with date so nothing ever repeats).
  - **1-Click `🚀 Start in Antigravity`** + inline **`🎬 OpenMontage Production`** tab (Prompt Board, Check Drops, 12-Gate QC, Copy SEO).
- **9/10 Origin Loop Signature Visual System (`remotion-composer/src/origin-loop/OriginLoopShort.tsx`):**
  - Data-driven Remotion composition (`OriginLoopShort` 9:16 & `OriginLoopLong` 16:9) unifying **Flow Veo Cinema (`FLOW_CLIP`)**, **Nano Banana 3D Illustrated Cutaways + Word-Synced Force Arrows (`NANO_CUTAWAY`)**, **3D-Tilted Satellite Maps (`SATELLITE_MAP`)**, and **Cinema-Backdrop Kinetic Stats (`CINEMA_STAT`)**.
- **Lean Toolset (`35 tools`):** Pruned of stock footage, avatar/talking-head, GPU-only models, and unused pipelines.
