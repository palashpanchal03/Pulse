"""GitHub: trending page (best effort) + Search API queries for new and famous AI repos.
Works without a key (60 requests/hour). Add GITHUB_TOKEN to .env for 5,000/hour."""
import re
import html
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from .common import http_get, clean_text, env


def _headers():
    h = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    tok = env("GITHUB_TOKEN")
    if tok:
        h["Authorization"] = f"Bearer {tok}"
    return h


def _repo_item(r, why):
    sources = [{"label": "GitHub", "url": r["html_url"]}]
    if r.get("homepage"):
        sources.append({"label": "Homepage", "url": r["homepage"]})
    return dict(
        title=r["full_name"], url=r["html_url"], category="repos", source_type="github", source_name="GitHub",
        summary=clean_text(r.get("description") or ""), author=r.get("owner", {}).get("login", ""),
        image=r.get("owner", {}).get("avatar_url", ""), score=r.get("stargazers_count", 0),
        published_at=r.get("created_at", ""), sources=sources,
        extra={"stars": r.get("stargazers_count", 0), "forks": r.get("forks_count", 0),
               "language": r.get("language") or "", "topics": (r.get("topics") or [])[:6], "why": why},
    )


def search(queries, per_query=10):
    today = datetime.now(timezone.utc).date()
    subs = {"{d1}": (today - timedelta(days=1)).isoformat(), "{d7}": (today - timedelta(days=7)).isoformat(),
            "{d30}": (today - timedelta(days=30)).isoformat()}
    out, errors = [], []
    for q in queries:
        label = q.get("label", q["q"])
        qq = q["q"]
        for k, v in subs.items():
            qq = qq.replace(k, v)
        url = f"https://api.github.com/search/repositories?q={quote(qq)}&sort={q.get('sort', 'stars')}&order=desc&per_page={per_query}"
        try:
            data = http_get(url, headers=_headers(), as_json=True)
            out += [_repo_item(r, label) for r in data.get("items", [])]
        except Exception as e:  # keep going with the other queries
            errors.append(f"{label}: {e}")
    return out, errors


ARTICLE_RE = re.compile(r'<article class="Box-row">(.*?)</article>', re.S)
NAME_RE = re.compile(r'<h2[^>]*>\s*<a[^>]*href="/([^"]+)"', re.S)
DESC_RE = re.compile(r'<p class="col-9[^"]*">(.*?)</p>', re.S)
TODAY_RE = re.compile(r'([\d,]+)\s+stars (?:today|this week)')
STARS_RE = re.compile(r'href="/[^"]+/stargazers"[^>]*>.*?([\d,]+)\s*</a>', re.S)
LANG_RE = re.compile(r'itemprop="programmingLanguage">([^<]+)<')


def trending(since="daily", limit=25):
    """Scrapes github.com/trending. GitHub has no official trending API, so this may break if the page changes."""
    page = http_get(f"https://github.com/trending?since={since}")
    out = []
    for block in ARTICLE_RE.findall(page)[:limit]:
        m = NAME_RE.search(block)
        if not m:
            continue
        full = m.group(1).strip()
        desc = DESC_RE.search(block)
        today = TODAY_RE.search(block)
        stars = STARS_RE.search(block)
        lang = LANG_RE.search(block)
        gained = int(today.group(1).replace(",", "")) if today else 0
        total = int(stars.group(1).replace(",", "")) if stars else 0
        out.append(dict(
            title=full, url=f"https://github.com/{full}", category="repos", source_type="github",
            source_name="GitHub Trending", summary=clean_text(html.unescape(desc.group(1)) if desc else ""),
            author=full.split("/")[0], image=f"https://github.com/{full.split('/')[0]}.png?size=80",
            score=gained * 10 + total / 1000,  # trending repos rank above search results
            sources=[{"label": "GitHub", "url": f"https://github.com/{full}"}],
            extra={"stars": total, "stars_today": gained, "language": lang.group(1).strip() if lang else "",
                   "why": f"Trending {since}"}))
    return out
