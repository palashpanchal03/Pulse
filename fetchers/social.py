"""X (Twitter) and Instagram. Both need your own API access; without it they are skipped, not failed.

X:         set X_BEARER_TOKEN in .env. Recent search needs a paid X API plan (Basic or above);
           the free plan cannot search.
Instagram: set IG_ACCESS_TOKEN and IG_USER_ID in .env. Needs an Instagram professional
           (Business/Creator) account linked to a Facebook Page and a Meta app.
"""
from urllib.parse import quote

from .common import http_get, clean_text, find_videos, env, SkipFetcher


# ---------------------------------------------------------------- X / Twitter
def x_recent(queries, per_query=20):
    token = env("X_BEARER_TOKEN")
    if not token:
        raise SkipFetcher("X_BEARER_TOKEN not set")
    out, errors = [], []
    for q in queries:
        url = ("https://api.x.com/2/tweets/search/recent?max_results=" + str(max(10, min(per_query, 100)))
               + "&query=" + quote(q)
               + "&sort_order=relevancy"
               + "&tweet.fields=created_at,public_metrics,entities,attachments,author_id"
               + "&expansions=author_id,attachments.media_keys"
               + "&user.fields=username,name,profile_image_url,verified"
               + "&media.fields=type,url,preview_image_url,variants")
        try:
            data = http_get(url, headers={"Authorization": f"Bearer {token}"}, as_json=True)
        except Exception as e:
            errors.append(f"X '{q[:40]}': {e}")
            continue
        users = {u["id"]: u for u in data.get("includes", {}).get("users", [])}
        media = {m["media_key"]: m for m in data.get("includes", {}).get("media", [])}
        for t in data.get("data", []):
            u = users.get(t.get("author_id"), {})
            handle = u.get("username", "i")
            link = f"https://x.com/{handle}/status/{t['id']}"
            pm = t.get("public_metrics", {})
            ext = [x.get("expanded_url") for x in t.get("entities", {}).get("urls", []) if x.get("expanded_url")]
            ext = [e for e in ext if "x.com/" not in e and "twitter.com/" not in e]
            vids, img = find_videos(*ext), ""
            for key in t.get("attachments", {}).get("media_keys", []):
                m = media.get(key, {})
                if m.get("type") in ("video", "animated_gif"):
                    mp4s = [v for v in m.get("variants", []) if v.get("content_type") == "video/mp4"]
                    if mp4s:
                        vids.append(max(mp4s, key=lambda v: v.get("bit_rate", 0))["url"])
                    img = img or m.get("preview_image_url", "")
                elif m.get("type") == "photo":
                    img = img or m.get("url", "")
            text = clean_text(t.get("text", ""), 500)
            out.append(dict(
                title=(text[:140] + "…") if len(text) > 140 else text, summary=text, url=link,
                category="social", source_type="x", source_name=f"@{handle} on X",
                author=u.get("name", handle), image=img or u.get("profile_image_url", ""),
                score=pm.get("like_count", 0) + 2 * pm.get("retweet_count", 0) + pm.get("quote_count", 0),
                published_at=t.get("created_at", ""), videos=vids,
                sources=[{"label": "Post on X", "url": link}] + [{"label": "Link", "url": e} for e in ext[:2]],
                extra={"likes": pm.get("like_count", 0), "reposts": pm.get("retweet_count", 0)}))
    return out, errors


# ---------------------------------------------------------------- Instagram (Meta Graph API)
GRAPH = "https://graph.facebook.com/{v}"
FIELDS = "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp,like_count,comments_count"


def _ig_item(m, who):
    cap = clean_text(m.get("caption", ""), 500)
    is_video = m.get("media_type") == "VIDEO"
    link = m.get("permalink", "")
    return dict(
        title=(cap[:140] + "…") if len(cap) > 140 else (cap or f"Post by {who}"), summary=cap, url=link,
        category="social", source_type="instagram", source_name=f"{who} on Instagram", author=who,
        image=m.get("thumbnail_url") if is_video else m.get("media_url", ""),
        score=(m.get("like_count") or 0) / 10 + (m.get("comments_count") or 0),
        published_at=m.get("timestamp", ""),
        videos=([link] if is_video and link else []) + find_videos(cap),
        sources=[{"label": "Instagram", "url": link}],
        extra={"likes": m.get("like_count"), "media_type": m.get("media_type")})


def instagram(accounts, hashtags, per_source=6, api_version="v21.0"):
    token, user_id = env("IG_ACCESS_TOKEN"), env("IG_USER_ID")
    if not (token and user_id):
        raise SkipFetcher("IG_ACCESS_TOKEN / IG_USER_ID not set")
    base = GRAPH.format(v=api_version)
    out, errors = [], []
    # 1) Public business/creator accounts you follow (business_discovery)
    for acct in accounts:
        url = (f"{base}/{user_id}?fields=business_discovery.username({acct}){{username,media.limit({per_source}){{{FIELDS}}}}}"
               f"&access_token={token}")
        try:
            data = http_get(url, as_json=True)
            for m in data.get("business_discovery", {}).get("media", {}).get("data", []):
                out.append(_ig_item(m, "@" + acct))
        except Exception as e:
            errors.append(f"IG @{acct}: {e}")
    # 2) Hashtag top media (needs the Instagram Public Content Access feature on your Meta app)
    for tag in hashtags:
        try:
            hid = http_get(f"{base}/ig_hashtag_search?user_id={user_id}&q={quote(tag)}&access_token={token}",
                           as_json=True)["data"][0]["id"]
            data = http_get(f"{base}/{hid}/top_media?user_id={user_id}&fields={FIELDS}&limit={per_source}"
                            f"&access_token={token}", as_json=True)
            for m in data.get("data", []):
                out.append(_ig_item(m, "#" + tag))
        except Exception as e:
            errors.append(f"IG #{tag}: {e}")
    return out, errors
