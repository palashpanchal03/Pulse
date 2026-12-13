/* Static mode for AI Pulse (used by the hosted copy built with export_static.py).
   Answers the same calls as server.py from JSON files, and keeps bookmarks in this browser. */
(() => {
  "use strict";
  const BM_KEY = "pulse.bookmarks.v1";
  const cache = new Map();          // file -> promise
  const seen = new Map();           // id -> item, so a bookmark can store the whole item

  const getJSON = (file, fresh = false) => {
    if (fresh || !cache.has(file)) cache.set(file, fetch("data/" + file, { cache: fresh ? "no-store" : "default" })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch(e => { cache.delete(file); throw e; }));
    return cache.get(file);
  };
  const loadBm = () => { try { return JSON.parse(localStorage.getItem(BM_KEY)) || {}; } catch { return {}; } };
  const saveBm = b => { try { localStorage.setItem(BM_KEY, JSON.stringify(b)); } catch {} };
  const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const mark = items => { const b = loadBm(); return items.map(it => { seen.set(it.id, it); return { ...it, bookmarked: !!b[it.id] }; }); };

  function matches(it, q) {
    const s = `${it.title} ${it.summary} ${it.source_name} ${it.author}`.toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => s.includes(w));
  }
  const inCategory = (it, c) => !c || c === "all" || (c === "videos" ? (it.category === "videos" || (it.videos || []).length) : it.category === c);

  async function status() {
    const s = await getJSON("status.json", true);
    const dates = await getJSON("dates.json", true);
    const today = istToday(), todayRow = dates.find(d => d.date === today);
    let countsToday = { total: 0 };
    if (todayRow) countsToday = (await getJSON(`days/${today}.json`)).counts;
    return { ...s, today, running: false, today_ready: !!todayRow, counts_today: countsToday,
      counts: { ...s.counts, bookmarks: Object.keys(loadBm()).length } };
  }

  async function api(path, opts = {}) {
    const u = new URL(path, location.href), p = u.searchParams, route = u.pathname.replace(/^.*\/api\//, "");
    if (route === "status") return status();
    if (route === "dates") return getJSON("dates.json", true);
    if (route === "digest") {
      const d = p.get("date") || istToday();
      try {
        const day = await getJSON(`days/${d}.json`);
        mark(day.items);
        const per = +p.get("per") || 8, sections = {};
        for (const [k, v] of Object.entries(day.sections)) sections[k] = mark(v.slice(0, per));
        return { date: d, sections, counts: { ...day.counts, bookmarks: Object.keys(loadBm()).length } };
      } catch { return { date: d, sections: {}, counts: { total: 0, bookmarks: Object.keys(loadBm()).length } }; }
    }
    if (route === "items") {
      const limit = +p.get("limit") || 60, offset = +p.get("offset") || 0;
      let list;
      if (p.get("bookmarked") === "1") {
        list = Object.values(loadBm()).sort((a, b) => (b._saved || "").localeCompare(a._saved || ""));
      } else if (p.get("q")) {
        list = (await getJSON("recent.json")).filter(it => matches(it, p.get("q")));
      } else {
        const d = p.get("date");
        const src = d ? (await getJSON(`days/${d}.json`).catch(() => ({ items: [] }))).items : await getJSON("recent.json");
        list = src.filter(it => inCategory(it, p.get("category")));
      }
      return mark(list.slice(offset, offset + limit));
    }
    if (route.startsWith("bookmarks/")) {
      const id = +route.split("/")[1], on = JSON.parse(opts.body || "{}").on !== false, b = loadBm();
      if (on) { const it = seen.get(id); if (it) b[id] = { ...it, bookmarked: true, _saved: new Date().toISOString() }; }
      else delete b[id];
      saveBm(b);
      return { id, bookmarked: !!b[id] };
    }
    if (route === "refresh") return { status: "static" };
    throw new Error("unknown route " + route);
  }

  window.PulseStaticApi = api;
})();
