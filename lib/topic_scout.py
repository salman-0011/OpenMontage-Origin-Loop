"""Origin Loop (@OriginLoop) — Context-Safe English Tier-1 Topic Scout Engine (Pillar 1).

Design goals:
  1. Zero LLM-hopping: 100% deterministic data-backed topic discovery in Python.
  2. Zero context-window overflow: raw API/RSS feeds stay in Python memory and
     normalized top winners live in SQLite (`studio.db:topic_ideas`). CLI views
     always emit compact, token-bounded summaries (<= 5 rows / ~250 tokens).
  3. Zero mandatory paid APIs ($0 default):
       - Official YouTube Channel RSS XML feeds (12 curated English Tier-1
         engineering/science channels) WITH live view counts -> computes true
         channel-relative Outlier Ratio (`views / channel_median_views`).
       - Official YouTube US English Search Autocomplete (`hl=en&gl=US`).
       - Hacker News Algolia API (filtered strictly to physical engineering,
         inventions, machines, and hidden-origin stories — zero SaaS/code noise).
       - Optional auto-upgrade: if `YOUTUBE_API_KEY` is set in `.env`, also runs
         YouTube Data API v3 US Shorts Outlier Search (`views / subscribers`).
  4. Never unmanageable: deduplicates against existing episodes & skipped topics,
     and auto-prunes stale/low-ranked `new` items on every run.
"""

from __future__ import annotations

import math
import os
import re
import statistics
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests

from lib import studio_db

USER_AGENT = "linux:origin-loop-scout:v1.0 (Origin Loop Studio)"
HTTP_TIMEOUT = 9.0

# 12 verified Tier-1 English Engineering / Science / Tech / Invention channels
CURATED_YT_CHANNELS: list[tuple[str, str]] = [
    ("Veritasium", "UCHnyfMqiRRG1u-2MsSQLbXA"),
    ("Real Engineering", "UCR1IuLEqb6UEA_zQ81kwXfg"),
    ("Practical Engineering", "UCMOqf8ab-42UUQIdVoKwjlQ"),
    ("SmarterEveryDay", "UC6107grRI4m0o2-emgoDnAA"),
    ("Branch Education", "UCdp4_l1vPmpN-gDbUwhaRUQ"),
    ("Technology Connections", "UCy0tKL1T7wFoYcxCe0xjN6Q"),
    ("Mustard", "UC1ZBQ-F-yktYD4m5AzM6pww"),
    ("Stuff Made Here", "UCj1VqrHhDte54oLgPG4xpuQ"),
    ("Mark Rober", "UCY1kMZp36IQSyNx_9h4mpCg"),
    ("RealLifeLore", "UCP5tjEmvPItGyLhmjdwP7Ww"),
    ("Neo", "UCtYKe7-XbaDjpUwcU5x0bLg"),
    ("Lesics", "UCqZQJ4600a9wIfMPbYc60OQ"),
]

# High-curiosity US English YouTube autocomplete stems aligned to Origin Loop's 4 pillars
YT_SUGGEST_SEEDS: list[tuple[str, str]] = [
    ("why do airplanes have", "everyday_design"),
    ("why do ships have", "everyday_design"),
    ("why do trains have", "everyday_design"),
    ("why do bridges have", "everyday_design"),
    ("why do elevators have", "everyday_design"),
    ("how did they build the", "mega_machines"),
    ("largest machine ever built", "mega_machines"),
    ("engineering disaster caused by", "engineering_fails"),
    ("why did the dam collapse", "engineering_fails"),
    ("accidental invention that changed", "hidden_origins"),
    ("forgotten invention", "hidden_origins"),
    ("real reason why manholes", "everyday_design"),
]

# Hacker News physical engineering / invention / origin queries (filtered against pure software)
HN_QUERIES: list[tuple[str, str]] = [
    ("engineering disaster", "engineering_fails"),
    ("mechanical engineering", "mega_machines"),
    ("how it works machine", "everyday_design"),
    ("forgotten invention", "hidden_origins"),
]

