(() => {
  "use strict";
  const canvas = document.getElementById("canvas");
  const wrap = document.getElementById("twitch-login-wrap");
  const button = document.getElementById("twitch-login");
  if (!canvas || !wrap || !button) return;

  const gameAspect = 1000 / 728;
  const buttonWidth = 293;

  function resizeLayout() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const gameWidth = Math.min(width, height * gameAspect);
    const sideGutter = (width - gameWidth) / 2;
    const minimumGutter = Math.min(200, width * 0.25);

    // Keep the original centered game whenever the left margin has room.
    // On narrower screens, move only enough canvas space to the right for the login.
    let reserved = 0;
    if (sideGutter < minimumGutter) {
      const spareWidth = width - gameWidth;
      reserved = minimumGutter <= spareWidth
        ? 2 * minimumGutter - spareWidth
        : minimumGutter;
    }
    reserved = Math.ceil(reserved);

    const canvasWidth = Math.max(1, width - reserved);
    const visibleGameWidth = Math.min(canvasWidth, height * gameAspect);
    const gameLeft = reserved + (canvasWidth - visibleGameWidth) / 2;
    const wrapLeft = Number.parseFloat(getComputedStyle(wrap).left) || 0;
    const available = Math.max(1, Math.floor(gameLeft - wrapLeft - 12));
    const loginWidth = Math.min(buttonWidth, available);
    wrap.style.width = `${loginWidth}px`;
    button.classList.toggle("compact", loginWidth < 170);

    canvas.style.position = "absolute";
    canvas.style.left = `${reserved}px`;
    canvas.style.top = "0";
    canvas.style.width = `${canvasWidth}px`;
    canvas.style.height = `${height}px`;
    const scale = Math.max(1, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(canvasWidth * scale);
    const pixelHeight = Math.round(height * scale);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  }

  resizeLayout();
  window.addEventListener("resize", resizeLayout);
  window.addEventListener("pageshow", resizeLayout);
  document.addEventListener("fullscreenchange", resizeLayout);
  window.visualViewport?.addEventListener("resize", resizeLayout);
})();
