// Juntada: lógica del cliente.
// No hay servidor con estado: cada persona guarda una copia del estado de la sala y los cambios
// viajan como mensajes con número de versión (gana el más nuevo). Quien entra pide una foto del estado.
import { connect } from "./transport.js";

const $ = (id) => document.getElementById(id);
const COLORS = ["#ff8a4c", "#ffc861", "#5fd39a", "#6cb6ff", "#c79bff", "#ff7eb3", "#7fe0e0", "#c4e36a"];
const SEEK_JUMP = 1.5;  // segundos de salto que cuentan como "alguien adelantó/retrocedió"
const MAX_DRIFT = 1.5;  // desfase tolerado antes de corregir
const MAX_CHAT = 100;

// ---------- utilidades ----------
const now = () => performance.now();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
function newRoomId() {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(7));
  return [...bytes].map((b) => abc[b % abc.length]).join("");
}
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), 2200);
}
function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const c of children) e.append(c);
  return e;
}

// Interpreta lo que pegó la persona: YouTube o link directo a un video.
export function parseMedia(text) {
  text = (text || "").trim();
  if (!text) return null;
  const yt = text.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([A-Za-z0-9_-]{11})/);
  if (yt) return { type: "youtube", id: yt[1] };
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return { type: "youtube", id: text };
  try {
    const u = new URL(text);
    if (u.protocol === "https:" || (u.protocol === "http:" && isLocal)) return { type: "file", url: u.href, title: decodeURIComponent(u.pathname.split("/").pop() || u.hostname) };
  } catch {}
  return null;
}
const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname); // en desarrollo se aceptan links http
const mediaKey = (m) => (m ? (m.type === "youtube" ? "yt:" + m.id : m.type === "stream" ? "stream:" + m.url : "file:" + m.url) : "");
// "stream": algo que se está viendo en Netflix, Prime, etc. con la extensión de Juntada (cada uno en su cuenta).
const STREAM_HOSTS = /(^|\.)(netflix|primevideo|amazon|disneyplus|paramountplus|directvgo)\.com$/;
const isStreamUrl = (u) => { try { const x = new URL(u); return x.protocol === "https:" && STREAM_HOSTS.test(x.hostname); } catch { return false; } };
const validMedia = (m) => !!m && ((m.type === "youtube" && /^[A-Za-z0-9_-]{11}$/.test(m.id)) || (m.type === "file" && typeof m.url === "string" && (m.url.startsWith("https://") || (isLocal && m.url.startsWith("http://")))) || (m.type === "stream" && typeof m.url === "string" && isStreamUrl(m.url)));

function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// ---------- reproductores ----------
let ytApi = null;
function loadYouTubeApi() {
  if (ytApi) return ytApi;
  ytApi = new Promise((ok) => {
    window.onYouTubeIframeAPIReady = () => ok(window.YT);
    const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; document.head.appendChild(s);
  });
  return ytApi;
}

class YouTubePlayer {
  constructor(events) { this.events = events; this.ready = null; this.player = null; this.currentId = null; }
  async ensure(id) {
    const YT = await loadYouTubeApi();
    if (!this.ready) {
      this.ready = new Promise((ok) => {
        this.player = new YT.Player("yt", {
          videoId: id,
          playerVars: { playsinline: 1, rel: 0, modestbranding: 1, autoplay: 0 },
          events: {
            onReady: () => ok(),
            onStateChange: (e) => {
              const S = YT.PlayerState;
              if (e.data === S.PLAYING) this.events.onPlay();
              else if (e.data === S.PAUSED) this.events.onPause();
              else if (e.data === S.ENDED) this.events.onEnded();
              if (e.data === S.PLAYING) this.events.onTitle(this.player.getVideoData()?.title);
            },
          },
        });
      });
      this.currentId = id;
      await this.ready;
      return;
    }
    await this.ready;
    if (this.currentId !== id) { this.currentId = id; this.player.cueVideoById(id); }
  }
  play() { this.player?.playVideo(); }
  pause() { this.player?.pauseVideo(); }
  seek(t) { this.player?.seekTo(t, true); }
  time() { return this.player?.getCurrentTime?.() || 0; }
  isPlaying() { const s = this.player?.getPlayerState?.(); return s === 1 || s === 3; } // reproduciendo o cargando
  stop() { this.player?.stopVideo?.(); }
}