# Origin Loop 4-Pillar keyword signatures
PILLAR_KEYWORDS: dict[str, set[str]] = {
    "engineering_fails": {
        "collapse", "collapsed", "disaster", "failed", "failure", "catastrophe",
        "exploded", "explosion", "sank", "sink", "sinking", "crash", "crashed",
        "meltdown", "crack", "fatal", "flaw", "mistake", "almost", "destroy",
        "destroyed", "broke", "broken", "trapped", "emergency", "recall", "breach",
        "blackout", "implosion", "imploded", "fire", "burned", "derail",
    },
    "mega_machines": {
        "engine", "turbine", "reactor", "rocket", "submarine", "aircraft", "plane",
        "jet", "ship", "tanker", "crane", "excavator", "tunnel", "bridge", "dam",
        "skyscraper", "tower", "train", "locomotive", "satellite", "telescope",
        "collider", "factory", "machine", "hydraulic", "gear", "motor", "rotor",
        "propeller", "carrier", "elevator", "drill", "boring", "canal", "lock",
        "megastructure", "powerplant", "grid", "transformer", "cable", "pipeline",
        "tank", "helicopter", "spaceship", "shuttle", "missile", "radar", "sonar",
    },
    "hidden_origins": {
        "invented", "invention", "origin", "origins", "history", "forgotten",
        "accident", "accidental", "secret", "hidden", "actually", "originally",
        "discovered", "discovery", "century", "ancient", "ww2", "cold war",
        "patent", "genius", "ban", "banned", "illegal", "mystery", "myth",
        "scientist", "engineer", "first", "1800s", "1900s", "1950s", "1960s",
    },
    "everyday_design": {
        "hole", "bump", "groove", "shape", "round", "tiny", "button",
        "window", "door", "road", "highway", "rail", "tire", "wheel",
        "zipper", "microwave", "fridge", "refrigerator", "toaster", "bulb", "led",
        "battery", "glass", "mirror", "clock", "watch", "lock", "key", "toilet",
        "faucet", "valve", "pipe", "wire", "plug", "outlet", "magnet", "spring",
        "barcode", "qr", "gps", "wifi", "fiber", "chip", "transistor", "sensor",
        "tape", "glue", "paint", "concrete", "asphalt", "paper", "card",
        "microsd", "sd", "usb", "screen", "pixel", "speaker", "headphone",
    },
}

# Hard off-brand blocklist (keeps backlog 100% pure Origin Loop)
BLOCKLIST_PATTERNS = re.compile(
    r"\b("
    r"giveaway|merch|crunchlabs|patreon|sponsor|unboxing|vlog|livestream|q&a|"
    r"podcast|announcement|channel update|behind the scenes|tour of my|"
    r"trump|biden|election|senate|congress|democrat|republican|geopolitic|"
    r"israel|gaza|ukraine war|russia war|nato|immigration|border wall|tariff|"
    r"crypto|bitcoin|ethereum|nft|stock market|wall street|billionaire|"
    r"kardashian|celebrity|oscars|grammy|netflix|marvel|anime|minecraft|"
    r"fortnite|roblox|prank|challenge|blindfolded|world record|olympics|"
    r"react\.js|javascript|typescript|kubernetes|docker|nextjs|tailwind|container|"
    r"works on my machine|devops|microservice|compiler|software|disassembler|"
    r"reverse engineering|open source|github|linux|libre|database|postgres|"
    r"llm|chatgpt|openai|anthropic|claude code|hiring|show hn|ask hn|launch hn|"
    r"saas|startup|venture capital|y combinator|rust lang|python 3\."
    r")\b",
    re.IGNORECASE,
)

