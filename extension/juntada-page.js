// Corre en la web de Juntada. Avisa que la extensión está instalada y abre la plataforma cuando
// la sala está viendo algo de Netflix, Prime, etc. y la persona toca "Abrir y sincronizar".
document.documentElement.dataset.juntadaExt = chrome.runtime.getManifest().version;
window.addEventListener("message", (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  const d = e.data;
  if (!d || d.source !== "juntada-page" || d.type !== "open-stream") return;
  if (!juntadaSiteFor(d.url)) return;
  chrome.runtime.sendMessage({ type: "openStream", url: d.url, room: d.room, name: d.name }, (ok) => {
    window.postMessage({ source: "juntada-ext", type: "open-stream-result", ok: !!ok }, location.origin);
  });
});
