"""Hacker News (via the free Algolia API) and Reddit (public JSON). No keys needed."""
import re
import time
from urllib.parse import quote, urlsplit

from .common import http_get, clean_text, find_videos

AI_WORDS = re.compile(r"\b(ai|a\.i\.|llm|llms|gpt|openai|anthropic|claude|gemini|deepmind|llama|mistral|"
                      r"transformer|neural|machine learning|deep learning|agent|agents|diffusion|chatbot|"
                      r"copilot|model|models|inference|rag|nvidia|hugging ?face|deepseek|qwen)\b", re.I)


def classify(title, default="tech"):
    return "ai_news" if AI_WORDS.search(title or "") else default


def hackernews(queries, min_points=60, hours=30, per_query=20):
    since = int(time.time()) - hours * 3600
    out, seen, errors = [], set(), []
    searches = [("front_page", None)] + [("story", q) for q in queries]
    for tag, q in searches:
        url = (f"https://hn.algolia.com/api/v1/search?tags={tag}&hitsPerPage={per_query}"
               f"&numericFilters=created_at_i>{since},points>{min_points}")
        if q:
            url += f"&query={quote(q)}"
        try:
            data = http_get(url, as_json=True)
        except Exception as e:
            errors.append(f"HN {q or 'front page'}: {e}")
            continue
        for h in data.get("hits", []):
            if h["objectID"] in seen or not h.get("title"):
                continue
            seen.add(h["objectID"])
            disc = f"https://news.ycombinator.com/item?id={h['objectID']}"
            link = h.get("url") or disc
            host = urlsplit(link).netloc.replace("www.", "")
            out.append(dict(
                title=clean_text(h["title"], 300), url=link, category=classify(h["title"]),
                source_type="hackernews", source_name=host or "Hacker News", author=h.get("author", ""),
                summary=f"{h.get('points', 0)} points · {h.get('num_comments', 0)} comments on Hacker News",
                score=h.get("points", 0), published_at=h.get("created_at", ""),
                videos=find_videos(link),
                sources=[{"label": host or "Article", "url": link}, {"label": "HN discussion", "url": disc}],
                extra={"points": h.get("points", 0), "comments": h.get("num_comments", 0)}))
    return out, errors


def reddit(subreddits, per_sub=8):
    out, errors = [], []
    for sub in subreddits:
        name, cat = (sub["name"], sub.get("category", "ai_news")) if isinstance(sub, dict) else (sub, "ai_news")
        try:
            data = http_get(f"https://www.reddit.com/r/{name}/top.json?t=day&limit={per_sub}", as_json=True)
        except Exception as e:
            errors.append(f"r/{name}: {e}")
            continue
        for c in data.get("data", {}).get("children", []):
            p = c.get("data", {})
            if p.get("stickied") or p.get("over_18"):
                continue
            perma = "https://www.reddit.com" + p.get("permalink", "")
            link = p.get("url_overridden_by_dest") or perma
            vids = find_videos(link, p.get("selftext", ""))
            if p.get("is_video") and p.get("media", {}) and p["media"].get("reddit_video", {}).get("fallback_url"):
                vids.append(p["media"]["reddit_video"]["fallback_url"])
            thumb = p.get("thumbnail", "")
            out.append(dict(
                title=clean_text(p.get("title", ""), 300), url=perma, category=cat, source_type="reddit",
                source_name=f"r/{name}", author=p.get("author", ""),
                summary=clean_text(p.get("selftext", "")) or f"{p.get('score', 0)} upvotes · {p.get('num_comments', 0)} comments",
                image=thumb if thumb.startswith("http") else "", score=p.get("score", 0) / 4,
                published_at=time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(p.get("created_utc", 0))),
                videos=vids,
                sources=[{"label": f"r/{name}", "url": perma}] + ([{"label": "Link", "url": link}] if link != perma else []),
                extra={"upvotes": p.get("score", 0), "comments": p.get("num_comments", 0)}))
    return out, errors
