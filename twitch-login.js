(() => {
  "use strict";
  const api = "https://rgg-roll-api.golikovbatman43.workers.dev";
  const button = document.getElementById("twitch-login");
  const label = document.getElementById("twitch-login-label");
  const status = document.getElementById("twitch-login-status");
  if (!button || !label || !status) return;
  let popup = null;
  let session = null;

  function setStatus(message) { status.textContent = message; }
  function setUser(user) {
    label.textContent = user ? `${user.nick} · выйти` : "Login with Twitch";
    button.title = user ? `Twitch: ${user.nick} (${user.role}). Нажмите, чтобы выйти.` : "Войти через Twitch";
  }

  async function logout() {
    const token = session;
    session = null;
    setUser(null);
    setStatus("");
    if (!token) return;
    try { await fetch(`${api}/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }); }
    catch { setStatus("Не удалось подтвердить выход на сервере. Сессия на этой странице закрыта."); }
  }

  button.addEventListener("click", () => {
    if (session) { void logout(); return; }
    if (popup && !popup.closed) { popup.focus(); return; }
    setStatus("");
    const target = `${api}/auth/start?origin=${encodeURIComponent(location.origin)}`;
    popup = window.open(target, "rgg-twitch-login", "popup,width=550,height=720");
    if (!popup) setStatus("Разрешите всплывающее окно для входа через Twitch.");
  });

  window.addEventListener("message", async event => {
    if (event.origin !== api || !popup || event.source !== popup || event.data?.type !== "rgg-twitch-ticket") return;
    if (typeof event.data.ticket !== "string") return;
    popup = null;
    button.disabled = true;
    setStatus("Проверяем вход…");
    try {
      const response = await fetch(`${api}/auth/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: event.data.ticket }),
      });
      if (!response.ok) throw new Error("login_failed");
      const data = await response.json();
      if (typeof data.token !== "string" || typeof data.nick !== "string") throw new Error("invalid_response");
      session = data.token;
      setUser(data);
      setStatus("");
    } catch {
      setStatus("Вход не завершился. Попробуйте ещё раз.");
    } finally {
      button.disabled = false;
    }
  });
})();
