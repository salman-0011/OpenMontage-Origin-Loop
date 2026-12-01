# Origin Loop Studio — Complete Command & Daily Run Guide

Everything you need to run the entire **Origin Loop (`@OriginLoop`)** system smoothly — zero LLM-hopping, zero duplicate topics, zero context loss.

---

## 1. Quick Start — Launch the Studio Control Center UI

Run this single command from the repo root (`/home/salman/Desktop/openmontage setup/OpenMontage`):

```bash
.venv/bin/python studio.py ui
```

Then open in your browser:

```text
http://127.0.0.1:8765
```

> **Pro Tip (1-Click Direct Launch into Antigravity):**
> - If you ask Antigravity to start the UI (`studio.py ui`), the header shows **`🟢 Antigravity Direct Launch: Ready`**. Clicking **`🚀 Start in Antigravity`** on any topic card opens a **brand-new clean Antigravity chat** automatically loaded with that topic — **zero copy-paste!**
> - If you start the UI from a normal terminal, the header shows **`🟡 DB Sync Mode`**. Clicking **`🚀 Start in Antigravity`** still locks that topic in `studio.db`, so in Antigravity you just type **`start today`** (no copy-paste!).

Custom port or no auto-browser:

```bash
.venv/bin/python studio.py ui --port 8765 --no-open
```

---

## 2. Daily 5-Step Workflow (1 High-Retention Short / Day)

### Step 1 — Lock Your 7 Topics for the Week (Once a Week)
1. Open **http://127.0.0.1:8765** → **This Week** tab.
2. Click **`✨ Generate 7 Topics`** (pulls real English Tier-1 YouTube Outlier & US Search signals across all 4 Origin Loop pillars).
3. Want to change one day before producing it?
   - Click **`↻ Swap`** to replace only that day (old topic is permanently blacklisted).
   - Or click **`✎ My Topic`** to type your own idea (automatically blocked if it overlaps with Permanent History or any past episode!).
4. **Hard 7-of-7 Lock:** The **`Generate Next 7 Topics`** button stays **🔒 LOCKED** until all 7 current topics are marked Done.

### Step 2 — Start Today's Video in Antigravity (Zero Copy-Paste)
- Click **`🚀 Start in Antigravity`** on today's card.
- Antigravity opens a fresh, clean session (zero context overflow!), reads `ORIGIN_LOOP_BIBLE.md` + `studio.py today`, and prepares **Checkpoint 1**:
  - 2-source verified facts
  - 85–92 word English Short script
  - Scene plan + Flow (Veo) & Nano Banana prompts saved to `studio.db`

### Step 3 — Generate & Upload Flow / Nano Media (Zero Manual Renaming!)
1. Switch to the **`🎬 OpenMontage Production`** tab inside **http://127.0.0.1:8765**.
2. Click your episode → click **`📋 Copy Prompt`** on each **Flow Veo** and **Nano Still** card.
3. Click **`📁 Upload Clip`** / **`📁 Upload Still`** (or **drag & drop** your downloaded file right onto that card!):
   - Automatically renames & saves to the exact required path (`projects/<slug>/assets/hero_clips/<scene_id>.mp4` or `projects/<slug>/assets/images/<scene_id>.png`)
   - Auto-converts `.jpg`/`.webp` stills to crisp `.png`
   - Automatically enforces the Global SHA-256 Zero-Reuse Lock and flips the badge to **`DROPPED ✓`**!

### Step 4 — Render, 12-Gate QC & Copy YouTube SEO
1. Click **`🚀 Continue in Antigravity`** on the episode card (or tell Antigravity `"media dropped, render <slug>"`).
2. Once rendered, click **`🛡️ Run 12-Gate QC`** inside the UI to verify all 12 quality gates.
3. Click **`📋 Copy SEO`** inside the UI to copy ready-to-paste YouTube Titles, Description, Tags, and Pinned Comment.

