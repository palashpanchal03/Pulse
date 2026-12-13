"""RSS / Atom feeds: news sites, blogs, arXiv, YouTube channels (no keys needed)."""
import xml.etree.ElementTree as ET

from .common import http_get, clean_text, find_videos, iso

NS = {
    "atom": "http://www.w3.org/2005/Atom",
    "media": "http://search.yahoo.com/mrss/",
    "yt": "http://www.youtube.com/xml/schemas/2015",
    "content": "http://purl.org/rss/1.0/modules/content/",
    "dc": "http://purl.org/dc/elements/1.1/",
}


def _t(el, path):
    x = el.find(path, NS)
    return (x.text or "").strip() if x is not None and x.text else ""


def _first(el, *paths):
    # Element truthiness depends on children, so compare with None explicitly.
    for p in paths:
        x = el.find(p, NS)
        if x is not None:
            return x
    return None


def parse_feed(xml_text, feed, limit=15):
    root = ET.fromstring(xml_text.encode("utf-8"))
    out = []
    name = feed.get("name", "")
    category = feed.get("category", "ai_news")
    # RSS 2.0
    for it in root.iter("item"):
        title = clean_text(_t(it, "title"), 300)
        link = _t(it, "link") or _t(it, "guid")
        desc = _t(it, "description")
        body = _t(it, "content:encoded")
        img = ""
        m = _first(it, "media:content", "media:thumbnail", "enclosure")
        if m is not None and (m.get("type", "image").startswith("image") or m.tag.endswith("thumbnail")):
            img = m.get("url", "")
        out.append(dict(title=title, url=link, summary=clean_text(desc or body), image=img,
                        author=_t(it, "dc:creator") or _t(it, "author"),
                        published_at=iso(_t(it, "pubDate") or _t(it, "dc:date")),
                        videos=find_videos(link, desc, body)))
        if len(out) >= limit:
            break
    # Atom (also YouTube channel feeds)
    if not out:
        for e in root.findall("atom:entry", NS):
            title = clean_text(_t(e, "atom:title"), 300)
            link_el = _first(e, "atom:link[@rel='alternate']", "atom:link")
            link = link_el.get("href", "") if link_el is not None else ""
            summary = _t(e, "atom:summary") or _t(e, "atom:content") or _t(e, "media:group/media:description")
            thumb = e.find("media:group/media:thumbnail", NS)
            stats = e.find("media:group/media:community/media:statistics", NS)
            score = float(stats.get("views", 0)) / 1000 if stats is not None else 0
            vid = _t(e, "yt:videoId")
            videos = [f"https://www.youtube.com/watch?v={vid}"] if vid else find_videos(link, summary)
            out.append(dict(title=title, url=link, summary=clean_text(summary), score=score,
                            image=thumb.get("url", "") if thumb is not None else "",
                            author=_t(e, "atom:author/atom:name"),
                            published_at=iso(_t(e, "atom:published") or _t(e, "atom:updated")),
                            videos=videos))
            if len(out) >= limit:
                break
    for o in out:
        o.update(category=category, source_type=feed.get("source_type", "web"), source_name=name,
                 sources=[{"label": name or "Source", "url": o["url"]}])
    return out


def fetch_feed(feed, limit=15):
    return parse_feed(http_get(feed["url"]), feed, limit)


def youtube_feed(channel):
    feed = {"name": channel["name"], "category": "videos", "source_type": "youtube",
            "url": f"https://www.youtube.com/feeds/videos.xml?channel_id={channel['channel_id']}"}
    return fetch_feed(feed, limit=channel.get("limit", 5))
