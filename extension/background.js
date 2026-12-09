// Juntada (extensión): service worker.
// Solo hace de "cable": mantiene la conexión en tiempo real con la sala (Supabase Realtime, el mismo canal
// que usa la web de Juntada) y pasa mensajes entre ese canal y la pestaña de la plataforma.
// La lógica de sincronización vive en content.js, dentro de cada pestaña.
importScripts("vendor/supabase.js", "sites.js");

const DEFAULT_SERVER = "https://juntada-gray.vercel.app";

async function getServer() {
  const { server } = await chrome.storage.local.get("server");
  return (server || DEFAULT_SERVER).replace(/\/+$/, "");
}

// Lee la configuración pública (URL y clave anon de Supabase) que publica la web de Juntada.
async function getConfig() {
  const server = await getServer();
  try {
    const res = await fetch(server + "/config.js", { cache: "no-store" });
    const text = await res.text();
    const json = text.match(/JUNTADA_CONFIG\s*=\s*(\{[\s\S]*?\})\s*;?\s*$/);
    const cfg = JSON.parse(json[1]);
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) throw new Error("config incompleta");
    await chrome.storage.local.set({ cachedConfig: { server, cfg } });
    return { server, cfg };
  } catch (e) {
    const { cachedConfig } = await chrome.storage.local.get("cachedConfig");
    if (cachedConfig && cachedConfig.server === server) return cachedConfig;
    throw new Error("No se pudo leer la configuración de " + server);
  }
}

// ---------- qué sala tiene cada pestaña (sobrevive recargas y navegación dentro de la pestaña) ----------
const tabKey = (tabId) => "tab:" + tabId;
async function getTabRoom(tabId) { return (await chrome.storage.session.get(tabKey(tabId)))[tabKey(tabId)] || null; }
async function setTabRoom(tabId, info) {
  if (info) await chrome.storage.session.set({ [tabKey(tabId)]: info });
  else await chrome.storage.session.remove(tabKey(tabId));
}
chrome.tabs.onRemoved.addListener((tabId) => setTabRoom(tabId, null));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    switch (msg && msg.type) {
      case "getTabRoom": return reply(await getTabRoom(sender.tab.id));
      case "setTabRoom": await setTabRoom(sender.tab.id, msg.info || null); return reply(true);
      case "getServer": return reply(await getServer());
      // Desde la web de Juntada: "abrir este video de la plataforma y unirme a la sala".
      case "openStream": {
        const url = String(msg.url || "");
        const room = String(msg.room || "").toLowerCase();
        if (!juntadaSiteFor(url) || !/^[a-z0-9]{3,32}$/.test(room)) return reply(false);
        const name = String(msg.name || "").slice(0, 24);
        if (name) await chrome.storage.local.set({ name });
        const tab = await chrome.tabs.create({ url, index: sender.tab ? sender.tab.index + 1 : undefined });
        await setTabRoom(tab.id, { room, mode: "join" });
        return reply(true);
      }
      default: return reply(null);
    }
  })();
  return true; // respuesta asíncrona
});

// ---------- conexión de cada pestaña con su sala ----------
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "juntada-tab" || !port.sender.tab) return;
  let client = null, channel = null, meta = null, closed = false;
  const post = (m) => { if (!closed) try { port.postMessage(m); } catch {} };

  async function join(room, m) {
    await leave();
    meta = m;
    let cfg;
    try { ({ cfg } = await getConfig()); }
    catch (e) { post({ type: "status", status: "error", error: e.message }); return; }
    // Un cliente por pestaña: supabase-js reutiliza canales con el mismo nombre y queremos que
    // dos pestañas en la misma sala cuenten como dos personas.
    client = supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 20 } },
    });
    channel = client.channel("juntada:" + room, { config: { broadcast: { self: false }, presence: { key: meta.id } } });
    channel.on("broadcast", { event: "msg" }, ({ payload }) => {
      if (payload && typeof payload.t === "string") post({ type: "msg", t: payload.t, p: payload.p });
    });
    channel.on("presence", { event: "sync" }, () => {
      const state = channel.presenceState();
      post({ type: "peers", list: Object.values(state).map((arr) => arr[arr.length - 1]).filter(Boolean) });
    });
    const ch = channel;
    ch.subscribe(async (status, err) => {
      if (ch !== channel) return;
      post({ type: "status", status: status === "SUBSCRIBED" ? "online" : status === "CLOSED" ? "offline" : "connecting", detail: status + (err ? ": " + (err.message || err) : "") });
      if (status === "SUBSCRIBED") await ch.track(meta);
      // Si el canal se cae (corte de red, error del servidor), volvemos a entrar solos.
      else if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        setTimeout(() => { if (ch === channel && !closed) join(room, meta); }, 2000 + Math.random() * 2000);
      }
    });
  }

  async function leave() {
    const c = client, ch = channel;
    client = channel = null;
    if (ch) try { await ch.unsubscribe(); } catch {}
    if (c) try { c.removeAllChannels(); c.realtime.disconnect(); } catch {}
  }

  port.onMessage.addListener((m) => {
    if (!m) return;
    if (m.type === "join") join(m.room, m.meta);
    else if (m.type === "send" && channel) channel.send({ type: "broadcast", event: "msg", payload: { t: m.t, p: m.p } });
    else if (m.type === "track" && channel) { meta = m.meta; channel.track(meta); }
    else if (m.type === "leave") leave();
    // "ping" solo mantiene despierto al service worker.
  });
  port.onDisconnect.addListener(() => { closed = true; leave(); });
});
