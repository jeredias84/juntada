// Capa de transporte: reenvía mensajes entre quienes están en la sala y lleva la lista de presentes.
// Usa Supabase Realtime si hay configuración (Vercel), o el servidor Socket.IO propio si no.
// Interfaz común: { send(type, payload), onMessage(fn(type, payload)), onPeers(fn(list)), onStatus(fn(s)), setMeta(meta) }

function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error("No se pudo cargar " + src));
    document.head.appendChild(s);
  });
}

async function connectSupabase(cfg, roomId, meta) {
  if (!window.supabase) await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js");
  const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    realtime: { params: { eventsPerSecond: 20 } },
  });
  const handlers = { msg: [], peers: [], status: [] };
  const channel = client.channel("juntada:" + roomId, {
    config: { broadcast: { self: false }, presence: { key: meta.id } },
  });
  channel.on("broadcast", { event: "msg" }, ({ payload }) => {
    if (payload && typeof payload.t === "string") handlers.msg.forEach((f) => f(payload.t, payload.p));
  });
  channel.on("presence", { event: "sync" }, () => {
    const state = channel.presenceState();
    const list = Object.values(state).map((arr) => arr[arr.length - 1]).filter(Boolean);
    handlers.peers.forEach((f) => f(list));
  });
  let current = meta;
  channel.subscribe(async (status) => {
    handlers.status.forEach((f) => f(status === "SUBSCRIBED" ? "online" : status === "CLOSED" ? "offline" : "connecting"));
    if (status === "SUBSCRIBED") await channel.track(current);
  });
  return {
    kind: "supabase",
    send: (t, p) => channel.send({ type: "broadcast", event: "msg", payload: { t, p } }),
    onMessage: (f) => handlers.msg.push(f),
    onPeers: (f) => handlers.peers.push(f),
    onStatus: (f) => handlers.status.push(f),
    setMeta: (m) => { current = m; channel.track(m); },
  };
}

async function connectSocketIO(roomId, meta) {
  if (!window.io) await loadScript("/socket.io/socket.io.js");
  const socket = window.io();
  const handlers = { msg: [], peers: [], status: [] };
  let current = meta;
  socket.on("connect", () => { socket.emit("join", { room: roomId, meta: current }); handlers.status.forEach((f) => f("online")); });
  socket.on("disconnect", () => handlers.status.forEach((f) => f("offline")));
  socket.on("msg", (t, p) => handlers.msg.forEach((f) => f(t, p)));
  socket.on("peers", (list) => handlers.peers.forEach((f) => f(list)));
  return {
    kind: "socketio",
    send: (t, p) => socket.emit("msg", t, p),
    onMessage: (f) => handlers.msg.push(f),
    onPeers: (f) => handlers.peers.push(f),
    onStatus: (f) => handlers.status.push(f),
    setMeta: (m) => { current = m; socket.emit("presence", m); },
  };
}

export async function connect(roomId, meta) {
  const cfg = window.JUNTADA_CONFIG || {};
  if (cfg.supabaseUrl && cfg.supabaseAnonKey) return connectSupabase(cfg, roomId, meta);
  return connectSocketIO(roomId, meta);
}
