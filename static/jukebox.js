/* AI Pulse jukebox. Plain JavaScript, no build step.
   Home: the jukebox. Window in the middle: the CD collection -> library of racks (3 rows each).
   A CD: case -> tap -> the disc slides half out, the news is read aloud and shown on the cover.
   Transcript: one paper page with everything about the item and its sources. */
(() => {
  "use strict";

  const CATS = [
    { id: "ai_news", label: "AI News", short: "AI News", say: "A.I. news" },
    { id: "models", label: "Models", short: "Models", say: "Models" },
    { id: "repos", label: "GitHub Repos", short: "Repos", say: "GitHub repos" },
    { id: "research", label: "Research", short: "Research", say: "Research" },
    { id: "tech", label: "Tech", short: "Tech", say: "Tech" },
    { id: "videos", label: "Videos", short: "Video", say: "Videos" },
    { id: "social", label: "X & Instagram", short: "Social", say: "From X and Instagram" },
  ];
  const CAT = Object.fromEntries(CATS.map(c => [c.id, c]));
  const ORDER = Object.fromEntries(CATS.map((c, i) => [c.id, i]));
  const TYPE_LABEL = { web: "Web", github: "GitHub", huggingface: "Hugging Face", hackernews: "Hacker News",
    reddit: "Reddit", youtube: "YouTube", x: "X", instagram: "Instagram" };
  const SCORE_LABEL = { github: "stars", hackernews: "points", reddit: "upvotes", huggingface: "likes", x: "likes", instagram: "likes", youtube: "views" };
  const PAL = [
    { bg: "#0b0b0c", fg: "#fff8e7", ac: "#e11d2a", fl: ["#ffd400", "#ff6a00", "#e11d2a"], ol: "#ffd400", core: "#fff3b0" },
    { bg: "#d4141f", fg: "#fff8e7", ac: "#ffd400", fl: ["#fff8e7", "#ffd400", "#ff8a00"], ol: "#0b0b0c", core: "#ffffff" },
    { bg: "#ffcf00", fg: "#0b0b0c", ac: "#d4141f", fl: ["#ff6a00", "#e11d2a", "#7d0a12"], ol: "#0b0b0c", core: "#ffb15c" },
    { bg: "#f6f0e2", fg: "#0b0b0c", ac: "#e11d2a", fl: ["#ffd400", "#ff6a00", "#e11d2a"], ol: "#0b0b0c", core: "#fff3b0" },
  ];

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };
  const store = {
    get(k, d) { try { const v = localStorage.getItem("pulse.jb." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("pulse.jb." + k, JSON.stringify(v)); } catch {} },
  };
  const api = window.PulseStaticApi || (async (path, opts) => { const r = await fetch(path, opts); if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let toastTimer;
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }

  // ------------------------------------------------------------ seeded art
  function hash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) {
    let a = seed | 0 || 1;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const f1 = n => n.toFixed(1);
  function tongue(bx, bw, ht, lean, h) {
    const tx = bx + bw * .5 + lean, ty = h - ht;
    return `M${f1(bx)} ${h}C${f1(bx - bw * .05)} ${f1(h - ht * .5)} ${f1(tx - lean * 1.1 - bw * .15)} ${f1(h - ht * .78)} ${f1(tx)} ${f1(ty)}` +
      `C${f1(tx - bw * .02)} ${f1(h - ht * .62)} ${f1(bx + bw * 1.05)} ${f1(h - ht * .42)} ${f1(bx + bw)} ${h}Z`;
  }
  let gradN = 0;
  function flamesSVG(seed, o = {}) {
    const { n = 6, w = 200, h = 100, fl = PAL[0].fl, ol = PAL[0].ol, core = PAL[0].core } = o;
    const r = rng(seed), id = "fg" + (++gradN), step = w / n;
    let outer = "", inner = "";
    for (let i = -1; i <= n; i++) {
      const bw = step * (1.25 + r() * .6), bx = i * step + (r() - .5) * step * .4;
      const ht = h * (.42 + r() * .55), lean = (r() - .25) * step * .9;
      outer += tongue(bx, bw, ht, lean, h);
      inner += tongue(bx + bw * .24, bw * .52, ht * .58, lean * .7, h);
    }
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0">` +
      `<stop offset="0" stop-color="${fl[0]}"/><stop offset=".5" stop-color="${fl[1]}"/><stop offset="1" stop-color="${fl[2]}"/></linearGradient></defs>` +
      `<path d="${outer}" fill="url(#${id})" stroke="${ol}" stroke-width="1.4" vector-effect="non-scaling-stroke"/>` +
      `<path d="${inner}" fill="${core}" opacity=".8"/></svg>`;
  }
  const palOf = it => { const h = hash(`${it.id}|${it.title}`); return { h, p: PAL[h % PAL.length], v: (h >>> 4) % 3 }; };
  const sourceOf = it => it.source_name || TYPE_LABEL[it.source_type] || "";

  function coverHTML(it, n) {
    const { h, p, v } = palOf(it), cat = CAT[it.category] || { short: "News" };
    return `<span class="cover v${v}" style="--bg:${p.bg};--fg:${p.fg};--ac:${p.ac}">` +
      (v === 1 ? `<span class="rays"></span><span class="band"></span>` : "") + (v === 2 ? `<span class="check"></span>` : "") +
      `<span class="flames">${flamesSVG(h, { n: 5, fl: p.fl, ol: p.ol, core: p.core })}</span>` +
      `<span class="tag">${esc(cat.short)}</span><span class="no">No.${n}</span>` +
      `<span class="ttl">${esc(it.title)}</span>` + (v === 1 ? `<span class="script">Pulse</span>` : "") +
      `<span class="src">${esc(sourceOf(it))}</span></span>`;
  }

  // ------------------------------------------------------------ data
  const state = { dates: [], date: null, all: [], saved: [], cat: store.get("cat", "all"), list: [], status: null, rack: 0 };

  const inCat = (it, c) => c === "all" || (c === "videos" ? (it.category === "videos" || (it.videos || []).length > 0) : it.category === c);
  const sortItems = items => items.map((it, i) => [it, i])
    .sort((a, b) => (ORDER[a[0].category] ?? 99) - (ORDER[b[0].category] ?? 99) || a[1] - b[1]).map(x => x[0]);

  async function loadDay(date) {
    let out = [];
    for (let off = 0; off < 2000; off += 200) {
      const page = await api(`/api/items?date=${encodeURIComponent(date)}&limit=200&offset=${off}`);
      out = out.concat(page);
      if (page.length < 200) break;
    }
    return sortItems(out);
  }
  async function loadSaved() { try { state.saved = await api("/api/items?bookmarked=1&limit=200"); } catch { state.saved = []; } }

  function currentList() { return state.cat === "saved" ? state.saved : state.all.filter(it => inCat(it, state.cat)); }

  // ------------------------------------------------------------ jukebox front
  const fmtDay = d => {
    if (!d) return "NO NEWS YET";
    const x = new Date(d + "T00:00:00");
    return x.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" }).toUpperCase().replace(",", "");
  };
  const fmtTime = iso => { try { return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }); } catch { return ""; } };

  function renderFront() {
    const i = state.dates.findIndex(d => d.date === state.date);
    $("led").textContent = fmtDay(state.date);
    $("dayPrev").disabled = i < 0 || i >= state.dates.length - 1;
    $("dayNext").disabled = i <= 0;
    $("playAll").disabled = !state.all.length;
    const fan = state.all.slice(0, 7), k = fan.length;
    $("fan").innerHTML = fan.map((it, j) => {
      const a = k > 1 ? -30 + (60 * j) / (k - 1) : 0;
      return `<span class="fan-cd" style="--r:${a.toFixed(1)}deg;--r2:${(a * 1.35).toFixed(1)}deg;z-index:${j}">${coverHTML(it, j + 1)}</span>`;
    }).join("");
    $("windowCap").innerHTML = state.all.length
      ? `<b>${state.all.length}</b> discs today · tap to open the library`
      : (state.date ? "No discs for this day" : "No news yet. The first fetch runs at 8:47 AM.");
    setMarquee();
  }
  function setMarquee() {
    const it = Player.current();
    let text;
    if (it && Player.playing) text = `Now playing · Track ${Player.i + 1} · ${it.title}`;
    else {
      const s = state.status, parts = [`${state.all.length} discs for ${fmtDay(state.date).toLowerCase()}`];
      if (s?.last_run?.finished_at) parts.push(`updated ${fmtTime(s.last_run.finished_at)}`);
      if (s?.next_fetch) parts.push(`next fetch ${fmtTime(s.next_fetch)}`);
      parts.push("pick a disc and press play");
      text = parts.join("  ·  ");
    }
    const m = $("marquee");
    if (m.textContent !== text) m.textContent = text;
  }

  async function selectDate(date) {
    state.date = date;
    $("windowCap").textContent = "Loading the library…";
    try { state.all = date ? await loadDay(date) : []; }
    catch { state.all = []; toast("Couldn't load this day's news."); }
    renderFront();
    if (!$("library").hidden) renderLibrary(true);
  }

  // ------------------------------------------------------------ library
  function renderChips() {
    const counts = { all: state.all.length, saved: state.saved.length };
    CATS.forEach(c => { counts[c.id] = state.all.filter(it => inCat(it, c.id)).length; });
    const chips = [{ id: "all", label: "All" }, ...CATS, { id: "saved", label: "Saved" }]
      .filter(c => c.id === "all" || c.id === "saved" || counts[c.id]);
    if (!chips.some(c => c.id === state.cat)) state.cat = "all";
    $("chips").innerHTML = chips.map(c =>
      `<button class="chip" type="button" data-cat="${c.id}" aria-pressed="${c.id === state.cat}">${esc(c.label)}<b>${counts[c.id]}</b></button>`).join("");
  }

  let geo = { cols: 2, per: 6 };
  function measure() {
    const box = $("racks").getBoundingClientRect();
    const W = box.width - 8, H = box.height - 8, gap = W < 520 ? 10 : 16;
    const byH = (H - 2 * gap) / 3 - 16;
    const target = Math.max(84, Math.min(byH, 200));
    const cols = Math.max(2, Math.floor((W + gap) / (target + gap)));
    const size = Math.max(60, Math.min(byH, (W - (cols - 1) * gap) / cols));
    const r = $("racks").style;
    r.setProperty("--cd", `${Math.floor(size)}px`); r.setProperty("--gap", `${gap}px`);
    return { cols, per: cols * 3 };
  }

  function renderLibrary(resetPos) {
    renderChips();
    state.list = currentList();
    geo = measure();
    const list = state.list, racks = [];
    for (let i = 0; i < list.length; i += geo.per) racks.push(list.slice(i, i + geo.per));
    const playingId = Player.current()?.id;
    $("racks").innerHTML = racks.length ? racks.map((rk, r) => {
      const rows = [0, 1, 2].map(row => rk.slice(row * geo.cols, row * geo.cols + geo.cols));
      return `<div class="rack" aria-label="Rack ${r + 1}">` + rows.map(row => `<div class="shelf">` + row.map(it => {
        const n = list.indexOf(it) + 1;
        return `<button class="slot${it.id === playingId ? " playing" : ""}" type="button" data-n="${n - 1}" aria-label="${esc(`No. ${n}: ${it.title}`)}">${coverHTML(it, n)}</button>`;
      }).join("") + `</div>`).join("") + `</div>`;
    }).join("") : `<p class="empty">${state.cat === "saved" ? "No saved discs yet. Tap the star on a disc to keep it here." : "No discs in this section for this day."}</p>`;
    $("libMeta").textContent = `${fmtDay(state.date)} · ${list.length} discs`;
    const max = Math.max(0, racks.length - 1);
    state.rack = resetPos ? 0 : Math.min(state.rack, max);
    $("racks").scrollLeft = state.rack * $("racks").clientWidth;
    updateRackNo();
  }
  function rackCount() { return Math.max(1, Math.ceil(state.list.length / geo.per)); }
  function updateRackNo() {
    const n = rackCount();
    $("rackNo").textContent = `Rack ${state.rack + 1} of ${n}`;
    $("rackPrev").disabled = state.rack <= 0;
    $("rackNext").disabled = state.rack >= n - 1;
  }
  function goRack(i) {
    state.rack = Math.max(0, Math.min(rackCount() - 1, i));
    $("racks").scrollTo({ left: state.rack * $("racks").clientWidth, behavior: reduceMotion ? "auto" : "smooth" });
    updateRackNo();
  }

  let lastFocus = null;
  function openLibrary() {
    lastFocus = document.activeElement;
    $("library").hidden = false;
    renderLibrary(true);
    $("libClose").focus();
  }
  function closeLibrary() { $("library").hidden = true; $("window").focus(); updateNowbar(); }

  // ------------------------------------------------------------ text for reading
  const clean = s => String(s || "").replace(/https?:\/\/\S+/g, "").replace(/\bAI\b/g, "A.I.").replace(/&/g, " and ").replace(/\s+/g, " ").trim();
  function sentences(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return [];
    const parts = t.replace(/([.!?])\s+(?=[A-Z0-9"“‘(])/g, "$1\u0001").split("\u0001");
    const out = [];
    for (const p of parts) {
      if (p.length <= 220) { out.push(p); continue; }
      let cur = "";
      for (const bit of p.split(/(?<=[,;:])\s+/)) {
        if ((cur + " " + bit).length > 200 && cur) { out.push(cur); cur = bit; } else cur = cur ? cur + " " + bit : bit;
      }
      if (cur) out.push(cur);
    }
    return out;
  }
  function buildLines(it, n) {
    const cat = CAT[it.category] || { label: "News", say: "News" };
    const lines = [{ show: `Track ${n} · ${cat.label}`, say: `Track ${n}. ${cat.say}.` }, { show: it.title, say: clean(it.title) }];
    sentences(it.summary).forEach(s => { if (s.toLowerCase() !== String(it.title).toLowerCase()) lines.push({ show: s, say: clean(s) }); });
    const src = sourceOf(it);
    if (src) lines.push({ show: `From ${src}${it.author ? `, by ${it.author}` : ""}`, say: `From ${clean(src)}.` });
    return lines.filter(l => l.say);
  }

  // ------------------------------------------------------------ voice
  let voices = [];
  const loadVoices = () => { try { voices = speechSynthesis.getVoices(); } catch { voices = []; } };
  if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.addEventListener?.("voiceschanged", loadVoices); }
  function pickVoice() {
    const want = store.get("voice", "");
    return voices.find(v => v.name === want) || voices.find(v => /en[-_]IN/i.test(v.lang)) ||
      voices.find(v => /en[-_]GB/i.test(v.lang)) || voices.find(v => /^en/i.test(v.lang)) || null;
  }

  // ------------------------------------------------------------ player
  const Player = {
    queue: [], i: -1, lines: [], li: 0, playing: false, gen: 0,
    current() { return this.queue[this.i] || null; },
    load(queue, i, autoplay) {
      this.stopSpeech();
      this.queue = queue; this.i = i; this.li = 0;
      const it = this.current(); this.lines = it ? buildLines(it, i + 1) : [];
      renderPlayer();
      if (autoplay) this.play(); else { this.playing = false; syncPlayingUI(); }
    },
    play() {
      if (!this.current()) return;
      if (!("speechSynthesis" in window)) { toast("This browser can't read aloud. The words are on the cover."); this.playing = false; syncPlayingUI(); return; }
      this.playing = true; syncPlayingUI(); this.speak();
    },
    pause() { this.playing = false; this.stopSpeech(); syncPlayingUI(); },
    toggle() { this.playing ? this.pause() : this.play(); },
    stopSpeech() { this.gen++; try { if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel(); } catch {} },
    speak() {
      this.stopSpeech();
      const g = this.gen, v = pickVoice(), rate = store.get("rate", 1);
      const say = () => {
        if (g !== this.gen || !this.playing) return;
        if (this.li >= this.lines.length) return this.next(true);
        highlight();
        const u = new SpeechSynthesisUtterance(this.lines[this.li].say);
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-IN";
        u.rate = rate;
        u.onend = () => { if (g === this.gen) { this.li++; say(); } };
        u.onerror = e => { if (g !== this.gen || e.error === "interrupted" || e.error === "canceled") return; this.li++; say(); };
        speechSynthesis.speak(u);
      };
      say();
    },
    next(auto) {
      if (this.i + 1 < this.queue.length) this.load(this.queue, this.i + 1, auto ? this.playing : true);
      else { this.pause(); this.li = 0; highlight(); toast("That was the last disc in this rack."); }
    },
    prev() {
      if (this.li > 1 || this.i === 0) { this.li = 0; if (this.playing) this.speak(); else highlight(); }
      else this.load(this.queue, this.i - 1, true);
    },
  };

  function renderPlayer() {
    const it = Player.current(); if (!it) return;
    const n = Player.i + 1, { h, p } = palOf(it), cat = CAT[it.category] || { label: "News" };
    $("plMeta").textContent = `Track ${n} of ${Player.queue.length} · ${cat.label} · ${sourceOf(it)}`;
    $("caseCover").innerHTML = coverHTML(it, n);
    const lab = $("discLabel");
    lab.style.setProperty("--bg", p.bg); lab.style.setProperty("--fg", p.fg);
    lab.innerHTML = `<i>AI Pulse</i><span class="flames">${flamesSVG(h + 7, { n: 4, fl: p.fl, ol: p.ol, core: p.core })}</span>`;
    $("lyrics").innerHTML = Player.lines.map((l, i) => `<span data-i="${i}">${esc(l.show)}</span>`).join("");
    $("lyrics").scrollTop = 0;
    const url = safeUrl(it.url);
    $("btnOpen").href = url || "#"; $("btnOpen").hidden = !url;
    syncSave();
    highlight();
    document.querySelectorAll(".slot.playing").forEach(s => s.classList.remove("playing"));
    const slot = document.querySelector(`.slot[data-n="${state.list.indexOf(it)}"]`);
    if (slot && state.list === Player.queue) slot.classList.add("playing");
    setMarquee(); updateNowbar();
  }
  function highlight() {
    const box = $("lyrics"), spans = box.children;
    for (let i = 0; i < spans.length; i++) spans[i].className = i < Player.li ? "done" : i === Player.li && Player.playing ? "now" : "";
    const cur = spans[Player.li];
    if (cur && Player.playing) box.scrollTop = Math.max(0, cur.offsetTop - box.clientHeight * .3);
  }
  function syncPlayingUI() {
    const on = Player.playing;
    $("player").classList.toggle("playing", on);
    for (const b of [$("btnPlay"), $("nbPlay")]) { b.innerHTML = on ? "&#10074;&#10074;" : "&#9654;"; b.setAttribute("aria-label", on ? "Pause" : "Play"); }
    $("nowbar").classList.toggle("playing", on);
    highlight(); setMarquee(); updateNowbar();
  }
  function syncSave() {
    const it = Player.current(), on = !!it?.bookmarked;
    $("btnSave").setAttribute("aria-pressed", String(on));
    $("btnSave").innerHTML = on ? "&#9733;" : "&#9734;";
    $("btnSave").setAttribute("aria-label", on ? "Remove bookmark" : "Bookmark");
  }
  async function toggleSave() {
    const it = Player.current(); if (!it) return;
    const on = !it.bookmarked;
    try {
      const r = await api(`/api/bookmarks/${it.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on }) });
      it.bookmarked = r?.bookmarked ?? on;
      const twin = state.all.find(x => x.id === it.id); if (twin) twin.bookmarked = it.bookmarked;
      syncSave(); toast(it.bookmarked ? "Saved. It stays in Saved for good." : "Removed from Saved.");
      await loadSaved(); if (!$("library").hidden) { const keep = state.rack; renderLibrary(false); state.rack = keep; }
    } catch { toast("Couldn't save that one. Try again."); }
  }

  function openPlayer(queue, i, startOpen) {
    lastFocus = document.activeElement;
    const same = Player.queue === queue && Player.i === i;
    if (!same) Player.load(queue, i, false);
    $("player").hidden = false;
    $("player").classList.toggle("open", !!startOpen || (same && Player.playing));
    $("nowbar").hidden = true;
    renderPlayer();
    if (startOpen && !Player.playing) Player.play();
    $("playerClose").focus();
  }
  function closePlayer() {
    $("player").hidden = true;
    updateNowbar();
    (lastFocus && document.contains(lastFocus) ? lastFocus : $("window")).focus?.();
  }
  function openCase() {
    const pl = $("player");
    if (!pl.classList.contains("open")) { pl.classList.add("open"); Player.play(); }
    else Player.toggle();
  }
  function updateNowbar() {
    const it = Player.current(), show = !!it && $("player").hidden;
    $("nowbar").hidden = !show;
    if (show) $("nbText").textContent = `${Player.i + 1}. ${it.title}`;
  }

  // ------------------------------------------------------------ transcript paper
  function openPaper() {
    const it = Player.current(); if (!it) return;
    const n = Player.i + 1, cat = CAT[it.category] || { label: "News" };
    const when = it.published_at ? new Date(it.published_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "";
    const ex = it.extra || {}, facts = [];
    if (sourceOf(it)) facts.push(["Source", sourceOf(it)]);
    if (it.author) facts.push(["By", it.author]);
    if (when) facts.push(["Published", when]);
    if (it.score) facts.push([SCORE_LABEL[it.source_type] ? SCORE_LABEL[it.source_type][0].toUpperCase() + SCORE_LABEL[it.source_type].slice(1) : "Score", Math.round(it.score).toLocaleString("en-IN")]);
    if (ex.language) facts.push(["Language", ex.language]);
    if (ex.forks) facts.push(["Forks", Number(ex.forks).toLocaleString("en-IN")]);
    if (Array.isArray(ex.topics) && ex.topics.length) facts.push(["Topics", ex.topics.slice(0, 8).join(", ")]);
    const links = [], seen = new Set();
    for (const s of [{ label: "Original", url: it.url }, ...(it.sources || [])]) {
      const u = safeUrl(typeof s === "string" ? s : s.url); if (!u || seen.has(u)) continue; seen.add(u);
      links.push(`<li>${esc(typeof s === "string" ? "Link" : s.label || "Link")}: <a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a></li>`);
    }
    const vids = (it.videos || []).map(v => safeUrl(typeof v === "string" ? v : v.url)).filter(Boolean)
      .map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a></li>`);
    $("paper").innerHTML =
      `<button class="x" id="paperClose" type="button" aria-label="Close the transcript">&#10005;</button>` +
      `<p class="kicker">Track ${n} · ${esc(cat.label)} · ${esc(fmtDay(it.digest_date || state.date))}</p>` +
      `<h3>${esc(it.title)}</h3>` +
      (facts.length ? `<div class="facts">${facts.map(([k, v]) => `<span><b>${esc(k)}:</b> ${esc(v)}</span>`).join("")}</div>` : "") +
      `<p class="body">${esc(it.summary || "No summary came with this one. The sources below have the full story.")}</p>` +
      (ex.why ? `<p class="body"><b>Why it's here:</b> ${esc(ex.why)}</p>` : "") +
      `<h4>Sources</h4><ol>${links.join("") || "<li>No links came with this item.</li>"}</ol>` +
      (vids.length ? `<h4>Videos</h4><ol>${vids.join("")}</ol>` : "") +
      `<span class="stamp">AI Pulse · ${esc(fmtDay(it.digest_date || state.date))}</span>`;
    $("paperWrap").hidden = false;
    $("paperWrap").scrollTop = 0;
    $("paperClose").addEventListener("click", closePaper);
    $("paperClose").focus();
  }
  function closePaper() { $("paperWrap").hidden = true; $("btnTranscript").focus(); }

  // ------------------------------------------------------------ flames on the jukebox
  function paintJukebox() {
    document.querySelector('[data-flames="crest"]').innerHTML =
      flamesSVG(11, { n: 8, w: 300, h: 120, fl: ["#ffd400", "#ff6a00", "#e11d2a"], ol: "#ffd400", core: "#fff3b0" });
    document.querySelector('[data-flames="grille"]').innerHTML =
      flamesSVG(29, { n: 7, w: 300, h: 140, fl: ["#fff3b0", "#ff6a00", "#b3121c"], ol: "#ffd400", core: "#ffd400" });
  }

  // ------------------------------------------------------------ events
  function bind() {
    $("window").addEventListener("click", () => { if (state.all.length || state.saved.length) openLibrary(); else toast("No discs for this day yet."); });
    $("libClose").addEventListener("click", closeLibrary);
    $("chips").addEventListener("click", e => {
      const b = e.target.closest(".chip"); if (!b) return;
      state.cat = b.dataset.cat; store.set("cat", state.cat); renderLibrary(true);
    });
    $("racks").addEventListener("click", e => {
      const s = e.target.closest(".slot"); if (!s) return;
      openPlayer(state.list, +s.dataset.n, false);
    });
    let st;
    $("racks").addEventListener("scroll", () => {
      clearTimeout(st);
      st = setTimeout(() => { state.rack = Math.round($("racks").scrollLeft / Math.max(1, $("racks").clientWidth)); updateRackNo(); }, 80);
    }, { passive: true });
    $("rackPrev").addEventListener("click", () => goRack(state.rack - 1));
    $("rackNext").addEventListener("click", () => goRack(state.rack + 1));

    $("dayPrev").addEventListener("click", () => { const i = state.dates.findIndex(d => d.date === state.date); if (i < state.dates.length - 1) selectDate(state.dates[i + 1].date); });
    $("dayNext").addEventListener("click", () => { const i = state.dates.findIndex(d => d.date === state.date); if (i > 0) selectDate(state.dates[i - 1].date); });
    $("playAll").addEventListener("click", () => { if (state.all.length) openPlayer(state.all, 0, true); });

    $("case").addEventListener("click", openCase);
    $("case").addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCase(); } });
    $("btnPlay").addEventListener("click", () => Player.toggle());
    $("btnNext").addEventListener("click", () => Player.next(false));
    $("btnPrev").addEventListener("click", () => Player.prev());
    $("btnSave").addEventListener("click", toggleSave);
    $("btnTranscript").addEventListener("click", openPaper);
    $("playerClose").addEventListener("click", closePlayer);
    $("paperWrap").addEventListener("click", e => { if (e.target === $("paperWrap")) closePaper(); });

    $("nbOpen").addEventListener("click", () => openPlayer(Player.queue, Player.i, true));
    $("nbPlay").addEventListener("click", () => Player.toggle());
    $("nbNext").addEventListener("click", () => Player.next(false));

    document.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        if (!$("paperWrap").hidden) return closePaper();
        if (!$("player").hidden) return closePlayer();
        if (!$("library").hidden) return closeLibrary();
      }
      if (!$("player").hidden && $("paperWrap").hidden && e.key === " " && e.target === document.body) { e.preventDefault(); Player.toggle(); }
      if (!$("library").hidden && $("player").hidden && (e.key === "ArrowRight" || e.key === "ArrowLeft") && !e.target.closest?.(".chips")) {
        e.preventDefault(); goRack(state.rack + (e.key === "ArrowRight" ? 1 : -1));
      }
    });
    let rt;
    addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (!$("library").hidden) renderLibrary(false); }, 150); });
  }

  // ------------------------------------------------------------ start
  async function start() {
    paintJukebox();
    bind();
    try { state.status = await api("/api/status"); } catch { state.status = null; }
    try { state.dates = await api("/api/dates"); } catch { state.dates = []; }
    loadSaved();
    $("footStatus").textContent = state.status?.last_run?.finished_at ? `Updated ${fmtTime(state.status.last_run.finished_at)} IST` : "";
    await selectDate(state.dates[0]?.date || null);
  }
  start();
})();
