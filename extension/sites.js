// Plataformas que entiende la extensión. Se comparte entre content scripts, popup y background.
// "key" decide si dos links son "el mismo video" (mismo capítulo/película).
var JUNTADA_SITES = [
  { id: "netflix", name: "Netflix", host: /(^|\.)netflix\.com$/, key: (u) => (u.pathname.match(/\/watch\/(\d+)/) || [])[1] },
  { id: "prime", name: "Prime Video", host: /(^|\.)(primevideo|amazon)\.com$/,
    key: (u) => (u.pathname.match(/\/(?:detail|dp)\/([A-Za-z0-9]+)/) || [])[1] || u.searchParams.get("gti") },
  { id: "disney", name: "Disney+", host: /(^|\.)disneyplus\.com$/, key: (u) => (u.pathname.match(/\/(?:video|play)\/([\w-]+)/) || [])[1] },
  { id: "paramount", name: "Paramount+", host: /(^|\.)paramountplus\.com$/, key: (u) => (u.pathname.match(/\/video\/([\w-]+)/) || [])[1] },
  { id: "dgo", name: "DGO", host: /(^|\.)directvgo\.com$/, key: () => null },
];

function juntadaSiteFor(href) {
  try {
    const u = new URL(href);
    if (u.protocol !== "https:") return null;
    return JUNTADA_SITES.find((s) => s.host.test(u.hostname)) || null;
  } catch { return null; }
}

// Identificador del contenido: plataforma + id del video (o, si no lo reconocemos, la ruta sin parámetros).
function juntadaContentKey(href) {
  const site = juntadaSiteFor(href);
  if (!site) return "";
  const u = new URL(href);
  const k = site.key(u) || u.pathname.replace(/\/ref=.*$/, "").replace(/\/+$/, "");
  return site.id + ":" + k;
}
