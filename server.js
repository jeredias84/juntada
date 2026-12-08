// Juntada, servidor opcional (desarrollo local o hosting tipo Render/Railway).
// Sirve los archivos de /public y reenvía mensajes entre quienes están en la misma sala.
// En Vercel no se usa: ahí el reenvío lo hace Supabase Realtime (ver public/config.js).
const http = require("http");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, "public");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("No encontrado"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/health") { res.writeHead(200); return res.end("ok"); }
  if (p === "/" || p.startsWith("/r/")) return sendFile(res, path.join(PUBLIC, "index.html"));
  if (p === "/config.js" && !fs.existsSync(path.join(PUBLIC, "config.js"))) {
    res.writeHead(200, { "Content-Type": MIME[".js"] });
    return res.end("window.JUNTADA_CONFIG = {};");
  }
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  sendFile(res, file);
});

const io = new Server(server, { maxHttpBufferSize: 2e5 });
const presence = new Map(); // roomId -> Map<socketId, meta>

function peers(roomId) {
  return [...(presence.get(roomId) || new Map()).values()];
}

io.on("connection", (socket) => {
  let roomId = null;

  socket.on("join", ({ room, meta } = {}) => {
    if (roomId || typeof room !== "string" || !/^[a-z0-9]{3,32}$/.test(room)) return;
    roomId = room;
    if (!presence.has(roomId)) presence.set(roomId, new Map());
    presence.get(roomId).set(socket.id, sanitizeMeta(meta));
    socket.join(roomId);
    io.to(roomId).emit("peers", peers(roomId));
  });

  socket.on("presence", (meta) => {
    const m = roomId && presence.get(roomId);
    if (!m) return;
    m.set(socket.id, sanitizeMeta(meta));
    io.to(roomId).emit("peers", peers(roomId));
  });

  // Reenvía a los demás de la sala (no al emisor).
  socket.on("msg", (type, payload) => {
    if (!roomId || typeof type !== "string" || type.length > 32) return;
    socket.to(roomId).emit("msg", type, payload);
  });

  socket.on("disconnect", () => {
    const m = roomId && presence.get(roomId);
    if (!m) return;
    m.delete(socket.id);
    if (m.size === 0) presence.delete(roomId);
    else io.to(roomId).emit("peers", peers(roomId));
  });
});

function sanitizeMeta(meta) {
  meta = meta && typeof meta === "object" ? meta : {};
  return {
    id: String(meta.id || "").slice(0, 40),
    name: String(meta.name || "Invitado").slice(0, 24),
    color: /^#[0-9a-f]{6}$/i.test(meta.color) ? meta.color : "#888888",
  };
}

server.listen(PORT, () => console.log(`Juntada en http://localhost:${PORT}`));
