// Juntada (extensión): corre en la pestaña de Netflix, Prime Video, Disney+, Paramount+ o DGO.
// No toca el video ni lo copia: solo usa los controles del reproductor de la propia persona
// (play, pausa y posición) y los sincroniza con la sala de Juntada.
// Usa el mismo protocolo que la web (mensajes hello/snapshot/state/chat con número de versión).
(() => {
  if (window.__juntadaLoaded) return;
  window.__juntadaLoaded = true;
  const SITE = juntadaSiteFor(location.href);
  if (!SITE) return;

  const SEEK_JUMP = 1.5;   // salto que cuenta como "alguien adelantó/retrocedió"
  const MAX_DRIFT = 1.5;   // desfase tolerado antes de corregir
  const COLORS = ["#ff8a4c", "#ffc861", "#5fd39a", "#6cb6ff", "#c79bff", "#ff7eb3", "#7fe0e0", "#c4e36a"];
  const now = () => performance.now();
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
  const fmt = (s) => {
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  };
  function newRoomId() {
    const abc = "abcdefghijkmnpqrstuvwxyz23456789";
    return [...crypto.getRandomValues(new Uint8Array(7))].map((b) => abc[b % abc.length]).join("");
  }
  const send = (msg) => new Promise((ok) => {
    try { chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; ok(r); }); } catch { ok(null); }
  });

  // ---------- encontrar el reproductor ----------
  // Algunas plataformas (Disney+) esconden el <video> dentro de "shadow DOM": lo buscamos también ahí.
  function deepVideos(root, out = []) {
    root.querySelectorAll("video").forEach((v) => out.push(v));
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    for (let n = walker.currentNode; n; n = walker.nextNode()) if (n.shadowRoot) deepVideos(n.shadowRoot, out);
    return out;
  }
  let deepAt = 0, deepCache = [];
  function findVideo() {
    let list = [...document.querySelectorAll("video")];
    if (!list.length) {
      if (now() - deepAt > 2000) { deepAt = now(); deepCache = deepVideos(document); }
      list = deepCache.filter((v) => v.isConnected);
    }
    let best = null, bestArea = 0;
    for (const v of list) {
      const r = v.getBoundingClientRect();
      const area = r.width * r.height;
      if (r.width < 120 || !(v.readyState > 0 || v.duration > 0)) continue;
      if (area > bestArea) { best = v; bestArea = area; }
    }
    return best;
  }

  let video = null;
  const nfCmd = (cmd, seconds) => window.postMessage({ source: "juntada-ext", type: "netflix-cmd", cmd, seconds }, location.origin);
  const player = {
    time: () => (video ? video.currentTime || 0 : 0),
    isPlaying: () => !!video && !video.paused && !video.ended,
    play: () => {
      if (!video) return Promise.resolve(false);
      if (SITE.id === "netflix") {
        nfCmd("play");
        return new Promise((ok) => setTimeout(() => ok(!!video && !video.paused), 1500));
      }
      return video.play().then(() => true, () => false);
    },
    pause: () => { if (!video) return; if (SITE.id === "netflix") nfCmd("pause"); else video.pause(); },
    seek: (t) => {
      if (!video) return;
      if (SITE.id === "netflix") nfCmd("seek", t);
      else video.currentTime = t;
    },
  };

  // Lo que esta pestaña está mirando, en el formato de "media" de Juntada.
  function myTitle() {
    const el = document.querySelector('[data-uia="video-title"], .atvwebplayersdk-title-text, .title-field, [data-testid="title"]');
    let t = (el && el.textContent.trim()) || document.title || "";
    t = t.replace(/\s*[|·-]\s*(Netflix|Prime Video|Disney\+|Paramount\+|DGO|DIRECTV GO)\s*$/i, "").trim();
    return (t && !/^(Netflix|Prime Video|Disney\+|Paramount\+|DGO)$/i.test(t) ? t : SITE.name).slice(0, 200);
  }
  function myMedia() {
    const u = new URL(location.href); u.hash = "";
    return { type: "stream", service: SITE.name, url: u.href.slice(0, 600), title: myTitle() };
  }
  // ¿Estamos en la página de un capítulo/película? (y no en el catálogo, donde a veces se reproducen avances)
  const watchPage = () => SITE.id === "dgo" || !!SITE.key(new URL(location.href));
  const isMine = (m) => !!m && m.type === "stream" && juntadaContentKey(m.url) === juntadaContentKey(location.href);

  // ---------- interfaz dentro de la página ----------
  const host = document.createElement("div");
  host.id = "juntada-ext-host";
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { position: fixed; top: 14px; right: 14px; z-index: 2147483647; font: 14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; color: #f3f0ea; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; max-width: 340px; }
      button { font: inherit; cursor: pointer; border: 0; border-radius: 999px; }
      .pill { background: rgba(20,18,26,.88); color: inherit; padding: 7px 12px; display: flex; align-items: center; gap: 7px; box-shadow: 0 4px 16px rgba(0,0,0,.4); }
      .dot { width: 9px; height: 9px; border-radius: 50%; background: #888; }
      .dot.online { background: #5fd39a; } .dot.connecting { background: #ffc861; } .dot.offline, .dot.error { background: #ff6b6b; }
      .card { background: rgba(20,18,26,.94); border-radius: 14px; padding: 12px; box-shadow: 0 6px 24px rgba(0,0,0,.5); width: 300px; box-sizing: border-box; }
      .card p { margin: 0 0 8px; }
      .row { display: flex; gap: 6px; flex-wrap: wrap; }
      .btn { background: #ff8a4c; color: #1a1220; padding: 6px 12px; font-weight: 600; }
      .btn.ghost { background: rgba(255,255,255,.12); color: inherit; font-weight: 500; }
      .people { margin: 0 0 8px; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 6px; }
      .people li { background: rgba(255,255,255,.08); border-radius: 999px; padding: 2px 9px; font-size: 13px; }
      .log { list-style: none; margin: 0 0 8px; padding: 0; max-height: 180px; overflow-y: auto; font-size: 13px; }
      .log li { margin: 3px 0; word-wrap: break-word; } .log .who { font-weight: 700; margin-right: 5px; } .log .sys { color: #a9a3b5; font-style: italic; }
      form { display: flex; gap: 6px; margin-bottom: 8px; }
      input { flex: 1; min-width: 0; font: inherit; color: inherit; background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.18); border-radius: 999px; padding: 6px 11px; outline: none; }
      .toast { background: rgba(20,18,26,.92); padding: 7px 12px; border-radius: 10px; box-shadow: 0 4px 16px rgba(0,0,0,.4); font-size: 13px; }
      .muted { color: #a9a3b5; font-size: 12px; }
      [hidden] { display: none !important; }
    </style>
    <div class="wrap">
      <button class="pill" id="pill" title="Juntada"><span class="dot" id="dot"></span><span id="pillText">Juntada</span></button>
      <div class="card" id="banner" hidden><p id="bannerText"></p><div class="row" id="bannerActions"></div></div>
      <div class="card" id="panel" hidden>
        <ul class="people" id="people"></ul>
        <ul class="log" id="log"></ul>
        <form id="chatForm"><input id="chatInput" maxlength="500" placeholder="Escribí algo…" autocomplete="off"><button class="btn">Enviar</button></form>
        <div class="row"><button class="btn ghost" id="copyBtn">Copiar link de invitación</button><button class="btn ghost" id="leaveBtn">Salir</button></div>
        <p class="muted" style="margin:8px 0 0">Cada uno mira con su propia cuenta. Juntada solo sincroniza play, pausa y saltos.</p>
      </div>
      <div id="toasts" style="display:flex;flex-direction:column;gap:6px;align-items:flex-end"></div>
    </div>`;
  const $ = (id) => shadow.getElementById(id);
  // Que las teclas que escribimos en el chat no las agarre el reproductor (espacio = pausa, etc.).
  for (const ev of ["keydown", "keyup", "keypress"]) $("chatInput").addEventListener(ev, (e) => e.stopPropagation());
  function mountHost() {
    const parent = document.fullscreenElement && document.fullscreenElement.tagName !== "VIDEO" ? document.fullscreenElement : document.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
  }
  document.addEventListener("fullscreenchange", mountHost);
  function toast(text) {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = text;
    $("toasts").appendChild(t);
    setTimeout(() => t.remove(), 3500);
    while ($("toasts").children.length > 3) $("toasts").firstChild.remove();
  }
  function showBanner(text, actions) {
    $("banner").hidden = false; $("bannerText").textContent = text;
    $("bannerActions").replaceChildren(...actions.map(([label, fn, ghost]) => {
      const b = document.createElement("button");
      b.className = "btn" + (ghost ? " ghost" : ""); b.textContent = label; b.onclick = fn;
      return b;
    }));
  }
  const hideBanner = () => { $("banner").hidden = true; };
  $("pill").onclick = () => { $("panel").hidden = !$("panel").hidden; if (!$("panel").hidden) $("log").scrollTop = 1e9; };

  // ---------- sesión en una sala ----------
  let S = null; // sesión activa

  async function startSession(room, mode) {
    stopSession(false);
    const { name } = await chrome.storage.local.get("name");
    const server = (await send({ type: "getServer" })) || "https://juntada-gray.vercel.app";
    const me = { id: uid(), name: (name || "Invitado").slice(0, 24), color: COLORS[Math.floor(Math.random() * COLORS.length)], service: SITE.name, ext: true };
    S = {
      room, mode, me, server, port: null, status: "connecting",
      state: { v: 0, by: "", media: null, playing: false, time: 0, at: now() },
      peers: [me], known: null, chat: new Map(), claimTimer: 0, prevMatched: false,
    };
    await send({ type: "setTabRoom", info: { room, mode: "join" } });
    mountHost();
    connectPort();
    sysChat("Entraste a la sala " + room + ". Compartí el link para que se sumen.");
    render();
  }

  function stopSession(clearTab = true) {
    if (!S) return;
    const s = S; S = null;
    clearTimeout(s.claimTimer);
    try { s.port && s.port.postMessage({ type: "leave" }); s.port && s.port.disconnect(); } catch {}
    if (clearTab) send({ type: "setTabRoom", info: null });
    hideBanner(); $("panel").hidden = true;
    host.remove();
  }

  function connectPort() {
    const s = S;
    let port;
    try { port = chrome.runtime.connect({ name: "juntada-tab" }); }
    catch { setStatus("error"); toast("La extensión se actualizó: recargá la página."); return; }
    s.port = port;
    port.onMessage.addListener((m) => { if (S === s) onPortMessage(m); });
    port.onDisconnect.addListener(() => {
      if (S !== s || s.port !== port) return;
      s.port = null; setStatus("connecting");
      setTimeout(() => { if (S === s && !s.port) connectPort(); }, 1000);
    });
    port.postMessage({ type: "join", room: s.room, meta: s.me });
  }
  // Cuenta a la sala por dónde va el reproductor de esta pestaña (se ve en la lista de gente de la web).
  let lastReport = "";
  setInterval(() => {
    if (!S || !S.port) return;
    const r = video && isMine(S.state.media) ? { pos: Math.floor(player.time()), paused: !player.isPlaying() } : { pos: null, paused: null };
    const key = r.paused === false ? "playing" : JSON.stringify(r);
    if (key === lastReport && r.paused !== false) return;
    lastReport = key;
    try { S.port.postMessage({ type: "track", meta: { ...S.me, ...r } }); } catch {}
  }, 4000);
  // Mantiene despierto al service worker mientras estemos en una sala.
  setInterval(() => { try { S && S.port && S.port.postMessage({ type: "ping" }); } catch {} }, 20000);

  const bus = (t, p) => { try { S && S.port && S.port.postMessage({ type: "send", t, p }); } catch {} };
  function setStatus(st) { if (S) { S.status = st; render(); } }

  function onPortMessage(m) {
    if (m.type === "status") {
      if (m.status !== "online") console.info("[Juntada] conexión:", m.detail || m.status);
      setStatus(m.status);
      if (m.status === "error") toast(m.error || "No se pudo conectar con Juntada");
      if (m.status === "online") {
        if (S.mode === "create") { S.mode = "join"; if (video && watchPage()) claim(); else S.pendingClaim = true; }
        bus("hello", { from: S.me.id });
        clearTimeout(S.claimTimer);
        // Si en un ratito nadie nos cuenta qué se está viendo, ponemos lo nuestro.
        S.claimTimer = setTimeout(() => { if (S && !S.state.media && video && watchPage()) claim(); }, 1800);
      }
    } else if (m.type === "peers") onPeers(m.list);
    else if (m.type === "msg") onRoomMessage(m.t, m.p);
  }

  // ----- estado compartido (igual que la web) -----
  const expected = () => (S.state.playing ? S.state.time + (now() - S.state.at) / 1000 : S.state.time);
  const newer = (a, b) => a.v > b.v || (a.v === b.v && a.by > b.by);
  const wireState = () => ({ v: S.state.v, by: S.state.by, media: S.state.media, playing: S.state.playing, pos: expected() });
  let suppressUntil = 0;
  const suppress = (ms = SITE.id === "netflix" ? 1800 : 900) => (suppressUntil = now() + ms);
  const suppressed = () => now() < suppressUntil;

  function commit(patch) {
    S.state = { ...S.state, ...patch, v: S.state.v + 1, by: S.me.id, at: now() };
    bus("state", wireState());
    align();
  }
  function claim() {
    if (!S) return;
    commit({ media: myMedia(), playing: player.isPlaying(), time: player.time() });
  }

  function validMedia(m) {
    if (!m || typeof m !== "object") return null;
    if (m.type === "stream" && typeof m.url === "string" && juntadaSiteFor(m.url))
      return { type: "stream", url: m.url.slice(0, 600), service: String(m.service || juntadaSiteFor(m.url).name).slice(0, 40), title: String(m.title || "").slice(0, 200) };
    if (m.type === "youtube" || m.type === "file") return { type: m.type, id: m.id, url: m.url, title: String(m.title || "").slice(0, 200) };
    return null;
  }
  const nameOf = (id) => (S.peers.find((p) => p.id === id) || {}).name || "Alguien";

  function acceptState(s) {
    if (typeof s.v !== "number" || typeof s.by !== "string" || !newer(s, S.state)) return;
    const media = validMedia(s.media);
    const before = S.state, beforePos = expected();
    S.state = { v: s.v, by: s.by, media, playing: !!s.playing && !!media, time: Math.max(0, +s.pos || 0), at: now() };
    if (before.v > 0 && isMine(media) && isMine(before.media)) {
      if (before.playing !== S.state.playing) toast(`${nameOf(s.by)} ${S.state.playing ? "le dio play" : "pausó"}`);
      else if (Math.abs(S.state.time - beforePos) > SEEK_JUMP + 1) toast(`${nameOf(s.by)} saltó a ${fmt(S.state.time)}`);
    }
    align();
  }

  function onRoomMessage(type, p) {
    if (!p || typeof p !== "object") return;
    if (type === "hello") {
      setTimeout(() => S && bus("snapshot", { state: wireState(), chat: [...S.chat.values()].filter((c) => !c.system).slice(-50) }), Math.random() * 400);
    } else if (type === "snapshot") {
      if (p.state) acceptState(p.state);
      if (Array.isArray(p.chat)) p.chat.forEach(addChat);
    } else if (type === "state") acceptState(p);
    else if (type === "chat") { if (addChat(p) && $("panel").hidden) toast(`${p.name}: ${p.text}`); }
  }

  function onPeers(list) {
    S.peers = list.filter((p) => p && p.id);
    if (!S.peers.some((p) => p.id === S.me.id)) S.peers.push(S.me);
    const ids = new Set(S.peers.map((p) => p.id));
    if (S.known) {
      for (const p of S.peers) if (!S.known.has(p.id)) { sysChat(`${p.name} se sumó`); toast(`${p.name} se sumó`); }
      for (const [id, n] of S.known) if (!ids.has(id)) sysChat(`${n} se fue`);
    }
    S.known = new Map(S.peers.map((p) => [p.id, p.name]));
    render();
  }

  // ----- aplicar el estado de la sala a este reproductor -----
  function align() {
    if (!S) return;
    const m = S.state.media;
    render();
    if (!m) { hideBanner(); return; }
    if (!isMine(m)) {
      if (m.type === "stream") {
        showBanner(`La sala está viendo «${m.title || m.service}» en ${m.service}.`, [
          ["Ir a ese video", () => { location.href = m.url; }],
          ["Poner el mío para todos", () => { hideBanner(); claim(); }, true],
        ]);
      } else {
        showBanner("La sala está viendo un video en la web de Juntada.", [["Poner este para todos", () => { hideBanner(); claim(); }]]);
      }
      return;
    }
    hideBanner();
    if (!video) return;
    const target = expected();
    if (Math.abs(player.time() - target) > 0.6) { suppress(); player.seek(target); }
    if (S.state.playing && !player.isPlaying()) {
      suppress();
      player.play().then((ok) => {
        if (!ok && S && S.state.playing) showBanner("Tu navegador frenó la reproducción automática.", [["▶ Tocá para sincronizarte", () => { hideBanner(); suppressUntil = 0; align(); }]]);
      });
    } else if (!S.state.playing && player.isPlaying()) { suppress(); player.pause(); }
  }

  function localPlay(t) {
    if (!S || !isMine(S.state.media)) return;
    if (S.state.playing && Math.abs(t - expected()) < SEEK_JUMP) return;
    commit({ playing: true, time: t });
  }
  function localPause(t) {
    if (!S || !isMine(S.state.media) || !S.state.playing) return;
    commit({ playing: false, time: t });
  }

  function bindVideo(v) {
    if (v.__juntadaBound) return;
    v.__juntadaBound = true;
    v.addEventListener("play", () => { if (v === video && !suppressed()) localPlay(v.currentTime); });
    v.addEventListener("pause", () => { if (v === video && !suppressed() && !v.ended) localPause(v.currentTime); });
  }

  // Vigilancia: encuentra el video, detecta saltos con la barra y corrige desfases.
  let lastT = null, lastWall = now(), lastFix = 0, lastKey = juntadaContentKey(location.href);
  setInterval(() => {
    const v = findVideo();
    if (v !== video) {
      video = v; lastT = null;
      if (v) { bindVideo(v); if (S) setTimeout(align, 300); }
    }
    if (!S) return;

    // ¿Cambió el capítulo/película en esta pestaña (por ejemplo, "siguiente episodio")?
    const key = juntadaContentKey(location.href);
    if (key !== lastKey) {
      const oldKey = lastKey;
      lastKey = key;
      S.prevMatched = !!S.state.media && S.state.media.type === "stream" && juntadaContentKey(S.state.media.url) === oldKey;
      align();
    }
    if (S.pendingClaim && video && watchPage()) { S.pendingClaim = false; if (!isMine(S.state.media)) claim(); return; }
    if (S.prevMatched && video && watchPage() && !isMine(S.state.media)) { S.prevMatched = false; claim(); return; }
    if (S.prevMatched && isMine(S.state.media)) S.prevMatched = false;

    if (!video || !isMine(S.state.media)) { lastT = null; return; }
    // Netflix muestra el título solo con los controles visibles: lo completamos cuando aparece.
    if (S.state.media.title === SITE.name && myTitle() !== SITE.name && !suppressed()) commit({ media: myMedia(), time: expected() });
    const t = player.time(), wall = now(), playing = player.isPlaying();
    if (lastT !== null && !suppressed()) {
      const drift = t - (lastT + (playing ? (wall - lastWall) / 1000 : 0));
      if (Math.abs(drift) > SEEK_JUMP + 0.5) commit({ time: t, playing: S.state.playing });
      else if (S.state.playing && playing && Math.abs(t - expected()) > MAX_DRIFT && wall - lastFix > 3000) { lastFix = wall; suppress(); player.seek(expected()); }
      else if (!S.state.playing && !playing && Math.abs(t - S.state.time) > MAX_DRIFT) { suppress(); player.seek(S.state.time); }
      else if (S.state.playing && !playing && !video.seeking && video.readyState >= 3 && wall - lastFix > 3000) { lastFix = wall; align(); }
      else if (!S.state.playing && playing && wall - lastFix > 3000) { lastFix = wall; align(); }
    }
    lastT = player.time(); lastWall = now();
  }, 500);

  // ----- chat -----
  function addChat(m) {
    if (!S || !m || m.system || typeof m.id !== "string" || S.chat.has(m.id) || typeof m.text !== "string") return false;
    S.chat.set(m.id, { id: m.id, name: String(m.name || "?").slice(0, 24), color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : "#aaaaaa", text: m.text.slice(0, 500), at: +m.at || Date.now() });
    if (S.chat.size > 100) S.chat.delete(S.chat.keys().next().value);
    renderChat();
    return true;
  }
  function sysChat(text) { const id = "sys-" + uid(); S.chat.set(id, { id, system: true, text, at: Date.now() }); renderChat(); }
  function renderChat() {
    if (!S) return;
    const log = $("log");
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.replaceChildren(...[...S.chat.values()].sort((a, b) => a.at - b.at).map((m) => {
      const li = document.createElement("li");
      if (m.system) { li.className = "sys"; li.textContent = m.text; return li; }
      const who = document.createElement("span"); who.className = "who"; who.style.color = m.color; who.textContent = m.name;
      li.append(who, m.text); return li;
    }));
    if (atBottom) log.scrollTop = log.scrollHeight;
  }
  $("chatForm").onsubmit = (e) => {
    e.preventDefault();
    const text = $("chatInput").value.trim().slice(0, 500);
    if (!text || !S) return;
    const m = { id: uid(), name: S.me.name, color: S.me.color, text, at: Date.now() };
    addChat(m); bus("chat", m); $("chatInput").value = "";
  };
  const inviteLink = () => S.server + "/r/" + S.room;
  $("copyBtn").onclick = async () => {
    try { await navigator.clipboard.writeText(inviteLink()); toast("Link copiado. ¡Mandáselo a quien quieras!"); }
    catch { toast(inviteLink()); }
  };
  $("leaveBtn").onclick = () => stopSession();

  function render() {
    if (!S) return;
    $("dot").className = "dot " + S.status;
    $("pillText").textContent = `Juntada · ${S.room} · ${S.peers.length} ${S.peers.length === 1 ? "persona" : "personas"}`;
    $("people").replaceChildren(...S.peers.map((p) => {
      const li = document.createElement("li");
      li.textContent = p.name + (p.id === S.me.id ? " (vos)" : "") + (p.service ? "" : " (en la web)");
      return li;
    }));
  }

  // ---------- popup de la extensión ----------
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (!msg) return;
    if (msg.type === "status") {
      reply({ site: SITE.name, hasVideo: !!video, room: S && S.room, status: S && S.status, peers: S ? S.peers.length : 0, invite: S ? inviteLink() : null, mine: S ? isMine(S.state.media) : false });
    } else if (msg.type === "create") { startSession(newRoomId(), "create").then(() => reply({ room: S.room, invite: inviteLink() })); return true; }
    else if (msg.type === "join" && /^[a-z0-9]{3,32}$/.test(msg.room || "")) { startSession(msg.room, "join").then(() => reply({ room: S.room, invite: inviteLink() })); return true; }
    else if (msg.type === "leave") { stopSession(); reply(true); }
  });

  // Si esta pestaña ya estaba en una sala (recarga, cambio de capítulo o abierta desde la web), volver a entrar.
  send({ type: "getTabRoom" }).then((info) => { if (info && info.room && !S) startSession(info.room, info.mode || "join"); });

  // Para pruebas automáticas.
  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.source === "juntada-test" && e.data.type === "dump")
      window.postMessage({ source: "juntada-ext", type: "dump", state: S ? { ...S.state, media: S.state.media, expected: expected(), status: S.status, peers: S.peers.length } : null }, location.origin);
  });
})();