# Physical / scientific domain gate (candidate must touch at least one concrete domain signal)
ORIGIN_LOOP_DOMAIN_RE = re.compile(
    r"\b("
    r"engine|machine|mechanical|engineering|physics|science|scientific|invent\w*|"
    r"bridge|dam|tunnel|ship|boat|submarine|plane|airplane|aircraft|jet|rocket|"
    r"train|rail\w*|track|car|tire|wheel|brake|gear|valve|pump|pipe|turbine|"
    r"reactor|nuclear|power|grid|electric\w*|battery|solar|magnet\w*|laser|"
    r"radar|sonar|satellite|telescope|space|astronaut|iss|moon|mars|orbit|"
    r"building|skyscraper|tower|concrete|steel|glass|metal|alloy|diamond|gold|"
    r"water|ocean|sea|wave|ice|lightning|sound|light|x-ray|radio|signal|fiber|"
    r"cable|chip|microchip|transistor|cpu|computer|camera|lens|clock|watch|"
    r"elevator|escalator|crane|drill|excavator|factory|robot|drone|sensor|"
    r"lock|key|zipper|microwave|fridge|toaster|bulb|led|lamp|wire|plug|road|"
    r"highway|asphalt|manhole|sewer|canal|port|runway|wing|propeller|rotor|"
    r"collapse\w*|disaster|explosion|meltdown|implo\w*|sink\w*|sank|crash\w*|"
    r"pressure|gravity|friction|heat|thermal|hydraulic|pneumatic|aerodynamic|"
    r"tape|glue|spring|bolt|screw|rivet|weld|mirror|window|door|helmet|armor|"
    r"ancient|roman|egypt|industrial|steam|telegraph|telephone|typewriter|vinyl"
    r")\b",
    re.IGNORECASE,
)


def _format_views(n: int | None) -> str:
    if not n or n <= 0:
        return ""
    if n >= 1_000_000:
        return f"{n / 1_000_000:.1f}M"
    if n >= 1_000:
        return f"{n / 1_000:.0f}K"
    return str(n)


def _normalize_tokens(text: str) -> set[str]:
    stop = {
        "the", "a", "an", "of", "to", "in", "on", "for", "and", "or", "is", "are",
        "was", "were", "how", "why", "what", "this", "that", "with", "from", "you",
        "your", "actually", "really", "ever", "does", "did", "have", "has", "can",
        "short", "shorts", "video", "about", "into", "their", "they", "them",
    }
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    return {w for w in words if len(w) > 2 and w not in stop}


def _is_duplicate_of_episodes(title: str, covered: list[dict[str, str]]) -> bool:
    t_toks = _normalize_tokens(title)
    if not t_toks:
        return True
    for ep in covered:
        e_toks = _normalize_tokens(f"{ep.get('slug', '')} {ep.get('title', '')}")
        if not e_toks:
            continue
        overlap = len(t_toks & e_toks)
        ratio = overlap / max(1, min(len(t_toks), len(e_toks)))
        if overlap >= 2 and ratio >= 0.45:
            return True
    return False


def classify_pillar(title: str, fallback: str = "everyday_design") -> str:
    low = (title or "").lower()
    words = set(re.findall(r"[a-z0-9]+", low))
    scores: dict[str, int] = {}
    for pillar, kws in PILLAR_KEYWORDS.items():
        score = len(words & kws)
        for kw in kws:
            if " " in kw and kw in low:
                score += 2
        scores[pillar] = score
    best_pillar, best_val = max(scores.items(), key=lambda kv: kv[1])
    return best_pillar if best_val > 0 else fallback


def is_origin_loop_fit(title: str) -> bool:
    clean = (title or "").strip()
    if len(clean) < 14 or len(clean) > 140:
        return False
    if BLOCKLIST_PATTERNS.search(clean):
        return False
    # Reject non-English heavy unicode titles (keep English Tier-1 focus)
    ascii_ratio = sum(1 for c in clean if ord(c) < 128) / max(1, len(clean))
    if ascii_ratio < 0.85:
        return False
    return bool(ORIGIN_LOOP_DOMAIN_RE.search(clean))


def build_hook_seed(title: str, pillar: str) -> str:
    t = re.sub(r"\s+", " ", (title or "").strip()).rstrip(".!?")
    if pillar == "engineering_fails":
        return f"Open on the exact failure moment + 1 shocking number behind: {t}"[:155]
    if pillar == "mega_machines":
        return f"Start with extreme scale/impossible constraint, then show the hidden mechanism: {t}"[:155]
    if pillar == "hidden_origins":
        return f"Flip the common assumption in 2s with the surprising origin of: {t}"[:155]
    return f"Zoom into the tiny overlooked detail viewers see daily, then reveal the physics: {t}"[:155]