class FilePlayer {
  constructor(video, events) {
    this.v = video; this.url = null;
    video.addEventListener("play", () => events.onPlay());
    video.addEventListener("pause", () => { if (!video.ended) events.onPause(); });
    video.addEventListener("ended", () => events.onEnded());
    video.addEventListener("error", () => toast("No se pudo cargar ese video. ¿El link es directo a un .mp4/.webm?"));
  }
  async ensure(url) {
    if (this.url === url) return;
    this.url = url; this.v.src = url;
    await new Promise((ok) => {
      const done = () => { this.v.removeEventListener("loadedmetadata", done); this.v.removeEventListener("error", done); ok(); };
      this.v.addEventListener("loadedmetadata", done); this.v.addEventListener("error", done);
    });
  }
  play() { return this.v.play().catch(() => {}); }
  pause() { this.v.pause(); }
  seek(t) { this.v.currentTime = t; }
  time() { return this.v.currentTime || 0; }
  isPlaying() { return !this.v.paused && !this.v.ended; }
  stop() { this.v.pause(); this.v.removeAttribute("src"); this.v.load(); this.url = null; }
}

// ---------- portada ----------
function showHome() {
  $("home").hidden = false;
  $("createRoom").onclick = () => { location.href = "/r/" + newRoomId(); };
  $("joinForm").onsubmit = (e) => {
    e.preventDefault();
    const v = $("joinCode").value.trim();
    const m = v.match(/\/r\/([a-z0-9]{3,32})/i) || v.match(/^([a-z0-9]{3,32})$/i);
    if (m) location.href = "/r/" + m[1].toLowerCase();
    else toast("Ese código no parece válido");
  };
}

// ---------- sala ----------
function showRoom(roomId) {
  $("gate").hidden = false;
  $("gateRoom").textContent = roomId;
  $("gateName").value = localStorage.getItem("juntada:name") || "";
  $("gateName").focus();
  $("gateForm").onsubmit = (e) => {
    e.preventDefault();
    const name = $("gateName").value.trim().slice(0, 24) || "Invitado";
    localStorage.setItem("juntada:name", name);
    $("gate").hidden = true;
    startRoom(roomId, name);
  };
}

