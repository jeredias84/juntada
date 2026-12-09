// Corre dentro de la página de Netflix (no en el mundo aislado de la extensión).
// Netflix se rompe (error M7375) si se cambia video.currentTime a mano, y puede revertir un play/pausa
// hecho directo sobre el <video>: por eso play, pausa y saltos van por su propio reproductor.
(() => {
  function nfPlayer() {
    const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
    const ids = vp.getAllPlayerSessionIds();
    return vp.getVideoPlayerBySessionId(ids[ids.length - 1]);
  }
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.source !== "juntada-ext" || e.data.type !== "netflix-cmd") return;
    try {
      const p = nfPlayer();
      if (e.data.cmd === "seek") p.seek(Math.max(0, Math.round(Number(e.data.seconds) * 1000)));
      else if (e.data.cmd === "play") p.play();
      else if (e.data.cmd === "pause") p.pause();
    } catch (err) {
      console.warn("[Juntada] No se pudo controlar el reproductor de Netflix", err);
    }
  });
})();