def _hookability_bonus(title: str) -> float:
    low = title.lower()
    bonus = 0.0
    if any(low.startswith(p) for p in ("why ", "how ", "what happens", "the real reason", "can a ")):
        bonus += 10.0
    if "?" in title:
        bonus += 5.0
    if re.search(r"\b\d+[\d,\.]*\b", title):
        bonus += 6.0
    if any(w in low for w in ("impossible", "secret", "hidden", "never", "almost", "weird", "actually", "tiny", "single")):
        bonus += 6.0
    if 28 <= len(title) <= 78:
        bonus += 4.0
    return bonus


# ---------------------------------------------------------------------------
# Source 1: Curated Tier-1 English YouTube RSS Outlier Radar ($0, zero key)
# ---------------------------------------------------------------------------

def _fetch_one_yt_rss(channel_name: str, channel_id: str) -> list[dict[str, Any]]:
    url = f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"
    try:
        r = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=HTTP_TIMEOUT)
        if r.status_code != 200:
            return []
        root = ET.fromstring(r.text)
    except Exception:
        return []

    ns = {
        "atom": "http://www.w3.org/2005/Atom",
        "media": "http://search.yahoo.com/mrss/",
    }
    raw_entries: list[dict[str, Any]] = []
    for entry in root.findall("atom:entry", ns):
        title_el = entry.find("atom:title", ns)
        link_el = entry.find("atom:link", ns)
        pub_el = entry.find("atom:published", ns)
        stats_el = entry.find("media:group/media:community/media:statistics", ns)
        title = (title_el.text or "").strip() if title_el is not None else ""
        href = link_el.attrib.get("href", "") if link_el is not None else ""
        views = int(stats_el.attrib.get("views", "0")) if stats_el is not None else 0
        published = (pub_el.text or "")[:10] if pub_el is not None else ""
        if title and views > 0:
            raw_entries.append({
                "title": title,
                "url": href,
                "views": views,
                "published": published,
                "is_short": "/shorts/" in href,
            })

    if not raw_entries:
        return []

    median_views = max(1.0, float(statistics.median(e["views"] for e in raw_entries)))
    results: list[dict[str, Any]] = []
    for e in raw_entries:
        if not is_origin_loop_fit(e["title"]):
            continue
        ratio = e["views"] / median_views
        # Composite 0..100 score: Outlier ratio (max 42) + log views (max 28) + hookability (max 31)
        outlier_pts = min(42.0, 14.0 * math.log2(max(1.0, ratio + 0.5)))
        view_pts = min(28.0, max(0.0, (math.log10(max(1000, e["views"])) - 3.5) * 7.5))
        short_boost = 5.0 if e["is_short"] else 0.0
        score = min(99.0, outlier_pts + view_pts + _hookability_bonus(e["title"]) + short_boost)
        pillar = classify_pillar(e["title"])
        tag = "Short" if e["is_short"] else "YT"
        proof = f"{ratio:.1f}x {tag} · {_format_views(e['views'])}"
        results.append({
            "title": e["title"],
            "pillar": pillar,
            "source": "yt_outlier",
            "source_channel": channel_name,
            "source_url": e["url"],
            "proof_metric": proof,
            "demand_score": round(score, 1),
            "outlier_ratio": round(ratio, 2),
            "views": e["views"],
            "hook_seed": build_hook_seed(e["title"], pillar),
        })
    return results


def fetch_youtube_rss_outliers() -> list[dict[str, Any]]:
    ideas: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(_fetch_one_yt_rss, name, cid) for name, cid in CURATED_YT_CHANNELS]
        for f in as_completed(futs):
            try:
                ideas.extend(f.result())
            except Exception:
                pass
    return ideas


# ---------------------------------------------------------------------------
# Source 2: Optional YouTube Data API v3 US Shorts Outliers (if YOUTUBE_API_KEY)
# ---------------------------------------------------------------------------

def _load_youtube_api_key() -> str:
    key = (os.getenv("YOUTUBE_API_KEY") or "").strip()
    if key:
        return key
    env_file = Path(__file__).resolve().parent.parent / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if s.startswith("YOUTUBE_API_KEY="):
                val = s.split("=", 1)[1].strip().strip('"').strip("'")
                if val:
                    return val
    return ""