async function startRoom(roomId, name) {
  $("room").hidden = false;
  $("roomCode").textContent = roomId;
  document.title = `Sala ${roomId} · Juntada`;

  const me = { id: uid(), name, color: COLORS[Math.floor(Math.random() * COLORS.length)] };

  // Estado compartido (copia local).
  let state = { v: 0, by: "", media: null, playing: false, time: 0, at: now() };
  let queue = { v: 0, by: "", items: [] };
  const chat = new Map(); // id -> mensaje
  let peers = [me];
  let knownPeerIds = null;

  const expected = () => (state.playing ? state.time + (now() - state.at) / 1000 : state.time);
  const newer = (a, b) => a.v > b.v || (a.v === b.v && a.by > b.by);
  const wireState = () => ({ v: state.v, by: state.by, media: state.media, playing: state.playing, pos: expected() });

  // ----- reproductor -----
  let suppressUntil = 0;           // ignoramos eventos del reproductor causados por nosotros
  const suppress = (ms = 900) => (suppressUntil = now() + ms);
  const suppressed = () => now() < suppressUntil;
  let active = null;               // reproductor en uso
  let activeKey = "";

  const events = {
    onPlay: () => { $("tapToSync").hidden = true; if (!suppressed()) localPlay(active.time()); },
    onPause: () => { if (!suppressed()) localPause(active.time()); },
    onEnded: () => handleEnded(),
    onTitle: (t) => { if (t) $("nowTitle").textContent = t; },
  };
  const yt = new YouTubePlayer(events);
  const file = new FilePlayer($("video"), events);

  async function align() {
    const m = state.media;
    $("streamCard").hidden = !(m && m.type === "stream");
    if (m && m.type === "stream") {
      // Se está viendo en una plataforma: acá solo mostramos qué y dónde, y cómo sumarse.
      if (activeKey !== mediaKey(m)) { active?.stop(); active = null; }
      activeKey = mediaKey(m);
      $("empty").hidden = true; $("ytHost").hidden = true; $("video").hidden = true;
      $("nowTitle").textContent = `${m.title || "Video"} (${m.service})`;
      $("streamTitle").textContent = m.title || "un video";
      $("streamService").textContent = m.service;
      renderStreamPos();
      const hasExt = !!document.documentElement.dataset.juntadaExt;
      $("streamOpen").hidden = !hasExt; $("streamNoExt").hidden = hasExt;
      return;
    }
    if (!m) {
      $("empty").hidden = false; $("ytHost").hidden = true; $("video").hidden = true;
      active?.stop(); active = null; activeKey = ""; $("nowTitle").textContent = "nada todavía";
      return;
    }
    const key = mediaKey(m);
    if (key !== activeKey) {
      activeKey = key;
      $("empty").hidden = true;
      const isYt = m.type === "youtube";
      $("ytHost").hidden = !isYt; $("video").hidden = isYt;
      if (isYt) file.stop(); else yt.stop();
      active = isYt ? yt : file;
      $("nowTitle").textContent = m.title || (isYt ? "Video de YouTube" : "Video");
      suppress(3000);
      await active.ensure(isYt ? m.id : m.url);
      if (key !== activeKey) return; // cambió mientras cargaba
    }
    const target = expected();
    suppress();
    if (Math.abs(active.time() - target) > 0.6) active.seek(target);
    if (state.playing && !active.isPlaying()) {
      active.play();
      // Si el navegador bloqueó la reproducción automática, ofrecemos un botón.
      setTimeout(() => { if (state.playing && active && !active.isPlaying()) $("tapToSync").hidden = false; }, 2000);
    } else if (!state.playing && active.isPlaying()) {
      active.pause();
    }
  }

  // ----- cambios locales -----
  function commit(patch) {
    state = { ...state, ...patch, v: state.v + 1, by: me.id, at: now() };
    bus.send("state", wireState());
    align();
  }
  function localPlay(t) {
    if (!state.media) return;
    if (state.playing && Math.abs(t - expected()) < SEEK_JUMP) return;
    commit({ playing: true, time: t });
  }
  function localPause(t) {
    if (!state.media || !state.playing) return;
    commit({ playing: false, time: t });
  }
  function loadMedia(m) { commit({ media: m, playing: true, time: 0 }); }

  function setQueue(items) {
    queue = { v: queue.v + 1, by: me.id, items };
    bus.send("queue", queue);
    renderQueue();
  }
  function playFromQueue(qid) {
    const item = queue.items.find((q) => q.qid === qid);
    if (!item) return;
    setQueue(queue.items.filter((q) => q.qid !== qid));
    const { qid: _q, by: _b, ...m } = item;
    loadMedia(m);
  }
  // Al terminar, solo una persona (la de id más bajo) avanza la lista, para no saltear videos.
  function handleEnded() {
    const leader = peers.map((p) => p.id).sort()[0];
    if (leader !== me.id) return;
    if (queue.items.length) playFromQueue(queue.items[0].qid);
    else if (state.playing) commit({ playing: false, time: active ? active.time() : expected() });
  }

  // Vigilancia: detecta saltos hechos con la barra del reproductor y corrige desfases.
  let lastT = null, lastWall = now(), lastFix = 0;
  setInterval(() => {
    if (!active || !state.media) { lastT = null; return; }
    const t = active.time(), wall = now();
    const playing = active.isPlaying();
    if (lastT !== null && !suppressed()) {
      const drift = t - (lastT + (playing ? (wall - lastWall) / 1000 : 0));
      if (Math.abs(drift) > SEEK_JUMP + 0.5) {
        // La persona movió la barra: avisamos a todos.
        commit({ time: t, playing: state.playing });
      } else if (state.playing && playing && Math.abs(t - expected()) > MAX_DRIFT && wall - lastFix > 3000) {
        lastFix = wall; suppress(); active.seek(expected());
      } else if (!state.playing && !playing && Math.abs(t - state.time) > MAX_DRIFT) {
        suppress(); active.seek(state.time);
      }
    }
    lastT = active.time(); lastWall = now();
  }, 500);

  // ----- conexión -----
  const bus = await connect(roomId, me);
  bus.onStatus((s) => {
    $("status").className = "status " + s;
    $("status").title = s === "online" ? "Conectado" : s === "offline" ? "Sin conexión" : "Conectando…";
    if (s === "online") bus.send("hello", { from: me.id });
  });
  bus.onMessage((type, p) => {
    if (!p || typeof p !== "object") return;
    switch (type) {
      case "hello":
        // Alguien entró: le mandamos lo que sabemos (con un pequeño retraso aleatorio).
        setTimeout(() => bus.send("snapshot", { state: wireState(), queue, chat: [...chat.values()].filter((c) => !c.system).slice(-50) }), Math.random() * 400);
        break;
      case "snapshot":
        if (p.state) acceptState(p.state);
        if (p.queue) acceptQueue(p.queue);
        if (Array.isArray(p.chat)) p.chat.forEach(addChat);
        break;
      case "state": acceptState(p); break;
      case "queue": acceptQueue(p); break;
      case "chat": addChat(p); break;
    }
  });
  bus.onPeers((list) => {
    peers = list.filter((p) => p && p.id);
    if (!peers.some((p) => p.id === me.id)) peers.push(me);
    const ids = new Set(peers.map((p) => p.id));
    if (knownPeerIds) {
      for (const p of peers) if (!knownPeerIds.has(p.id)) systemChat(`${p.name} se sumó`);
      for (const [id, n] of knownPeerIds) if (!ids.has(id)) systemChat(`${n} se fue`);
    }
    knownPeerIds = new Map(peers.map((p) => [p.id, p.name]));
    renderPeople();
  });

  function acceptState(s) {
    if (typeof s.v !== "number" || typeof s.by !== "string") return;
    if (!newer(s, state)) return;
    const media = s.media && validMedia(s.media) ? { type: s.media.type, id: s.media.id, url: s.media.url, title: String(s.media.title || "").slice(0, 200), ...(s.media.type === "stream" ? { service: String(s.media.service || "la plataforma").slice(0, 40) } : {}) } : null;
    state = { v: s.v, by: s.by, media, playing: !!s.playing && !!media, time: Math.max(0, +s.pos || 0), at: now() };
    align();
  }
  function acceptQueue(q) {
    if (typeof q.v !== "number" || !Array.isArray(q.items) || !newer(q, queue)) return;
    queue = { v: q.v, by: String(q.by), items: q.items.filter(validMedia).slice(0, 50) };
    renderQueue();
  }

  // ----- chat -----
  function addChat(m) {
    if (!m || m.system || typeof m.id !== "string" || chat.has(m.id) || typeof m.text !== "string") return;
    chat.set(m.id, { id: m.id, name: String(m.name || "?").slice(0, 24), color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : "#aaaaaa", text: m.text.slice(0, 500), at: +m.at || Date.now() });
    if (chat.size > MAX_CHAT) chat.delete(chat.keys().next().value);
    renderChat();
  }
  function systemChat(text) {
    const id = "sys-" + uid();
    chat.set(id, { id, system: true, text, at: Date.now() });
    renderChat();
  }
  function renderChat() {
    const log = $("chatLog");
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.replaceChildren(...[...chat.values()].sort((a, b) => a.at - b.at).map((m) =>
      m.system ? el("li", { className: "sys", textContent: m.text })
               : el("li", {}, Object.assign(el("span", { className: "who", textContent: m.name }), { style: `color:${m.color}` }), m.text)));
    if (atBottom) log.scrollTop = log.scrollHeight;
  }
  $("chatForm").onsubmit = (e) => {
    e.preventDefault();
    const text = $("chatInput").value.trim().slice(0, 500);
    if (!text) return;
    const m = { id: uid(), name: me.name, color: me.color, text, at: Date.now() };
    addChat(m); bus.send("chat", m);
    $("chatInput").value = "";
  };

  // ----- lista -----
  function renderQueue() {
    $("queueCount").textContent = queue.items.length;
    $("queueEmpty").hidden = queue.items.length > 0;
    $("queueList").replaceChildren(...queue.items.map((q) => {
      const thumb = q.type === "youtube"
        ? el("img", { src: `https://i.ytimg.com/vi/${q.id}/mqdefault.jpg`, alt: "", loading: "lazy" })
        : el("div", { className: "thumb", textContent: "video" });
      const playBtn = el("button", { className: "icon-btn", textContent: "▶ Ver", title: "Ver ahora" });
      playBtn.onclick = () => playFromQueue(q.qid);
      const rmBtn = el("button", { className: "icon-btn", textContent: "Quitar" });
      rmBtn.onclick = () => setQueue(queue.items.filter((x) => x.qid !== q.qid));
      return el("li", { className: "queue-item" }, thumb,
        el("div", {}, el("div", { className: "q-title", textContent: q.title || (q.type === "youtube" ? "Video de YouTube" : "Video") }),
                     el("div", { className: "q-by", textContent: "agregado por " + (q.by || "alguien") })),
        el("div", { className: "q-actions" }, playBtn, rmBtn));
    }));
  }

  // ----- gente -----
  function renderPeople() {
    $("peopleCount").textContent = peers.length;
    $("peopleList").replaceChildren(...peers.map((p) =>
      el("li", {}, Object.assign(el("span", { className: "avatar", textContent: (p.name || "?")[0].toUpperCase() }), { style: `background:${p.color}` }),
         el("span", { textContent: p.name + (p.id === me.id ? " (vos)" : "") + (p.service ? ` (en ${String(p.service).slice(0, 40)}${typeof p.pos === "number" ? (p.paused ? " · en pausa " : " · ▶ ") + fmtTime(p.pos) : ""})` : "") }))));
  }
  $("renameBtn").onclick = () => {
    const n = (prompt("Tu nuevo nombre", me.name) || "").trim().slice(0, 24);
    if (!n) return;
    me.name = n; localStorage.setItem("juntada:name", n);
    bus.setMeta({ ...me });
    renderPeople();
  };

  // ----- controles -----
  function readInput() {
    const m = parseMedia($("mediaInput").value);
    if (!m) { toast("Pegá un link de YouTube o un link https directo a un video"); return null; }
    $("mediaInput").value = "";
    return m;
  }
  $("loadForm").onsubmit = (e) => { e.preventDefault(); const m = readInput(); if (m) loadMedia(m); };
  $("queueBtn").onclick = () => {
    const m = readInput(); if (!m) return;
    setQueue([...queue.items, { ...m, qid: uid(), by: me.name }]);
    toast("Agregado a la lista");
  };
  function renderStreamPos() {
    if (!state.media || state.media.type !== "stream") return;
    $("streamPos").textContent = (state.playing ? "Reproduciendo" : "En pausa") + " · " + fmtTime(expected());
  }
  setInterval(renderStreamPos, 1000);
  $("streamOpen").onclick = () => {
    const m = state.media;
    if (!m || m.type !== "stream") return;
    window.postMessage({ source: "juntada-page", type: "open-stream", room: roomId, url: m.url, name: me.name }, location.origin);
    toast(`Abriendo ${m.service}…`);
  };
  $("tapToSync").onclick = () => { $("tapToSync").hidden = true; suppressUntil = 0; align(); };
  $("shareBtn").onclick = async () => {
    const link = location.origin + "/r/" + roomId;
    try { await navigator.clipboard.writeText(link); toast("Link copiado. ¡Mandáselo a quien quieras!"); }
    catch { prompt("Copiá este link:", link); }
  };
  document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
    document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.tab));
  }));

  renderPeople(); renderQueue();
  systemChat("Entraste a la sala. Compartí el link para que se sumen.");

  // Para pruebas automáticas.
  window.__juntada = { get state() { return { ...state, expected: expected() }; }, get queue() { return queue; }, get peers() { return peers; }, playerTime: () => active?.time() ?? null };
}

// ---------- arranque ----------
const m = location.pathname.match(/^\/r\/([a-z0-9]{3,32})\/?$/i);
if (m) showRoom(m[1].toLowerCase()); else showHome();
