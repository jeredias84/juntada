// Corre dentro de la página de Netflix (no en el mundo aislado de la extensión).
// Netflix se rompe (error M7375) si se cambia video.currentTime a mano: para saltar hay que usar su reproductor.
(() => {
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.source !== "juntada-ext" || e.data.type !== "netflix-seek") return;
    const ms = Math.max(0, Math.round(Number(e.data.seconds) * 1000));
    try {
      const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
      const ids = vp.getAllPlayerSessionIds();
      const player = vp.getVideoPlayerBySessionId(ids[ids.length - 1]);
      player.seek(ms);
    } catch (err) {
      console.warn("[Juntada] No se pudo saltar en Netflix", err);
    }
  });
})();