def fetch_youtube_api_shorts() -> list[dict[str, Any]]:
    api_key = _load_youtube_api_key()
    if not api_key:
        return []
    published_after = (datetime.now(timezone.utc) - timedelta(days=90)).strftime("%Y-%m-%dT%H:%M:%SZ")
    queries = [
        "how does engineering work",
        "why do airplanes ships have",
        "engineering disaster explained",
        "forgotten invention origin",
    ]
    video_ids: list[str] = []
    for q in queries:
        try:
            r = requests.get(
                "https://www.googleapis.com/youtube/v3/search",
                params={
                    "part": "snippet",
                    "q": q,
                    "type": "video",
                    "videoDuration": "short",
                    "order": "viewCount",
                    "regionCode": "US",
                    "relevanceLanguage": "en",
                    "publishedAfter": published_after,
                    "maxResults": 8,
                    "key": api_key,
                },
                timeout=HTTP_TIMEOUT,
            )
            if r.status_code != 200:
                return []
            for item in r.json().get("items", []):
                vid = item.get("id", {}).get("videoId")
                if vid:
                    video_ids.append(vid)
        except Exception:
            return []

    if not video_ids:
        return []
    unique_vids = list(dict.fromkeys(video_ids))[:30]
    try:
        vr = requests.get(
            "https://www.googleapis.com/youtube/v3/videos",
            params={"part": "snippet,statistics", "id": ",".join(unique_vids), "key": api_key},
            timeout=HTTP_TIMEOUT,
        )
        if vr.status_code != 200:
            return []
        vitems = vr.json().get("items", [])
    except Exception:
        return []

    ch_ids = list({v["snippet"]["channelId"] for v in vitems if v.get("snippet", {}).get("channelId")})
    subs_map: dict[str, int] = {}
    if ch_ids:
        try:
            cr = requests.get(
                "https://www.googleapis.com/youtube/v3/channels",
                params={"part": "statistics", "id": ",".join(ch_ids[:50]), "key": api_key},
                timeout=HTTP_TIMEOUT,
            )
            if cr.status_code == 200:
                for c in cr.json().get("items", []):
                    subs_map[c["id"]] = max(1, int(c.get("statistics", {}).get("subscriberCount", 1)))
        except Exception:
            pass

    ideas: list[dict[str, Any]] = []
    for v in vitems:
        snip = v.get("snippet", {})
        stats = v.get("statistics", {})
        raw_title = (snip.get("title") or "").strip()
        # Strip noisy YouTube Shorts hashtags (#shorts, #engineering, etc.) for crisp studio cards
        title = re.sub(r"\s*#\S+", "", raw_title).strip(" -|–—")
        if not is_origin_loop_fit(title):
            continue
        views = int(stats.get("viewCount", 0))
        if views < 25_000:
            continue
        subs = subs_map.get(snip.get("channelId", ""), 100_000)
        ratio = views / max(1000, subs)
        score = min(99.0, 20.0 * math.log2(max(1.0, ratio + 1.0)) + min(25.0, math.log10(views) * 3.5) + _hookability_bonus(title))
        pillar = classify_pillar(title)
        ideas.append({
            "title": title,
            "pillar": pillar,
            "source": "yt_api",
            "source_channel": snip.get("channelTitle"),
            "source_url": f"https://www.youtube.com/shorts/{v['id']}",
            "proof_metric": f"{ratio:.1f}x subs · {_format_views(views)}",
            "demand_score": round(score, 1),
            "outlier_ratio": round(ratio, 2),
            "views": views,
            "hook_seed": build_hook_seed(title, pillar),
        })
    return ideas


# ---------------------------------------------------------------------------
# Source 3: YouTube US Real-Time English Search Demand ($0, zero key)
# ---------------------------------------------------------------------------

