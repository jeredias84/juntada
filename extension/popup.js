const $ = (id) => document.getElementById(id);
const show = (id) => ["noSite", "out", "in"].forEach((s) => ($(s).hidden = s !== id));
let tabId = null;

function msg(text) { $("msg").hidden = !text; $("msg").textContent = text || ""; }
const ask = (m) => new Promise((ok) => chrome.tabs.sendMessage(tabId, m, (r) => { void chrome.runtime.lastError; ok(r); }));

async function refresh() {
  const st = await ask({ type: "status" });
  if (!st) return show("noSite");
  if (!st.room) {
    show("out");
    $("siteLine").textContent = st.hasVideo ? `Estás en ${st.site}. Se encontró el reproductor.` : `Estás en ${st.site}. Poné un capítulo o película para empezar.`;
    return;
  }
  show("in");
  $("room").textContent = st.room;
  $("dot").className = "dot " + (st.status || "connecting");
  $("peers").textContent = st.peers + (st.peers === 1 ? " persona" : " personas");
  $("mineLine").textContent = st.mine ? "Sincronizando este video." : "Esperando a que este video coincida con el de la sala.";
  $("copy").dataset.link = st.invite;
}

async function saveName() {
  const name = $("name").value.trim().slice(0, 24);
  if (!name) { msg("Poné tu nombre para que te reconozcan."); $("name").focus(); return false; }
  await chrome.storage.local.set({ name });
  return true;
}

$("create").onclick = async () => {
  msg("");
  if (!(await saveName())) return;
  const r = await ask({ type: "create" });
  if (r && r.invite) { try { await navigator.clipboard.writeText(r.invite); msg(""); } catch {} }
  refresh();
};
$("joinForm").onsubmit = async (e) => {
  e.preventDefault(); msg("");
  if (!(await saveName())) return;
  const v = $("code").value.trim();
  const m = v.match(/\/r\/([a-z0-9]{3,32})/i) || v.match(/^([a-z0-9]{3,32})$/i);
  if (!m) return msg("Ese código no parece válido. Pegá el link de la sala o su código.");
  await ask({ type: "join", room: m[1].toLowerCase() });
  refresh();
};
$("copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("copy").dataset.link); $("copy").textContent = "¡Copiado!"; setTimeout(() => ($("copy").textContent = "Copiar link de invitación"), 1500); }
  catch { msg($("copy").dataset.link); }
};
$("leave").onclick = async () => { await ask({ type: "leave" }); refresh(); };
$("saveServer").onclick = async () => {
  const v = $("server").value.trim();
  if (v && !/^https?:\/\/[^/]+/.test(v)) return msg("Poné una dirección que empiece con https://");
  await chrome.storage.local.set({ server: v.replace(/\/+$/, "") });
  msg(""); $("saveServer").textContent = "Guardado";
};

(async () => {
  const { name, server } = await chrome.storage.local.get(["name", "server"]);
  $("name").value = name || "";
  $("server").value = server || "";
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab && tab.id;
  await refresh();
  setInterval(refresh, 1500);
})();
