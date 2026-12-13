"""Offline tests: every parser runs on sample data, and storage/bookmarks survive a reopen.
Run from the project folder:  python -m unittest discover tests -v
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import db  # noqa: E402
from fetchers import rss, github, huggingface, community, social  # noqa: E402
from fetchers.common import SkipFetcher  # noqa: E402

RSS = """<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
<channel><title>Example AI</title>
<item><title>Lab releases &amp;quot;Nova-2&amp;quot; open model</title><link>https://example.com/nova-2?utm_source=rss</link>
<description><![CDATA[<p>The model beats rivals. Demo: https://www.youtube.com/watch?v=abcdEFG1234</p>]]></description>
<pubDate>Sat, 12 Dec 2026 03:10:00 GMT</pubDate><dc:creator>Jane Doe</dc:creator>
<media:content url="https://example.com/img.jpg" type="image/jpeg"/></item>
<item><title>Second story</title><link>https://example.com/two</link><description>Plain text</description></item>
</channel></rss>"""

ATOM_YT = """<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
<entry><yt:videoId>XyZ123abcDE</yt:videoId><title>Paper explained</title>
<link rel="alternate" href="https://www.youtube.com/watch?v=XyZ123abcDE"/><author><name>Two Minute Papers</name></author>
<published>2026-12-11T15:00:00+00:00</published>
<media:group><media:thumbnail url="https://i.ytimg.com/vi/XyZ123abcDE/hq.jpg"/><media:description>New method.</media:description>
<media:community><media:statistics views="120000"/></media:community></media:group></entry></feed>"""

HN = {"hits": [{"objectID": "1", "title": "Show HN: Open-source LLM router", "url": "https://github.com/a/b", "points": 210,
                "num_comments": 80, "author": "pg", "created_at": "2026-12-12T01:00:00Z"},
               {"objectID": "2", "title": "A new database engine", "url": "https://db.example", "points": 150,
                "num_comments": 20, "author": "x", "created_at": "2026-12-12T01:00:00Z"}]}

HF = [{"id": "acme/Nova-2-7B", "likes": 1200, "downloads": 50000, "trendingScore": 340, "pipeline_tag": "text-generation",
       "createdAt": "2026-12-10T00:00:00Z", "tags": ["transformers", "license:mit"]}]

X = {"data": [{"id": "99", "text": "We just released Nova-2 https://t.co/x", "author_id": "u1", "created_at": "2026-12-12T02:00:00Z",
               "public_metrics": {"like_count": 500, "retweet_count": 100, "quote_count": 5},
               "entities": {"urls": [{"expanded_url": "https://example.com/nova-2"}]},
               "attachments": {"media_keys": ["m1"]}}],
     "includes": {"users": [{"id": "u1", "username": "acmeai", "name": "Acme AI"}],
                  "media": [{"media_key": "m1", "type": "video", "preview_image_url": "https://pbs.twimg.com/p.jpg",
                             "variants": [{"content_type": "video/mp4", "bit_rate": 256, "url": "https://video.twimg.com/low.mp4"},
                                          {"content_type": "video/mp4", "bit_rate": 2176, "url": "https://video.twimg.com/high.mp4"}]}]}}

IG = {"business_discovery": {"media": {"data": [{"id": "1", "caption": "Meet our new model", "media_type": "VIDEO",
      "media_url": "https://cdn.ig/v.mp4", "thumbnail_url": "https://cdn.ig/t.jpg", "permalink": "https://www.instagram.com/reel/AbC123/",
      "timestamp": "2026-12-11T10:00:00+0000", "like_count": 900, "comments_count": 40}]}}}

TRENDING = """<article class="Box-row"><h2 class="h3 lh-condensed"><a href="/acme/agent-kit" class="Link">acme / agent-kit</a></h2>
<p class="col-9 color-fg-muted my-1 pr-4">Build AI agents fast</p>
<span itemprop="programmingLanguage">Python</span>
<a href="/acme/agent-kit/stargazers" class="Link">  12,345 </a>
<span class="d-inline-block float-sm-right">1,234 stars today</span></article>"""

GH = {"items": [{"full_name": "acme/llm-kit", "html_url": "https://github.com/acme/llm-kit", "description": "Toolkit",
                 "stargazers_count": 25000, "forks_count": 900, "language": "Python", "topics": ["llm"],
                 "owner": {"login": "acme", "avatar_url": "https://avatars/acme"}, "homepage": "https://llmkit.dev",
                 "created_at": "2024-01-01T00:00:00Z"}]}


class Parsers(unittest.TestCase):
    def test_rss(self):
        items = rss.parse_feed(RSS, {"name": "Example AI", "category": "ai_news"})
        self.assertEqual(len(items), 2)
        a = items[0]
        self.assertEqual(a["title"], 'Lab releases "Nova-2" open model')
        self.assertEqual(a["videos"], ["https://www.youtube.com/watch?v=abcdEFG1234"])
        self.assertEqual(a["image"], "https://example.com/img.jpg")
        self.assertEqual(a["author"], "Jane Doe")
        self.assertTrue(a["published_at"].startswith("2026-12-12T03:10"))

    def test_youtube_atom(self):
        it = rss.parse_feed(ATOM_YT, {"name": "Two Minute Papers", "category": "videos", "source_type": "youtube"})[0]
        self.assertEqual(it["videos"], ["https://www.youtube.com/watch?v=XyZ123abcDE"])
        self.assertEqual(it["url"], "https://www.youtube.com/watch?v=XyZ123abcDE")
        self.assertEqual(it["source_type"], "youtube")
        self.assertIn("ytimg", it["image"])

    def test_hackernews(self):
        community.http_get = lambda url, **k: HN
        items, errs = community.hackernews(["AI"], hours=24)
        self.assertEqual(len(items), 2)  # de-duplicated across the two searches
        cats = {i["title"]: i["category"] for i in items}
        self.assertEqual(cats["Show HN: Open-source LLM router"], "ai_news")
        self.assertEqual(cats["A new database engine"], "tech")
        self.assertEqual(items[0]["sources"][1]["label"], "HN discussion")

    def test_huggingface(self):
        huggingface.http_get = lambda url, **k: HF
        m = huggingface.trending_models(5)[0]
        self.assertEqual(m["url"], "https://huggingface.co/acme/Nova-2-7B")
        self.assertEqual(m["category"], "models")

    def test_github(self):
        github.http_get = lambda url, **k: GH if "api.github.com" in url else TRENDING
        items, errs = github.search([{"label": "t", "q": "created:>{d7}"}])
        self.assertEqual(items[0]["extra"]["stars"], 25000)
        self.assertEqual(items[0]["sources"][1]["url"], "https://llmkit.dev")
        tr = github.trending()[0]
        self.assertEqual(tr["title"], "acme/agent-kit")
        self.assertEqual(tr["extra"]["stars_today"], 1234)
        self.assertEqual(tr["extra"]["stars"], 12345)
        self.assertEqual(tr["extra"]["language"], "Python")

    def test_x(self):
        import os
        os.environ.pop("X_BEARER_TOKEN", None)
        with self.assertRaises(SkipFetcher):
            social.x_recent(["AI"])
        os.environ["X_BEARER_TOKEN"] = "test"
        social.http_get = lambda url, **k: X
        items, errs = social.x_recent(["AI"])
        it = items[0]
        self.assertEqual(it["url"], "https://x.com/acmeai/status/99")
        self.assertEqual(it["videos"], ["https://video.twimg.com/high.mp4"])
        self.assertEqual(it["sources"][1]["url"], "https://example.com/nova-2")
        os.environ.pop("X_BEARER_TOKEN")

    def test_instagram(self):
        import os
        with self.assertRaises(SkipFetcher):
            social.instagram(["acme"], [])
        os.environ.update(IG_ACCESS_TOKEN="t", IG_USER_ID="1")
        social.http_get = lambda url, **k: IG
        items, errs = social.instagram(["acme"], [])
        self.assertEqual(items[0]["videos"][0], "https://www.instagram.com/reel/AbC123/")
        self.assertEqual(items[0]["source_name"], "@acme on Instagram")
        os.environ.pop("IG_ACCESS_TOKEN"); os.environ.pop("IG_USER_ID")


class Storage(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        db.DB_PATH = Path(self.tmp.name) / "pulse.db"
        db.init()

    def tearDown(self):
        self.tmp.cleanup()

    def test_dedupe_bookmark_and_reopen(self):
        items = rss.parse_feed(RSS, {"name": "Example AI", "category": "ai_news"})
        self.assertEqual(db.upsert_items(items, "2026-01-01"), (2, 0))
        # the same story with tracking params is recognised as already stored
        dup = dict(items[0], url="https://www.example.com/nova-2/?utm_campaign=x")
        self.assertEqual(db.upsert_items([dup], "2026-01-02"), (0, 1))
        first = db.query_items(category="ai_news")[0]
        self.assertTrue(db.set_bookmark(first["id"], True))
        # "reopen": a fresh connection reads the same file
        db.DB_PATH = Path(self.tmp.name) / "pulse.db"
        saved = db.query_items(bookmarked=True)
        self.assertEqual(len(saved), 1)
        self.assertTrue(saved[0]["bookmarked"])
        self.assertEqual(saved[0]["videos"], ["https://www.youtube.com/watch?v=abcdEFG1234"])
        # pruning never removes bookmarked items
        self.assertEqual(db.prune(1), 1)
        self.assertEqual(len(db.query_items(bookmarked=True)), 1)
        self.assertFalse(db.set_bookmark(first["id"], False))

    def test_same_story_from_two_sources_merges_links(self):
        a = {"title": "Nova 2", "url": "https://example.com/nova-2", "category": "ai_news", "source_type": "rss",
             "source_name": "Example AI", "videos": ["https://www.youtube.com/watch?v=abcdEFG1234"]}
        b = dict(a, url="https://www.example.com/nova-2?utm_source=hn", source_name="Hacker News",
                 sources=[{"label": "Article", "url": "https://example.com/nova-2"},
                          {"label": "HN discussion", "url": "https://news.ycombinator.com/item?id=1"}],
                 videos=["https://www.youtube.com/watch?v=abcdEFG1234", "https://vimeo.com/123"])
        self.assertEqual(db.upsert_items([a], "2026-01-01"), (1, 0))
        self.assertEqual(db.upsert_items([b], "2026-01-01"), (0, 1))
        (item,) = db.query_items()
        self.assertEqual([s["url"] for s in item["sources"]],
                         ["https://example.com/nova-2", "https://news.ycombinator.com/item?id=1"])
        self.assertEqual(item["videos"], ["https://www.youtube.com/watch?v=abcdEFG1234", "https://vimeo.com/123"])

    def test_digest_groups_by_category(self):
        db.upsert_items(rss.parse_feed(RSS, {"name": "A", "category": "ai_news"}), "2026-12-12")
        db.upsert_items(rss.parse_feed(ATOM_YT, {"name": "B", "category": "videos", "source_type": "youtube"}), "2026-12-12")
        d = db.digest("2026-12-12")
        self.assertEqual(set(d), {"ai_news", "videos"})
        self.assertEqual(db.counts("2026-12-12")["total"], 3)


if __name__ == "__main__":
    unittest.main()