### Step 5 — Permanently Mark Done (Unlocks Next Day & Saves History)
1. Go back to **This Week** tab in **http://127.0.0.1:8765**.
2. Click **`✓ Mark Done`** on today's topic and confirm.
   - **Permanent & Irreversible:** Cannot be unmarked.
   - Recorded forever in **Permanent History** with today's exact date (`YYYY-MM-DD`).
   - Used automatically on every future week so **nothing ever repeats**.
3. Once **`7 / 7 Done`**, **`✨ Generate Next 7 Topics`** unlocks automatically!

---

## 3. Complete CLI Reference (All Studio Commands)

All commands run from the repo root using `.venv/bin/python`:

### Weekly Topic Studio & Daily Focus
```bash
# Start the All-in-One Studio Web UI (http://127.0.0.1:8765)
.venv/bin/python studio.py ui

# View the locked 7-day calendar in terminal
.venv/bin/python studio.py week

# Generate & lock the next 7 topics via terminal (only allowed when 7/7 are Done)
.venv/bin/python studio.py week --generate

# Print ONLY today's active topic (~150 tokens — zero context loss for any new AI chat)
.venv/bin/python studio.py today

# Irreversibly mark today's topic Done from terminal (saves today's date in Permanent History)
.venv/bin/python studio.py today --done
```

### Episode Production, Prompts, Media Check & QC
```bash
# Episode dashboard (all episodes, drop progress, duration, QC status)
.venv/bin/python studio.py list

# Show Flow/Nano prompts in terminal OR open standalone 1-click Copy HTML board
.venv/bin/python studio.py prompts <slug>
.venv/bin/python studio.py prompts <slug> --html --open

# Verify dropped clips/stills + Global SHA-256 Zero-Reuse Lock
.venv/bin/python studio.py check <slug>

# View, export, or re-import an episode script cleanly
.venv/bin/python studio.py script <slug>
.venv/bin/python studio.py script <slug> --export /tmp/<slug>_script.txt
.venv/bin/python studio.py script <slug> --import /tmp/<slug>_script.txt

# Print copy-ready YouTube Title, Description, Tags, Pinned Comment
.venv/bin/python studio.py seo <slug>

# Run 12-Gate Hard Documentary QC (add --record to log result in studio.db)
.venv/bin/python studio.py qc <slug>
.venv/bin/python studio.py qc <slug> --record

# Sync a project folder (projects/<slug>/) into studio.db
.venv/bin/python studio.py sync <slug>
```

### Search, Preferences & Database Backups
```bash
# Search across all episodes, verified facts, scripts, and prompts
.venv/bin/python studio.py search "<keyword>"

# View or change channel defaults in studio.db
.venv/bin/python studio.py prefs
.venv/bin/python studio.py prefs voice=Charon

# Create timestamped SQL + JSON backup inside backups/ (safe local snapshot)
.venv/bin/python studio.py backup
```

---

## 4. Optional Upgrades & Maintenance

### Optional: Add Free YouTube Data API v3 Key (Extra US Shorts Outliers)
The Weekly Topic Studio works **$0 with ZERO API keys** out of the box (12 curated English Tier-1 YouTube RSS outlier feeds + YouTube US Search Autocomplete + Hacker News engineering filter).
If you ever want extra live US Shorts `views / subscribers` outlier search, add this one line to `.env`:

```env
YOUTUBE_API_KEY=your_free_google_cloud_youtube_api_key
```

### Push Code Changes to GitHub (`salman-0011/OpenMontage-Origin-Loop`)
```bash
git status
git add -A
git commit -m "chore: update Origin Loop Studio setup"
git push
```
> Note: `.env`, `studio.db`, `backups/`, `projects/`, `.venv/`, and `node_modules/` are safely ignored by `.gitignore` and are never uploaded to GitHub.

### Troubleshooting
- **Port 8765 already in use:** Run `.venv/bin/python studio.py ui --port 8766` and open `http://127.0.0.1:8766`.
- **Starting a brand-new Antigravity chat without losing context:** Simply run `.venv/bin/python studio.py today` (or tell Antigravity `"start today"`). Never paste long old chats!
