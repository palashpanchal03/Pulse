"""Hugging Face Hub: trending models and Spaces (public API, no key)."""
from .common import http_get, env


def _headers():
    tok = env("HF_TOKEN")
    return {"Authorization": f"Bearer {tok}"} if tok else {}


def trending_models(limit=20):
    data = http_get(f"https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit={limit}",
                    headers=_headers(), as_json=True)
    out = []
    for m in data:
        mid = m.get("id") or m.get("modelId")
        if not mid:
            continue
        task = m.get("pipeline_tag") or ""
        tags = [t for t in (m.get("tags") or []) if ":" not in t][:6]
        bits = [b for b in [task.replace("-", " "), f"{m.get('likes', 0):,} likes",
                            f"{m.get('downloads', 0):,} downloads last month"] if b]
        out.append(dict(
            title=mid, url=f"https://huggingface.co/{mid}", category="models", source_type="huggingface",
            source_name="Hugging Face", author=mid.split("/")[0], summary=" · ".join(bits),
            image=f"https://huggingface.co/api/organizations/{mid.split('/')[0]}/avatar",
            score=m.get("trendingScore", 0) or m.get("likes", 0), published_at=m.get("createdAt", ""),
            sources=[{"label": "Hugging Face", "url": f"https://huggingface.co/{mid}"}],
            extra={"task": task, "likes": m.get("likes", 0), "downloads": m.get("downloads", 0), "tags": tags}))
    return out


def trending_spaces(limit=10):
    data = http_get(f"https://huggingface.co/api/spaces?sort=trendingScore&direction=-1&limit={limit}",
                    headers=_headers(), as_json=True)
    out = []
    for s in data:
        sid = s.get("id")
        if not sid:
            continue
        out.append(dict(
            title=f"{sid} (Space)", url=f"https://huggingface.co/spaces/{sid}", category="models",
            source_type="huggingface", source_name="Hugging Face Spaces", author=sid.split("/")[0],
            summary=f"Live demo · {s.get('likes', 0):,} likes · {s.get('sdk') or 'app'}",
            score=(s.get("trendingScore", 0) or 0) * 0.6, published_at=s.get("createdAt", ""),
            sources=[{"label": "Try the demo", "url": f"https://huggingface.co/spaces/{sid}"}],
            extra={"likes": s.get("likes", 0), "space": True}))
    return out