def fetch_youtube_us_suggest() -> list[dict[str, Any]]:
    ideas: list[dict[str, Any]] = []
    for seed, default_pillar in YT_SUGGEST_SEEDS:
        try:
            r = requests.get(
                "https://suggestqueries.google.com/complete/search",
                params={"client": "firefox", "ds": "yt", "hl": "en", "gl": "US", "q": seed},
                headers={"User-Agent": USER_AGENT},
                timeout=HTTP_TIMEOUT,
            )
            if r.status_code != 200:
                continue
            payload = r.json()
            suggestions = payload[1] if isinstance(payload, list) and len(payload) > 1 else []
            for rank, raw in enumerate(suggestions[:4], start=1):
                q = str(raw).strip()
                if len(q.split()) < 4 or not is_origin_loop_fit(q):
                    continue
                titled = q[0].upper() + q[1:]
                if titled.lower().startswith(("why ", "how ", "what ")) and not titled.endswith("?"):
                    titled += "?"
                pillar = classify_pillar(titled, fallback=default_pillar)
                # Search demand scores moderately (52..68) so real multi-million view outliers rank higher
                score = min(72.0, 48.0 + (5 - rank) * 3.0 + _hookability_bonus(titled) * 0.6)
                ideas.append({
                    "title": titled,
                    "pillar": pillar,
                    "source": "yt_suggest",
                    "source_channel": "YouTube US Search",
                    "source_url": f"https://www.youtube.com/results?search_query={requests.utils.quote(q)}",
                    "proof_metric": f"US YT Search #{rank}",
                    "demand_score": round(score, 1),
                    "outlier_ratio": None,
                    "views": None,
                    "hook_seed": build_hook_seed(titled, pillar),
                })
        except Exception:
            continue
    return ideas


# ---------------------------------------------------------------------------
# Source 4: Hacker News English Engineering & Invention Stories ($0, zero key)
# ---------------------------------------------------------------------------

def fetch_hn_engineering() -> list[dict[str, Any]]:
    ideas: list[dict[str, Any]] = []
    for query, default_pillar in HN_QUERIES:
        try:
            r = requests.get(
                "https://hn.algolia.com/api/v1/search",
                params={
                    "query": query,
                    "tags": "story",
                    "numericFilters": "points>=180",
                    "hitsPerPage": 10,
                },
                headers={"User-Agent": USER_AGENT},
                timeout=HTTP_TIMEOUT,
            )
            if r.status_code != 200:
                continue
            for hit in r.json().get("hits", []):
                title = (hit.get("title") or "").strip()
                pts = int(hit.get("points") or 0)
                if not is_origin_loop_fit(title):
                    continue
                pillar = classify_pillar(title, fallback=default_pillar)
                score = min(84.0, 38.0 + min(26.0, math.log2(max(1, pts)) * 3.0) + _hookability_bonus(title) * 0.7)
                ideas.append({
                    "title": title,
                    "pillar": pillar,
                    "source": "hn_tech",
                    "source_channel": "Hacker News",
                    "source_url": hit.get("url") or f"https://news.ycombinator.com/item?id={hit.get('objectID')}",
                    "proof_metric": f"{pts} HN pts",
                    "demand_score": round(score, 1),
                    "outlier_ratio": None,
                    "views": pts,
                    "hook_seed": build_hook_seed(title, pillar),
                })
        except Exception:
            continue
    return ideas


# ---------------------------------------------------------------------------
# Master Scout Orchestrator (Stores in studio.db, Auto-Prunes, Bounded Return)
# ---------------------------------------------------------------------------

