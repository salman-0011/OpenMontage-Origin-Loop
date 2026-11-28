# OpenMontage — Origin Loop Edition (`@OriginLoop`)

**MANDATORY: Read [`ORIGIN_LOOP_BIBLE.md`](ORIGIN_LOOP_BIBLE.md) before starting any production task.**

Single-Source-of-Truth Studio Map:
- **Rules & Craft Bible:** [`ORIGIN_LOOP_BIBLE.md`](ORIGIN_LOOP_BIBLE.md)
- **Pipeline Manifest & Brand Tokens:** [`pipeline_defs/origin-loop.yaml`](pipeline_defs/origin-loop.yaml) · [`styles/origin-loop.yaml`](styles/origin-loop.yaml)
- **Studio Database & CLI (`\$0` SQLite WAL):** [`lib/studio_db.py`](lib/studio_db.py) · [`studio.py`](studio.py) (stores all episodes, facts, scripts, Flow/Nano prompts, SEO, global SHA-256 asset registry, and QC runs in `studio.db` — zero loose `.md` files per episode)
- **Deterministic Media & QC Helpers:** [`lib/origin_loop_utils.py`](lib/origin_loop_utils.py)
