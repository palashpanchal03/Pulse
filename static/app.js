/* AI Pulse front end. Plain JavaScript, no build step. */
(() => {
  "use strict";

  const CATS = [
    { id: "ai_news", label: "AI News", say: "A.I. news" },
    { id: "models", label: "Models", say: "New and trending models" },
    { id: "repos", label: "GitHub Repos", say: "GitHub repositories" },
    { id: "research", label: "Research", say: "Research papers" },
    { id: "tech", label: "Tech", say: "Technology" },
    { id: "videos", label: "Videos", say: "Videos" },
    { id: "social", label: "X & Instagram", say: "From X and Instagram" },
  ];
  const CAT = Object.fromEntries(CATS.map(c => [c.id, c]));
  const TYPE_LABEL = { web: "Web", github: "GitHub", huggingface: "Hugging Face", hackernews: "Hacker News",
    reddit: "Reddit", youtube: "YouTube", x: "X", instagram: "Instagram" };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const $ = s => document.querySelector(s);
  const store = {
    get(k, d) { try { const v = localStorage.getItem("pulse." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("pulse." + k, JSON.stringify(v)); } catch {} },
  };

  const state = {
    view: store.get("view", "briefing"),   // briefing | <category id> | bookmarks | search
    date: null,                            // selected digest date ("" = all days)
    q: "",
    offset: 0,
    items: new Map(),                      // id -> item currently on screen
    status: null,
  };

  // ------------------------------------------------------------------ utils
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };
  const STATIC = !!window.PULSE_STATIC;
  const api = window.PulseStaticApi || (async (path, opts) => { const r = await fetch(path, opts); if (!r.ok) throw new Error(`${r.status}`); return r.json(); });
  const fmtNum = n => n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "k" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n ?? 0);
  function ago(iso) {
    if (!iso) return "";
    const t = Date.parse(iso); if (isNaN(t)) return "";
    const s = (Date.now() - t) / 1000;
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + "m ago";
    if (s < 86400) return Math.round(s / 3600) + "h ago";
    if (s < 86400 * 30) return Math.round(s / 86400) + "d ago";
    return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  const niceDate = d => new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  function toast(msg, ms = 3200) {
    const el = document.createElement("div"); el.className = "toast"; el.textContent = msg;
    $("#toasts").append(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 250); }, ms);
  }
  function ticker(el, to) {
    if (reduceMotion || !to) { el.textContent = fmtNum(to); return; }
    const t0 = performance.now(), dur = 700;
    const step = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmtNum(Math.round(to * e)); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ nav
  function navEntries() {
    return [{ id: "briefing", label: "Briefing", dot: "#67e8f9" }, ...CATS.map(c => ({ id: c.id, label: c.label, dot: `var(--c-${c.id})` })),
      { sep: true }, { id: "bookmarks", label: "Bookmarks", dot: "#fbbf24" }];
  }
  function renderNav(counts = {}) {
    const html = navEntries().map(e => e.sep ? `<div class="sep"></div>` :
      `<button data-view="${e.id}" class="${state.view === e.id ? "active" : ""}" style="--dot:${e.dot}">
        <span class="dot"></span>${esc(e.label)}<span class="count">${e.id === "briefing" ? "" : (counts[e.id] ?? "")}</span></button>`).join("");
    $("#nav").innerHTML = html;
    $("#dock").innerHTML = navEntries().filter(e => !e.sep).map(e =>
      `<button data-view="${e.id}" class="${state.view === e.id ? "active" : ""}" style="--dot:${e.dot}"><span class="dot"></span>${esc(e.label.split(" ")[0])}</button>`).join("");
  }
  function setView(v) {
    state.view = v; state.offset = 0;
    if (v !== "search") { store.set("view", v); $("#search").value = ""; state.q = ""; }
    renderNav(state.navCounts); load();
    if (!reduceMotion) scrollTo({ top: 0, behavior: "smooth" }); else scrollTo(0, 0);
  }
  document.addEventListener("click", e => { const b = e.target.closest("[data-view]"); if (b) setView(b.dataset.view); });

  // ------------------------------------------------------------------ cards
  function videoLinks(it) {
    return (it.videos || []).map(safeUrl).filter(Boolean).map((v, i) =>
      `<button class="vid" data-video="${esc(v)}" title="Play video"><svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/></svg>Video${it.videos.length > 1 ? " " + (i + 1) : ""}</button>`).join("");
  }
  function metaChips(it) {
    const x = it.extra || {}, chips = [];
    if (x.stars) chips.push(`<span class="chip star">★ ${fmtNum(x.stars)}</span>`);
    if (x.stars_today) chips.push(`<span class="chip">+${fmtNum(x.stars_today)} today</span>`);
    if (x.language) chips.push(`<span class="chip">${esc(x.language)}</span>`);
    if (x.task) chips.push(`<span class="chip">${esc(x.task)}</span>`);
    if (x.points) chips.push(`<span class="chip">▲ ${fmtNum(x.points)}</span>`);
    if (x.upvotes) chips.push(`<span class="chip">▲ ${fmtNum(x.upvotes)}</span>`);
    if (x.likes && it.source_type !== "huggingface") chips.push(`<span class="chip">♥ ${fmtNum(x.likes)}</span>`);
    (x.topics || []).slice(0, 3).forEach(t => chips.push(`<span class="chip">#${esc(t)}</span>`));
    return chips.length ? `<div class="meta">${chips.join("")}</div>` : "";
  }
  function card(it) {
    state.items.set(it.id, it);
    const url = safeUrl(it.url), img = safeUrl(it.image);
    const showThumb = img && ["youtube", "instagram", "x", "web"].includes(it.source_type) && it.category !== "repos";
    const avatar = !showThumb && img ? `<img class="avatar" src="${esc(img)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
      : `<span class="avatar" style="display:grid;place-items:center;font:600 12px var(--mono);color:var(--c-${it.category})">${esc((TYPE_LABEL[it.source_type] || "•")[0])}</span>`;
    const sources = (it.sources || []).map(s => ({ label: s.label, url: safeUrl(s.url) })).filter(s => s.url).slice(0, 3)
      .map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>${esc(s.label)}</a>`).join("");
    return `<article class="card glass" data-id="${it.id}" style="--dot:var(--c-${it.category})">
      <div class="card-top">${avatar}<div class="src"><b>${esc(it.source_name || TYPE_LABEL[it.source_type])}</b><small>${esc(TYPE_LABEL[it.source_type] || "")}${it.author && it.author !== it.source_name ? " · " + esc(it.author) : ""}</small></div>
        <span class="tag">${esc(CAT[it.category]?.label || it.category)}</span></div>
      ${showThumb ? `<img class="thumb" src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
      <h3><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a></h3>
      ${it.summary ? `<p>${esc(it.summary)}</p>` : ""}
      ${metaChips(it)}
      <div class="links">${sources}${videoLinks(it)}</div>
      <div class="actions"><span class="time">${esc(ago(it.published_at) || "Added " + ago(it.first_seen))}</span>
        <button class="say" title="Read this aloud" aria-label="Read this aloud"><svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg></button>
        <button class="bm ${it.bookmarked ? "on" : ""}" title="${it.bookmarked ? "Remove bookmark" : "Bookmark"}" aria-pressed="${it.bookmarked}" aria-label="Bookmark"><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg></button>
      </div></article>`;
  }
  const skeletons = n => `<div class="grid">${Array.from({ length: n }, () => `<div class="skeleton"></div>`).join("")}</div>`;

  // spotlight
  $("#content").addEventListener("pointermove", e => {
    const c = e.target.closest(".card"); if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty("--mx", `${e.clientX - r.left}px`); c.style.setProperty("--my", `${e.clientY - r.top}px`);
  });

  // card actions
  $("#content").addEventListener("click", async e => {
    const c = e.target.closest(".card"); if (!c) return;
    const it = state.items.get(+c.dataset.id);
    if (e.target.closest(".bm")) {
      const btn = e.target.closest(".bm"), on = !btn.classList.contains("on");
      btn.classList.toggle("on", on); btn.setAttribute("aria-pressed", on);
      try {
        const r = await api(`/api/bookmarks/${it.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on }) });
        it.bookmarked = r.bookmarked; toast(on ? (STATIC ? "Bookmarked on this device." : "Bookmarked. It stays saved even after old news is cleared.") : "Bookmark removed");
        refreshCounts();
        if (!on && state.view === "bookmarks") c.remove();
      } catch { btn.classList.toggle("on", !on); toast("Couldn't save the bookmark. Is the server running?"); }
    } else if (e.target.closest(".say")) {
      Speech.play([it], { intro: false });
    } else if (e.target.closest("[data-video]")) {
      openVideo(e.target.closest("[data-video]").dataset.video);
    }
  });
  document.addEventListener("click", e => { const b = e.target.closest("[data-goto]"); if (b) setView(b.dataset.goto); });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-play-section]"); if (!b) return;
    const ids = [...document.querySelectorAll(`[data-section="${b.dataset.playSection}"] .card`)].map(c => state.items.get(+c.dataset.id));
    Speech.play(ids, { intro: false, heading: CAT[b.dataset.playSection]?.say });
  });

  // ------------------------------------------------------------------ video modal
  function ytId(u) { const m = u.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{6,})/); return m && m[1]; }
  function openVideo(u) {
    const frame = $("#videoFrame"), id = ytId(u);
    if (id) frame.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${esc(id)}?autoplay=1" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    else if (/\.mp4(\?|$)/i.test(u)) frame.innerHTML = `<video src="${esc(u)}" controls autoplay playsinline></video>`;
    else { window.open(u, "_blank", "noopener"); return; }
    $("#videoOpen").href = u; Speech.stop(); $("#videoDlg").showModal();
  }
  $("#videoDlg").addEventListener("close", () => { $("#videoFrame").innerHTML = ""; });

  // ------------------------------------------------------------------ data loading
  async function refreshCounts() {
    try {
      const s = await api("/api/status");
      state.status = s;
      const c = state.date ? (await api(`/api/digest?date=${state.date}&per=1`)).counts : s.counts;
      state.navCounts = { ...c, bookmarks: s.counts.bookmarks };
      renderNav(state.navCounts); renderStatus();
    } catch {}
  }

  async function loadDates() {
    const [dates, s] = await Promise.all([api("/api/dates"), api("/api/status")]);
    state.status = s;
    const sel = $("#dateSelect");
    const opts = dates.map(d => `<option value="${d.date}">${esc(niceDate(d.date))} · ${d.count}</option>`);
    if (!dates.some(d => d.date === s.today)) opts.unshift(`<option value="${s.today}">${esc(niceDate(s.today))} · not built yet</option>`);
    opts.push(`<option value="">All days</option>`);
    sel.innerHTML = opts.join("");
    // default to today if it has items, otherwise the latest day that has items
    const keep = state.date !== null && [...sel.options].some(o => o.value === state.date);
    state.date = keep ? state.date : (dates.find(d => d.date === s.today) ? s.today : (dates[0]?.date || s.today));
    sel.value = state.date;
    $("#brandDate").textContent = niceDate(s.today);
  }
  $("#dateSelect").addEventListener("change", e => { state.date = e.target.value; state.offset = 0; refreshCounts(); load(); });

  let loadToken = 0;
  async function load(append = false) {
    const token = ++loadToken, content = $("#content");
    if (!append) { content.innerHTML = skeletons(6); state.items.clear(); }
    $("#moreBtn").hidden = true;
    try {
      if (state.view === "briefing") return await renderBriefing(token);
      const p = new URLSearchParams({ limit: 48, offset: state.offset });
      if (state.view === "bookmarks") p.set("bookmarked", "1");
      else if (state.view === "search") { p.set("q", state.q); }
      else { p.set("category", state.view); if (state.date) p.set("date", state.date); }
      const items = await api("/api/items?" + p);
      if (token !== loadToken) return;
      renderHero(items);
      const title = state.view === "bookmarks" ? "Bookmarks" : state.view === "search" ? `Results for “${esc(state.q)}”` : esc(CAT[state.view]?.label);
      const grid = items.map(card).join("");
      if (append) content.querySelector(".grid").insertAdjacentHTML("beforeend", grid);
      else content.innerHTML = items.length
        ? `<div data-section="${esc(state.view)}"><div class="section-head"><h2><span class="dot" style="--dot:var(--c-${esc(state.view)}, var(--accent))"></span>${title}</h2>
            <button class="play-sec" data-play-section="${esc(state.view)}">▶ Read this list</button></div><div class="grid">${grid}</div></div>`
        : emptyState();
      $("#moreBtn").hidden = items.length < 48;
    } catch (err) {
      content.innerHTML = STATIC ? `<div class="empty glass"><b>Couldn't load the news</b>Check your connection and reload.</div>`
        : `<div class="empty glass"><b>Can't reach the AI Pulse server</b>Start it with <code>python server.py</code>, then reload this page.</div>`;
    }
  }
  $("#moreBtn").addEventListener("click", () => { state.offset += 48; load(true); });

  function emptyState() {
    if (state.view === "bookmarks") return `<div class="empty glass"><b>No bookmarks yet</b>Tap the bookmark icon on any card. Bookmarks are kept forever.</div>`;
    if (state.view === "search") return `<div class="empty glass"><b>Nothing matched</b>Try a shorter word or another spelling.</div>`;
    return `<div class="empty glass"><b>Nothing here for this day</b>Pick “All days” in the sidebar, or press Refresh to fetch now.</div>`;
  }

  async function renderBriefing(token) {
    const s = state.status, d = state.date || (await api("/api/dates"))[0]?.date || s.today;
    const dg = await api(`/api/digest?date=${d}&per=6`);
    if (token !== loadToken) return;
    state.briefing = dg;
    const order = CATS.map(c => c.id).filter(id => dg.sections[id]?.length);
    renderHero(null, dg);
    if (!order.length) {
      $("#content").innerHTML = `<div class="empty glass"><b>Today's briefing isn't built yet</b>It builds automatically at ${esc(fetchTimeLabel())} so it's ready by ${esc(s.ready_by)}. Press Refresh to build it now.</div>`;
      return;
    }
    $("#content").innerHTML = order.map(id => `<div data-section="${id}">
      <div class="section-head"><h2><span class="dot" style="--dot:var(--c-${id})"></span>${esc(CAT[id].label)}</h2>
        <button class="play-sec" data-play-section="${id}">▶ Read</button>
        <button class="link" data-goto="${id}">See all ${dg.counts[id] ?? ""} →</button></div>
      <div class="grid">${dg.sections[id].map(card).join("")}</div></div>`).join("");
  }

  function fetchTimeLabel() {
    const s = state.status; if (!s?.next_fetch) return "9:30";
    return new Date(s.next_fetch).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }

  function renderHero(items, dg) {
    const s = state.status || {}, counts = dg?.counts || state.navCounts || {};
    const h = new Date().getHours(), greet = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    const isBrief = state.view === "briefing";
    $("#heroEyebrow").textContent = isBrief ? (dg?.date ? niceDate(dg.date) : "Morning briefing") : (state.view === "bookmarks" ? "Saved for later" : "Browsing");
    $("#heroTitle").textContent = isBrief ? `${greet}. Here's what moved in AI.` : state.view === "bookmarks" ? "Your bookmarks" : state.view === "search" ? "Search" : CAT[state.view]?.label || "";
    const total = counts.total || 0;
    $("#heroSub").textContent = isBrief
      ? (total ? `${total} items from news sites, GitHub, Hugging Face, Hacker News, YouTube${(s.last_run?.report?.["X (Twitter)"]?.status === "ok") ? ", X" : ""}${(s.last_run?.report?.["Instagram"]?.status === "ok") ? ", Instagram" : ""} and more.` : "No items for this day yet.")
      : `${items?.length ?? 0} items shown. Tap ▶ to hear them read out.`;
    $("#heroHint").textContent = isBrief ? `Builds daily at ${fetchTimeLabel()}, ready by ${s.ready_by || "10:00"}` : "";
    const st = [["ai_news", "AI news"], ["models", "Models"], ["repos", "Repos"], ["bookmarks", "Saved"]];
    $("#stats").innerHTML = st.map(([k, l]) => `<div class="stat"><b data-n="${(k === "bookmarks" ? state.navCounts?.bookmarks : counts[k]) || 0}">0</b><span>${l}</span></div>`).join("");
    document.querySelectorAll(".stat b").forEach(b => ticker(b, +b.dataset.n));
  }

  function renderStatus() {
    const s = state.status; if (!s || Speech.active) return;
    const isl = $("#island");
    isl.classList.toggle("busy", s.running); isl.classList.toggle("stale", !s.today_ready && !s.running);
    let text;
    if (s.running) text = "Fetching today's news…";
    else if (s.today_ready) text = `Today's briefing is ready · ${s.counts_today.total} items`;
    else text = `Next fetch ${new Date(s.next_fetch).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
    $("#islandText").textContent = text;
  }

  // ------------------------------------------------------------------ refresh + report
  let polling = null;
  $("#refreshBtn").addEventListener("click", async () => {
    try {
      const r = await api("/api/refresh", { method: "POST" });
      if (r.status === "static") { toast("This online copy updates by itself every morning. Pull down or reload to get the newest one."); await loadDates(); await refreshCounts(); load(); return; }
      toast(r.status === "already_running" ? "A fetch is already running." : "Fetching everything now. This takes about a minute.");
    }
    catch { toast("Couldn't reach the server."); return; }
    watchRun();
  });
  function watchRun() {
    $("#refreshBtn").classList.add("spin"); clearInterval(polling);
    const before = state.status?.last_run?.id;
    polling = setInterval(async () => {
      await refreshCounts();
      if (!state.status.running) {
        clearInterval(polling); $("#refreshBtn").classList.remove("spin");
        const lr = state.status.last_run;
        if (lr && lr.id !== before) toast(`Done. ${lr.new_items} new items.`);
        await loadDates(); load();
      }
    }, 3000);
  }
  $("#reportBtn").addEventListener("click", () => {
    const lr = state.status?.last_run;
    if (!lr) { $("#reportMeta").textContent = "No fetch has run yet."; $("#reportBody").innerHTML = ""; }
    else {
      $("#reportMeta").textContent = `Last fetch ${new Date(lr.finished_at).toLocaleString()} · ${lr.new_items} new, ${lr.seen_items} already stored · ${lr.report._summary?.seconds ?? "?"}s`;
      const rows = Object.entries(lr.report).filter(([k]) => k !== "_summary").sort((a, b) => (a[1].status > b[1].status ? 1 : -1));
      $("#reportBody").innerHTML = rows.map(([name, r]) => `<div class="report-row"><span class="st ${esc(r.status)}"></span>
        <div>${esc(name)}${r.errors?.length ? `<small>${esc(r.errors.join(" · "))}</small>` : ""}</div><span class="n">${r.status === "skipped" ? "needs key" : r.count}</span></div>`).join("");
    }
    $("#reportDlg").showModal();
  });

  // ------------------------------------------------------------------ search
  let qTimer;
  $("#search").addEventListener("input", e => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { const q = e.target.value.trim(); if (!q) return setView(store.get("view", "briefing")); state.q = q; state.view = "search"; state.offset = 0; renderNav(state.navCounts); load(); }, 250);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "/" && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); $("#search").focus(); }
    if (e.key === "Escape" && Speech.active) Speech.stop();
  });

  // ------------------------------------------------------------------ speech (Web Speech API, works offline)
  const Speech = (() => {
    const synth = window.speechSynthesis;
    let queue = [], idx = 0, gen = 0, paused = false, voices = [];
    const prefs = { voice: store.get("voice", ""), rate: store.get("rate", 1), per: store.get("per", 3), summary: store.get("summary", true) };

    function loadVoices() {
      if (!synth) return;
      voices = synth.getVoices();
      const sel = $("#voiceSelect");
      const en = voices.filter(v => /^en/i.test(v.lang)), rest = voices.filter(v => !/^en/i.test(v.lang));
      sel.innerHTML = [...en, ...rest].map(v => `<option value="${esc(v.name)}">${esc(v.name)} (${esc(v.lang)})</option>`).join("");
      if (!prefs.voice) {
        const pick = en.find(v => /en-IN/i.test(v.lang)) || en.find(v => /natural|neural|online/i.test(v.name)) || en.find(v => /Google UK English|Daniel|Samantha/i.test(v.name)) || en[0];
        prefs.voice = pick?.name || "";
      }
      sel.value = prefs.voice;
    }
    if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }

    // Chrome cuts off long utterances, so read in sentence-sized chunks.
    function chunks(text) {
      const parts = (text.match(/[^.!?…]+[.!?…]*\s*/g) || [text]).map(s => s.trim()).filter(Boolean), out = [];
      let cur = "";
      for (const p of parts) { if ((cur + " " + p).length > 220 && cur) { out.push(cur); cur = p; } else cur = (cur + " " + p).trim(); }
      if (cur) out.push(cur);
      return out;
    }
    function spoken(t) { return String(t || "").replace(/https?:\/\/\S+/g, "").replace(/[#*_`>]/g, "").replace(/\bAI\b/g, "A.I.").replace(/\s+/g, " ").trim(); }
    function itemScript(it) {
      let s = spoken(it.title).replace(/[.\s]*$/, ".");
      if (it.category === "repos") s = `${spoken(it.title.replace("/", " slash "))}. ${it.extra?.stars ? fmtNum(it.extra.stars).replace("k", " thousand") + " stars." : ""}`;
      if (prefs.summary && it.summary && it.source_type !== "x" && it.source_type !== "instagram") s += " " + spoken(it.summary);
      const src = it.source_name || TYPE_LABEL[it.source_type];
      if (src) s += ` From ${spoken(src).replace(/ on (X|Instagram)$/, " on $1")}.`;
      return s;
    }

    function build(items, { intro = true, heading = null } = {}) {
      const q = [];
      if (heading) q.push({ text: heading + "." });
      items.forEach(it => chunks(itemScript(it)).forEach((t, i) => q.push({ text: t, id: it.id, first: i === 0 })));
      return q;
    }
    function buildBriefing() {
      const dg = state.briefing; if (!dg) return [];
      const h = new Date().getHours(), greet = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
      const q = [{ text: `${greet}. Here is your A.I. briefing for ${niceDate(dg.date)}. ${dg.counts.total} items today.` }];
      CATS.forEach(c => {
        const list = (dg.sections[c.id] || []).slice(0, prefs.per);
        if (!list.length) return;
        q.push({ text: c.say + "." });
        list.forEach(it => chunks(itemScript(it)).forEach((t, i) => q.push({ text: t, id: it.id, first: i === 0 })));
      });
      q.push({ text: "That's your briefing. Everything you bookmark stays saved." });
      return q;
    }

    function highlight(id) {
      document.querySelectorAll(".card.reading").forEach(c => c.classList.remove("reading"));
      if (!id) return;
      const c = document.querySelector(`.card[data-id="${id}"]`);
      if (c) { c.classList.add("reading"); c.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" }); }
      const it = state.items.get(id); if (it) $("#islandText").textContent = it.title;
    }
    function speakAt(i) {
      if (!synth) return;
      const my = ++gen; synth.cancel(); idx = i;
      if (idx >= queue.length) return stop(true);
      const entry = queue[idx], u = new SpeechSynthesisUtterance(entry.text);
      const v = voices.find(v => v.name === prefs.voice); if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = prefs.rate;
      u.onstart = () => { if (my !== gen) return; if (entry.id) highlight(entry.id); else $("#islandText").textContent = entry.text; Orb.energy(0.6); };
      u.onboundary = () => my === gen && Orb.energy(0.9);
      u.onend = () => { if (my === gen) setTimeout(() => my === gen && speakAt(idx + 1), 120); };
      u.onerror = ev => { if (my === gen && ev.error !== "interrupted" && ev.error !== "canceled") speakAt(idx + 1); };
      synth.speak(u);
    }
    function play(items, opts) {
      if (!synth) { toast("This browser has no built-in voice. Try Chrome, Edge or Safari."); return; }
      queue = items === "briefing" ? buildBriefing() : build(items, opts);
      if (!queue.length) { toast("Nothing to read yet."); return; }
      obj.active = true; paused = false;
      $("#island").classList.add("speaking"); $("#island").classList.remove("paused", "busy", "stale");
      Orb.speaking(true); speakAt(0);
    }
    function stop(finished = false) {
      gen++; synth && synth.cancel(); obj.active = false; paused = false;
      $("#island").classList.remove("speaking", "paused"); highlight(null); Orb.speaking(false); renderStatus();
      if (finished === true) toast("Finished reading.");
    }
    function jump(dir) {
      if (!queue.length) return;
      let i = idx;
      // move to the first chunk of the previous/next item (or heading)
      do { i += dir; } while (i > 0 && i < queue.length && queue[i].id && !queue[i].first);
      speakAt(Math.max(0, i));
    }
    function togglePause() {
      if (!synth || !obj.active) return;
      if (paused) { synth.resume(); paused = false; } else { synth.pause(); paused = true; }
      $("#island").classList.toggle("paused", paused); Orb.speaking(!paused);
    }

    // settings dialog
    $("#rate").value = prefs.rate; $("#rateVal").textContent = (+prefs.rate).toFixed(2) + "×";
    $("#perSection").value = prefs.per; $("#readSummary").checked = prefs.summary;
    $("#voiceSelect").addEventListener("change", e => { prefs.voice = e.target.value; store.set("voice", prefs.voice); });
    $("#rate").addEventListener("input", e => { prefs.rate = +e.target.value; $("#rateVal").textContent = prefs.rate.toFixed(2) + "×"; store.set("rate", prefs.rate); });
    $("#perSection").addEventListener("change", e => { prefs.per = Math.max(1, Math.min(10, +e.target.value || 3)); store.set("per", prefs.per); });
    $("#readSummary").addEventListener("change", e => { prefs.summary = e.target.checked; store.set("summary", prefs.summary); });
    $("#testVoice").addEventListener("click", e => { e.preventDefault(); play([{ id: 0, title: "This is how your briefing will sound", summary: "", category: "", source_type: "" }], { intro: false }); });
    $("#voiceBtn").addEventListener("click", () => $("#voiceDlg").showModal());
    $("#pauseBtn").addEventListener("click", togglePause);
    $("#stopBtn").addEventListener("click", () => stop());
    $("#nextBtn").addEventListener("click", () => jump(1));
    $("#prevBtn").addEventListener("click", () => jump(-1));

    const obj = { play, stop, active: false, supported: !!synth };
    return obj;
  })();

  $("#playBtn").addEventListener("click", () => {
    if (state.view === "briefing") Speech.play("briefing");
    else Speech.play([...document.querySelectorAll("#content .card")].map(c => state.items.get(+c.dataset.id)), { intro: false });
  });

  // ------------------------------------------------------------------ voice orb (canvas)
  const Orb = (() => {
    const cv = $("#orb"), ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
    let speaking = false, e = 0.15, target = 0.15, t = 0, raf = null;
    function draw() {
      t += 0.012; e += (target - e) * 0.08; if (!speaking) target = 0.15; else target = Math.max(0.35, target * 0.97);
      ctx.clearRect(0, 0, W, H);
      const cx = W / 2, cy = H / 2, R = 62;
      const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, R + 40);
      g.addColorStop(0, `rgba(103,232,249,${0.35 + e * 0.3})`); g.addColorStop(0.5, "rgba(167,139,250,0.12)"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R + 40, 0, Math.PI * 2); ctx.fill();
      for (let ring = 0; ring < 3; ring++) {
        ctx.beginPath();
        for (let a = 0; a <= Math.PI * 2 + 0.01; a += Math.PI / 90) {
          const n = Math.sin(a * (3 + ring) + t * (1.4 + ring * 0.5)) * Math.cos(a * 2 - t) * (5 + e * 16);
          const r = R - ring * 9 + n;
          const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
          a === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.strokeStyle = ["rgba(103,232,249,.85)", "rgba(167,139,250,.6)", "rgba(240,171,252,.4)"][ring];
        ctx.lineWidth = 1.6 - ring * 0.3; ctx.stroke();
      }
      ctx.fillStyle = "rgba(232,238,248,.9)"; ctx.beginPath(); ctx.arc(cx, cy, 5 + e * 4, 0, Math.PI * 2); ctx.fill();
      raf = (speaking || Math.abs(target - e) > 0.01 || !reduceMotion) && !document.hidden ? requestAnimationFrame(draw) : null;
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
    document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
    draw();
    return { speaking(on) { speaking = on; target = on ? 0.5 : 0.15; kick(); }, energy(x) { target = Math.max(target, x); kick(); } };
  })();

  // ------------------------------------------------------------------ boot
  (async function boot() {
    renderNav();
    try { await loadDates(); await refreshCounts(); }
    catch { $("#islandText").textContent = "Server offline"; $("#island").classList.add("stale"); }
    if (!CAT[state.view] && !["briefing", "bookmarks"].includes(state.view)) state.view = "briefing";
    renderNav(state.navCounts); load();
    if (state.status?.running) watchRun();
    setInterval(refreshCounts, 60000); // keeps "ready" status fresh, picks up the scheduled fetch
  })();
})();