def run_topic_scout(
    *,
    pillar: str | None = None,
    top: int = 5,
    include_suggest: bool = True,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Run all free live English sources in parallel, dedup, persist to studio.db, and prune."""
    covered = studio_db.get_covered_topic_corpus(db_path=db_path)

    raw: list[dict[str, Any]] = []
    source_stats: dict[str, int] = {}

    tasks = {
        "yt_outlier": fetch_youtube_rss_outliers,
        "yt_api": fetch_youtube_api_shorts,
        "hn_tech": fetch_hn_engineering,
    }
    if include_suggest:
        tasks["yt_suggest"] = fetch_youtube_us_suggest

    with ThreadPoolExecutor(max_workers=len(tasks)) as ex:
        fut_map = {ex.submit(fn): name for name, fn in tasks.items()}
        for fut in as_completed(fut_map):
            name = fut_map[fut]
            try:
                batch = fut.result()
                source_stats[name] = len(batch)
                raw.extend(batch)
            except Exception:
                source_stats[name] = 0

    # Filter out topics already covered by existing Origin Loop episodes
    filtered = [item for item in raw if not _is_duplicate_of_episodes(item["title"], covered)]

    # Keep highest-scoring entry per fingerprint before DB write
    best_by_fp: dict[str, dict[str, Any]] = {}
    for item in filtered:
        fp = studio_db.topic_fingerprint(item["title"])
        item["fingerprint"] = fp
        prev = best_by_fp.get(fp)
        if prev is None or item["demand_score"] > prev["demand_score"]:
            best_by_fp[fp] = item

    upsert_res = studio_db.upsert_topic_ideas(list(best_by_fp.values()), db_path=db_path)
    pruned = studio_db.prune_topic_ideas(max_new=120, max_age_days=45, db_path=db_path)
    winners = studio_db.list_topic_ideas(status="new", pillar=pillar, limit=top, db_path=db_path)
    counts = studio_db.count_topic_ideas(db_path=db_path)

    return {
        "source_stats": source_stats,
        "upsert": upsert_res,
        "pruned": pruned,
        "counts": counts,
        "top": winners,
    }


# ---------------------------------------------------------------------------
# Strict 7-Day Locked Weekly Planner (Zero Backlog Bloat, Zero Repeats)
# ---------------------------------------------------------------------------

WEEKLY_PILLAR_BLUEPRINT = [
    "everyday_design",   # Day 1
    "mega_machines",     # Day 2
    "hidden_origins",    # Day 3
    "engineering_fails", # Day 4
    "everyday_design",   # Day 5
    "mega_machines",     # Day 6
    "hidden_origins",    # Day 7
]


def _fetch_all_live_candidates(*, include_suggest: bool = True) -> tuple[list[dict[str, Any]], dict[str, int]]:
    raw: list[dict[str, Any]] = []
    source_stats: dict[str, int] = {}
    tasks = {
        "yt_outlier": fetch_youtube_rss_outliers,
        "yt_api": fetch_youtube_api_shorts,
        "hn_tech": fetch_hn_engineering,
    }
    if include_suggest:
        tasks["yt_suggest"] = fetch_youtube_us_suggest

    with ThreadPoolExecutor(max_workers=len(tasks)) as ex:
        fut_map = {ex.submit(fn): name for name, fn in tasks.items()}
        for fut in as_completed(fut_map):
            name = fut_map[fut]
            try:
                batch = fut.result()
                source_stats[name] = len(batch)
                raw.extend(batch)
            except Exception:
                source_stats[name] = 0

    best_by_fp: dict[str, dict[str, Any]] = {}
    for item in raw:
        fp = studio_db.topic_fingerprint(item["title"])
        item["fingerprint"] = fp
        prev = best_by_fp.get(fp)
        if prev is None or item["demand_score"] > prev["demand_score"]:
            best_by_fp[fp] = item

    ranked = sorted(best_by_fp.values(), key=lambda x: x["demand_score"], reverse=True)
    return ranked, source_stats


def _tokens_overlap_strongly(a: str, b: str) -> bool:
    ta = _normalize_tokens(a)
    tb = _normalize_tokens(b)
    if not ta or not tb:
        return False
    ov = len(ta & tb)
    ratio = ov / max(1, min(len(ta), len(tb)))
    return (ov >= 2 and ratio >= 0.45) or (ov >= 3)


def _pick_balanced_seven(candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    chosen: list[dict[str, Any]] = []
    used_fps: set[str] = set()
    channel_counts: dict[str, int] = {}

    def _can_pick(cand: dict[str, Any], enforce_channel_cap: bool) -> bool:
        if cand["fingerprint"] in used_fps:
            return False
        if any(_tokens_overlap_strongly(cand["title"], c["title"]) for c in chosen):
            return False
        ch = (cand.get("source_channel") or "").strip()
        if enforce_channel_cap and ch and channel_counts.get(ch, 0) >= 2:
            return False
        return True

    for target_pillar in WEEKLY_PILLAR_BLUEPRINT:
        pick = next(
            (c for c in candidates if c["pillar"] == target_pillar and _can_pick(c, True)),
            None,
        )
        if pick is None:
            pick = next(
                (c for c in candidates if c["pillar"] == target_pillar and _can_pick(c, False)),
                None,
            )
        if pick is None:
            pick = next((c for c in candidates if _can_pick(c, True)), None)
        if pick is None:
            pick = next((c for c in candidates if _can_pick(c, False)), None)
        if pick is None:
            break
        chosen.append(pick)
        used_fps.add(pick["fingerprint"])
        ch = (pick.get("source_channel") or "").strip()
        if ch:
            channel_counts[ch] = channel_counts.get(ch, 0) + 1

    return chosen


def generate_locked_week(*, db_path: Path | None = None) -> dict[str, Any]:
    """Generate & LOCK a fresh balanced 7-day slate ONLY when 0 pending slots remain."""
    state = studio_db.get_weekly_state(db_path=db_path)
    if not state["can_generate_next"]:
        raise PermissionError(
            f"Week #{state['batch_num']} is locked ({state['done_count']}/7 Done). "
            f"Finish all 7 topics before generating the next 7."
        )

    ranked, source_stats = _fetch_all_live_candidates(include_suggest=True)
    fresh: list[dict[str, Any]] = []
    for cand in ranked:
        if studio_db.check_topic_duplicate(cand["title"], db_path=db_path) is None:
            fresh.append(cand)

    chosen = _pick_balanced_seven(fresh)
    if len(chosen) < 7:
        raise RuntimeError(
            f"Only found {len(chosen)} fresh non-duplicate English topics (need 7). "
            f"Check internet connectivity or add YOUTUBE_API_KEY in .env."
        )

    new_state = studio_db.save_new_weekly_batch(chosen, db_path=db_path)
    return {"state": new_state, "source_stats": source_stats}


def swap_weekly_slot(slot_id: int, *, db_path: Path | None = None) -> dict[str, Any]:
    """Swap ONE pending slot for a fresh non-duplicate English topic; permanently rejects old one."""
    state = studio_db.get_weekly_state(db_path=db_path)
    target = next((s for s in state["slots"] if s["id"] == int(slot_id)), None)
    if not target:
        raise KeyError(f"Slot #{slot_id} not found in active week.")
    if target["status"] == "done":
        raise PermissionError("Done topics are permanently locked and cannot be swapped.")

    ranked, _ = _fetch_all_live_candidates(include_suggest=True)
    replacement = None
    # Prefer matching pillar first
    for cand in ranked:
        if cand["pillar"] != target["pillar"]:
            continue
        if studio_db.check_topic_duplicate(cand["title"], db_path=db_path) is None:
            replacement = cand
            break
    if replacement is None:
        for cand in ranked:
            if studio_db.check_topic_duplicate(cand["title"], db_path=db_path) is None:
                replacement = cand
                break
    if replacement is None:
        raise RuntimeError("No fresh non-duplicate replacement topic found right now.")

    new_state = studio_db.replace_pending_slot(
        int(slot_id), replacement, record_old_rejected=True, db_path=db_path
    )
    return {"state": new_state, "replaced_with": replacement}


def set_custom_weekly_slot(
    slot_id: int,
    title: str,
    *,
    pillar: str | None = None,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Set a user-provided custom topic into a PENDING slot, with strict duplicate blocking."""
    clean_title = re.sub(r"\s+", " ", (title or "").strip())
    if len(clean_title) < 8:
        raise ValueError("Please enter a clearer topic title (at least 8 characters).")

    dup = studio_db.check_topic_duplicate(clean_title, exclude_slot_id=int(slot_id), db_path=db_path)
    if dup is not None:
        raise ValueError(
            f"DUPLICATE BLOCKED — Already used ({dup['reason']} on {dup['date']}): \"{dup['title']}\""
        )

    chosen_pillar = pillar if pillar in studio_db.VALID_TOPIC_PILLARS else classify_pillar(clean_title)
    custom_item = {
        "title": clean_title,
        "fingerprint": studio_db.topic_fingerprint(clean_title),
        "pillar": chosen_pillar,
        "source": "custom",
        "source_channel": "Manual Idea",
        "source_url": None,
        "proof_metric": "Custom Idea",
        "demand_score": 85.0,
        "hook_seed": build_hook_seed(clean_title, chosen_pillar),
    }
    new_state = studio_db.replace_pending_slot(
        int(slot_id), custom_item, record_old_rejected=False, db_path=db_path
    )
    return {"state": new_state, "custom": custom_item}
