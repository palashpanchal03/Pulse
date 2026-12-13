# AI Pulse

**Your morning AI briefing, ready by 10 AM IST.** AI Pulse collects AI news, new and trending models, famous and
trending GitHub repos, research papers, tech news, videos, and posts from X and Instagram into one app that
looks like an old UK jukebox: black, red, yellow and white, with flame print. Every story is a CD. It reads the briefing aloud, keeps the source and video links for every item, and saves your
bookmarks in a small SQLite file so nothing disappears when you close and reopen it.

- **Plain Python 3.10+.** No `pip install`, no Node, no build step.
- **One small database:** `data/pulse.db` (SQLite) holds every item, its links and videos, your bookmarks and the fetch history.
- **Voice:** your browser's own voices (Web Speech API), in Chrome, Edge and Safari, iPhone included.
- **Two ways to run it:** on your computer (`python server.py`), or free on GitHub, which fetches every morning and
  publishes it as a web page you can add to your iPhone Home Screen.

## Contents

- [Quick start](#run-it)
- [What's in the app](#whats-in-the-app)
- [Sources](#sources) and [Instagram setup](#instagram-setup)
- [Getting it ready by 10 AM every day](#getting-it-ready-by-10-am-every-day)
- [Read it on your iPhone](#read-it-on-your-iphone)
- [How it works](#how-it-works)
- [Files](#files) and [Tests](#tests)
- [UI design notes](#ui-design-notes)

## Run it

```bash
cd ai-pulse
python server.py          # Windows: double-click start.bat · macOS/Linux: ./start.sh
```

Open <http://localhost:8787>. On the first start it builds today's briefing straight away if 9:30 has already
passed (this takes about a minute), then again every day at 9:30.

Optional: copy `.env.example` to `.env` and add keys (see "Sources" below). Restart the server after editing it.

## What's in the app

The app opens on the **jukebox**. The old card layout is still there as **Classic view** (link under the jukebox).

| Jukebox part | What it does |
|---|---|
| **Jukebox front** | The day's date on the LED (◀ ▶ for earlier days), a scrolling marquee with the last and next fetch, and **Play all**, which plays the whole day from track 1. |
| **CD window** | The fan of covers in the middle. Tap it to open the library. |
| **Library** | Every story of the day as a square CD cover, standing in a crate in **racks of 3 rows**. Swipe, use ◀ ▶ or the arrow keys to move to the next rack. Chips filter by section, plus **Saved**. The number of covers per row fits your screen, phone or desktop. |
| **CD case** | Tap a cover to see its case. Tap the case: the disc slides half out and spins, the story is read aloud, and the words run on the square cover with the current line in yellow. |
| **Controls** | Play/pause, previous, next (it plays on to the next disc by itself), ☆ to save, ↗ to open the original. |
| **Transcript** | Opens a paper page with the full story: source, author, time, score, summary, every source link and every video link. |
| **Now playing bar** | Keeps playing while you browse the library, with play/pause and next. |

| Classic view part | What it does |
|---|---|
| **Briefing** | Today's top items per section. **Read it to me** reads a spoken briefing: a greeting, then the top 3 items of each section (title, short summary, source). |
| **Sections** | AI News · Models · GitHub Repos · Research · Tech · Videos · X & Instagram, each with every item for the chosen day. |
| **Cards** | Title linking to the original, summary, source links (article, HN discussion, homepage…), **Video** buttons that play YouTube/MP4 inside the app, stars/likes/points, a read-aloud button and a bookmark button. |
| **Bookmarks** | Saved for good. Old news is cleared after 120 days (`retention_days` in `config.json`), but bookmarked items are never removed. |
| **Digest day** | Go back to any earlier day's briefing, or "All days". |
| **Search** | Press `/` and type. Searches titles, summaries, sources and authors across all days. |
| **Voice** | Pick a voice (Indian English is chosen first if your system has one), speed, how many items per section, and whether summaries are read. Controls appear in the island at the top: previous, pause, next, stop. `Esc` stops. |
| **Source health** | Shows every source from the last fetch: how many items it brought, or why it failed or was skipped. |
| **Refresh** | Fetches everything now. New items are added to today; nothing is duplicated. |

## Sources

| Source | Section | Needs |
|---|---|---|
| TechCrunch AI, The Verge AI, VentureBeat AI, MIT Technology Review, Google News "AI" | AI News | nothing |
| OpenAI, Google AI, Google DeepMind, Hugging Face blog, NVIDIA blog | Models | nothing |
| Hugging Face trending models and Spaces | Models | nothing (`HF_TOKEN` optional) |
| GitHub Trending (daily) + Search: new AI/agent repos this week, famous AI/LLM repos active today | GitHub Repos | nothing (`GITHUB_TOKEN` raises the limit to 5,000 calls/hour) |
| arXiv cs.AI and cs.CL | Research | nothing |
| Hacker News (front page + AI searches), Reddit r/LocalLLaMA, r/MachineLearning, r/artificial | sorted by topic | nothing |
| The Verge Tech, Ars Technica, Wired, GitHub Blog | Tech | nothing |
| YouTube: Two Minute Papers, Yannic Kilcher, AI Explained, Matthew Berman, Fireship, Andrej Karpathy | Videos | nothing |
| **X (Twitter)**: posts from OpenAI, Anthropic, DeepMind, Meta AI, Hugging Face, Mistral, xAI, Karpathy, plus a search for new-model posts with links | X & Instagram | `X_BEARER_TOKEN`, on a **paid X API plan** (Basic or higher). The free plan can't search posts. |
| **Instagram**: recent posts from business/creator accounts you list (`openai`, `nvidia`, `meta`, `googledeepmind`) and top posts for hashtags | X & Instagram | `IG_ACCESS_TOKEN` and `IG_USER_ID` (see below) |

Videos are also picked up from any article, post or Reddit thread that links to YouTube, Vimeo, X video or an Instagram reel.

Everything is editable in `config.json`: add or remove feeds, YouTube channels (use the channel id that starts
with `UC`), GitHub search queries (`{d1}`, `{d7}`, `{d30}` become dates 1, 7 or 30 days ago), X queries,
Instagram accounts and hashtags.

### Instagram setup

Meta only allows this through the Instagram Graph API:

1. Switch your Instagram account to a **Professional** (Business or Creator) account and link it to a Facebook Page.
2. Create an app at developers.facebook.com, add the **Instagram** product, and generate a long-lived user token with
   `instagram_basic` and `pages_show_list` (and `pages_read_engagement`).
3. Find your Instagram user id: `GET https://graph.facebook.com/v21.0/me/accounts?fields=instagram_business_account&access_token=...`
4. Put both in `.env` as `IG_ACCESS_TOKEN` and `IG_USER_ID`.

Accounts in `instagram.accounts` work with that. **Hashtags** also need Meta to approve the "Instagram Public Content
Access" feature for your app; until then they show an error in Source health and the accounts still work.

## Getting it ready by 10 AM every day

The server checks the clock every minute. At 9:30 IST it fetches; if it wasn't running at 9:30, it fetches as soon
as it starts. So it only needs to be running, or started, each morning. Pick one:

**Windows (simplest): start the server when you log in**
1. Press `Win + R`, type `shell:startup`, press Enter.
2. Right-click > New > Shortcut. Target: `pythonw.exe "C:\path\to\ai-pulse\server.py"` (pythonw runs it without a
   window). Start in: `C:\path\to\ai-pulse`.

**Windows: fetch at 9:30 even if you never open the app** (PowerShell, change the paths):
```powershell
schtasks /Create /SC DAILY /ST 09:30 /TN "AI Pulse fetch" /TR "\"C:\Python312\python.exe\" \"C:\path\to\ai-pulse\collector.py\" --if-due"
```
In Task Scheduler you can tick "Run task as soon as possible after a scheduled start is missed" so a sleeping PC
catches up when it wakes.

**macOS / Linux** (`crontab -e`, assumes your computer's clock is on IST):
```cron
30 9 * * * cd /path/to/ai-pulse && /usr/bin/python3 collector.py --if-due >> data/fetch.log 2>&1
@reboot     cd /path/to/ai-pulse && /usr/bin/python3 server.py >> data/server.log 2>&1
```

`collector.py --if-due` does nothing if today's briefing is already built, so it's safe to run it from both a
schedule and at login. Change the time in `config.json` > `schedule.fetch_time`.

**Windows time zone note:** Python on Windows may not ship time zone data. The app then uses the fixed
`+05:30` offset from `config.json`, which is right for IST.

## Read it on your iPhone

An iPhone can't keep a Python server running, so there are two ways to read AI Pulse on your phone.

### Option 1 (recommended): free online copy on GitHub

GitHub runs the fetch for you every morning and publishes the app as a web page you open in Safari. Your laptop can
stay off. Cost: free. What you need: a free GitHub account.

How it works: `.github/workflows/daily.yml` runs at **8:47 AM IST** (with a backup try at 9:37 that does nothing if
the first worked), fetches everything, saves the database back to the repo, and publishes the page with
`export_static.py`. GitHub can start scheduled runs late when it's busy, which is why it starts well before 10.

1. On github.com, create a new **public** repository named `pulse`. (Free GitHub Pages needs a public repo. The news
   in it is public anyway, and your keys stay hidden in Secrets. If the repo is private, the daily fetch still runs
   and saves the database, but the web page step is skipped until you make it public.)
2. Upload everything in this folder to it, including the `.github` folder. (Or from a computer:
   `git init && git add . && git commit -m "AI Pulse" && git branch -M main && git remote add origin https://github.com/<you>/pulse.git && git push -u origin main`)
3. In the repo: **Settings > Pages > Build and deployment > Source: GitHub Actions**.
4. Optional, for X and Instagram: **Settings > Secrets and variables > Actions > New repository secret**, and add
   `X_BEARER_TOKEN`, `IG_ACCESS_TOKEN`, `IG_USER_ID` (same meaning as in `.env.example`). GitHub search uses the
   workflow's own token, so it needs nothing.
5. **Actions > Daily AI Pulse > Run workflow** to build it the first time (about 2 minutes).
6. Open `https://<you>.github.io/pulse/` in Safari, tap **Share > Add to Home Screen**. It opens like an app.

Good to know:
- Bookmarks are saved on the phone itself. Keep it on your Home Screen: Safari can clear data of websites you
  haven't opened for 7 days, but not of Home Screen apps.
- Read-aloud uses the iPhone's own voices. Tap **Read it to me**; iOS only lets a page speak after a tap.
- Refresh in the online copy just reloads the newest build. For a fetch on demand, use **Run workflow** (step 5).
- The daily commit keeps the repo active, so GitHub doesn't pause the schedule (it pauses schedules in public
  repos after 60 days without activity).

### Option 2: run it on your laptop and open it on the phone

Works on your home Wi-Fi while the laptop is on and awake.

1. On the laptop, run `python server.py --lan`. It prints an address like `http://192.168.1.20:8787`.
2. On the iPhone (same Wi-Fi), open that address in Safari and **Add to Home Screen**.
3. If it doesn't load, allow Python through the laptop's firewall when it asks (Windows: "Private networks").

The 10 AM briefing then depends on the laptop being on at 9:30, as in "Getting it ready by 10 AM" above.

## How it works

```
 9:30 IST (or the GitHub job at 8:47)
   collector.py ──► fetchers/*  (RSS, YouTube, GitHub, Hugging Face, HN, Reddit, X, Instagram; in parallel)
        │             each source reports ok / skipped / error, so one broken feed never stops the rest
        ▼
   db.py ──► data/pulse.db   (deduplicated by link, grouped into a "digest day", bookmarks kept forever)
        │
        ├──► server.py ──► http://localhost:8787   (JSON API + the app, with a scheduler inside)
        └──► export_static.py ──► site/            (HTML + JSON for GitHub Pages; bookmarks live on the phone)
```

Each item is stored once, keyed by its cleaned-up link (tracking parameters removed, `twitter.com` and `x.com` treated
as the same), so the same story from two sources becomes one card with both source links.

## Files

```
server.py          web server + JSON API + daily scheduler (--lan to open it from your phone)
collector.py       runs every fetcher, stores results (python collector.py = fetch now, --if-due = only if not done today)
db.py              SQLite schema and queries
fetchers/          rss.py (news, blogs, arXiv, YouTube) · github.py · huggingface.py · community.py (HN, Reddit) · social.py (X, Instagram)
static/            index.html · jukebox.css · jukebox.js (the jukebox, no build) · classic.html · app.css · app.js (Classic view) · static-api.js (online copy)
export_static.py   builds the online copy (HTML + JSON) for GitHub Pages
.github/workflows/daily.yml   the daily GitHub job for the online copy
config.json        sources, schedule, retention
.env.example       the keys you can add (copy it to .env; .env is never committed)
data/pulse.db      the database (back this file up to keep your bookmarks)
start.bat, start.sh   one-click start on Windows / macOS / Linux
tests/             offline tests
```

API, if you want to build on it: `GET /api/digest?date=YYYY-MM-DD`, `GET /api/items?category=&date=&q=&bookmarked=1`,
`GET /api/dates`, `GET /api/status`, `POST /api/refresh`, `POST /api/bookmarks/<id>` with `{"on": true|false}`.
The server listens on `127.0.0.1` only, so other devices can't reach it, unless you start it with `--lan`.

## Tests

```bash
python -m unittest discover tests -v
```

Ten offline tests with saved sample responses: every parser (RSS, YouTube, Hacker News, Hugging Face, GitHub search
and Trending, X, Instagram), deduplication, merging the links of a story found twice, bookmarks surviving a restart, old items being cleared while bookmarks
stay, and the briefing grouping. They need no network and no keys.

## Keys and privacy

- Your keys go in `.env` on your computer, or in **GitHub Secrets** for the online copy. Neither is ever committed.
- Nothing is sent anywhere except the requests to the sources themselves.
- Everything works without keys except X and Instagram, which show as "skipped" in Source health.

## UI design notes

**Jukebox (home).** An original jukebox drawn in CSS and SVG, inspired by classic arched and flame-print jukeboxes, with no
brand logos. Black, red, yellow and white; flames are generated from each story's id, so every cover is different but
stays the same each day. Fonts: Anton (headlines), Yellowtail (script), Courier Prime (transcript paper), Inter (text).
Sizes are tied to the jukebox's own width (container query units), so it scales from a phone to a desktop screen;
the library works out how many covers fit per row. Reduced-motion settings stop the spinning disc, the neon and the marquee.

**Classic view.** The look follows your JARVIS UI notes. Each idea is rebuilt in plain CSS/JS, so no third-party code or licence comes with it:

- **Liquid glass panels**: blur, saturation and inner highlights, after the kube.io and LogRocket liquid glass articles (the simple, cross-browser version, not the Chromium-only SVG displacement).
- **Dynamic island** at the top (Cult UI / Skiper UI idea): shows fetch status, and grows into the now-reading player with a live sound wave.
- **Voice orb** in the briefing card (ASCII Voice Orb / Voice Aurora Wave idea): rings that move faster while it speaks.
- **Border beam** around the briefing card and **number tickers** on the stats (Magic UI ideas).
- **Spotlight cards** that glow where the cursor is (21st.dev Spotlight Card idea).
- **Floating dock** for sections on phones (Aceternity floating dock idea).
- **Halftone dots and a slow aurora** in the background (master.dev halftone, Shader Gradient / Vanta feel without WebGL).
- **Sonner-style toasts**.
- **Motion rules from Emil Kowalski's "Great animations"**: short ease-out transitions (150–350 ms), small scale-on-press, nothing animated on frequent actions, and everything switched off when your system asks for reduced motion.
