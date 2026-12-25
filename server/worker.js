const TWITCH_AUTHORIZE = "https://id.twitch.tv/oauth2/authorize";
const TWITCH_TOKEN = "https://id.twitch.tv/oauth2/token";
const TWITCH_VALIDATE = "https://id.twitch.tv/oauth2/validate";
const STATE_SECONDS = 300;
const TICKET_SECONDS = 60;
const SESSION_SECONDS = 12 * 60 * 60;

function randomHex(bytes = 32) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function headers(extra = {}) {
  return {
    "Cache-Control": "no-store, private",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    ...extra,
  };
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: headers({ "Content-Type": "application/json; charset=utf-8", ...extra }),
  });
}

function cors(env, request) {
  return request.headers.get("Origin") === env.SITE_ORIGIN
    ? { "Access-Control-Allow-Origin": env.SITE_ORIGIN, "Vary": "Origin" }
    : null;
}

function browserPage(title, message, origin = null, ticket = null) {
  const nonce = randomHex(16);
  const script = origin && ticket
    ? `<script nonce="${nonce}">window.opener?.postMessage({type:"rgg-twitch-ticket",ticket:${JSON.stringify(ticket)}},${JSON.stringify(origin)});window.close();</script>`
    : "";
  const body = `<!doctype html><html lang="ru"><meta charset="utf-8"><title>${title}</title><body style="font:16px sans-serif;padding:24px">${message}${script}</body></html>`;
  return new Response(body, {
    headers: headers({
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    }),
  });
}

async function start(request, env) {
  const url = new URL(request.url);
  if (url.searchParams.get("origin") !== env.SITE_ORIGIN) return json({ error: "invalid_origin" }, 400);
  const now = Math.floor(Date.now() / 1000);
  const state = randomHex();
  await env.DB.prepare("DELETE FROM oauth_attempts WHERE expires_at < ?").bind(now).run();
  await env.DB.prepare("INSERT INTO oauth_attempts (state_hash, return_origin, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256(state), env.SITE_ORIGIN, now + STATE_SECONDS).run();
  const target = new URL(TWITCH_AUTHORIZE);
  target.searchParams.set("response_type", "code");
  target.searchParams.set("client_id", env.TWITCH_CLIENT_ID);
  target.searchParams.set("redirect_uri", env.TWITCH_REDIRECT_URI);
  target.searchParams.set("scope", "");
  target.searchParams.set("state", state);
  return new Response(null, { status: 302, headers: headers({ Location: target.toString() }) });
}

async function callback(request, env) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  if (!state || !/^[0-9a-f]{64}$/.test(state)) return browserPage("Ошибка входа", "Не удалось проверить вход через Twitch.");
  const consumed = await env.DB.prepare("DELETE FROM oauth_attempts WHERE state_hash = ? AND expires_at >= ? RETURNING return_origin")
    .bind(await sha256(state), Math.floor(Date.now() / 1000)).all();
  const origin = consumed.results?.[0]?.return_origin;
  if (origin !== env.SITE_ORIGIN) return browserPage("Ошибка входа", "Ссылка входа устарела. Попробуйте снова.");
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.has("error")) return browserPage("Вход отменён", "Вход через Twitch не завершён. Закройте это окно.");

  const form = new URLSearchParams({
    client_id: env.TWITCH_CLIENT_ID,
    client_secret: env.TWITCH_CLIENT_SECRET,
    code,
    grant_type: "authorization_code",
    redirect_uri: env.TWITCH_REDIRECT_URI,
  });
  const tokenResponse = await fetch(TWITCH_TOKEN, { method: "POST", body: form, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  if (!tokenResponse.ok) return browserPage("Ошибка входа", "Twitch не подтвердил вход. Попробуйте снова.");
  const token = await tokenResponse.json();
  if (typeof token.access_token !== "string") return browserPage("Ошибка входа", "Twitch не подтвердил вход. Попробуйте снова.");
  const validateResponse = await fetch(TWITCH_VALIDATE, { headers: { Authorization: `OAuth ${token.access_token}` } });
  if (!validateResponse.ok) return browserPage("Ошибка входа", "Не удалось проверить аккаунт Twitch.");
  const identity = await validateResponse.json();
  if (identity.client_id !== env.TWITCH_CLIENT_ID || !/^[0-9]+$/.test(identity.user_id || "") || !/^[a-zA-Z0-9_]{3,25}$/.test(identity.login || "")) {
    return browserPage("Ошибка входа", "Не удалось проверить аккаунт Twitch.");
  }
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("INSERT INTO users (twitch_id, twitch_login, role_id, created_at, last_login_at) VALUES (?, ?, (SELECT id FROM roles WHERE code = 'viewer'), ?, ?) ON CONFLICT(twitch_id) DO UPDATE SET twitch_login = excluded.twitch_login, last_login_at = excluded.last_login_at")
    .bind(identity.user_id, identity.login, now, now).run();
  await env.DB.prepare("INSERT OR IGNORE INTO user_progress (user_id) VALUES ((SELECT id FROM users WHERE twitch_id = ?))").bind(identity.user_id).run();
  const ticket = randomHex();
  await env.DB.prepare("DELETE FROM login_tickets WHERE expires_at < ?").bind(now).run();
  await env.DB.prepare("INSERT INTO login_tickets (ticket_hash, user_id, return_origin, expires_at) VALUES (?, (SELECT id FROM users WHERE twitch_id = ?), ?, ?)")
    .bind(await sha256(ticket), identity.user_id, origin, now + TICKET_SECONDS).run();
  return browserPage("Вход выполнен", "Вход выполнен. Это окно можно закрыть.", origin, ticket);
}

async function complete(request, env, allow) {
  if (!allow) return json({ error: "invalid_origin" }, 403);
  if ((request.headers.get("Content-Type") || "").split(";")[0] !== "application/json") return json({ error: "invalid_request" }, 415, allow);
  if (Number(request.headers.get("Content-Length") || 0) > 1024) return json({ error: "invalid_request" }, 413, allow);
  let body;
  try { body = await request.json(); } catch { return json({ error: "invalid_request" }, 400, allow); }
  if (!body || typeof body.ticket !== "string" || !/^[0-9a-f]{64}$/.test(body.ticket)) return json({ error: "invalid_ticket" }, 400, allow);
  const now = Math.floor(Date.now() / 1000);
  const consumed = await env.DB.prepare("DELETE FROM login_tickets WHERE ticket_hash = ? AND return_origin = ? AND expires_at >= ? RETURNING user_id")
    .bind(await sha256(body.ticket), env.SITE_ORIGIN, now).all();
  const userId = consumed.results?.[0]?.user_id;
  if (!userId) return json({ error: "invalid_ticket" }, 401, allow);
  const user = await env.DB.prepare("SELECT u.twitch_login, r.code AS role_code FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?").bind(userId).first();
  if (!user) return json({ error: "invalid_user" }, 401, allow);
  const session = randomHex();
  await env.DB.prepare("DELETE FROM user_sessions WHERE expires_at < ?").bind(now).run();
  await env.DB.prepare("INSERT INTO user_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(session), userId, now, now + SESSION_SECONDS).run();
  return json({ token: session, nick: user.twitch_login, role: user.role_code, expires_at: now + SESSION_SECONDS }, 200, allow);
}

async function sessionUser(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  if (!/^Bearer [0-9a-f]{64}$/.test(authorization)) return null;
  const hash = await sha256(authorization.slice(7));
  return env.DB.prepare("SELECT s.token_hash, u.twitch_id, u.twitch_login, r.code AS role_code FROM user_sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id WHERE s.token_hash = ? AND s.expires_at >= ? AND s.revoked_at IS NULL")
    .bind(hash, Math.floor(Date.now() / 1000)).first();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const allow = cors(env, request);
    if (request.method === "OPTIONS" && ["/auth/complete", "/auth/me", "/auth/logout"].includes(url.pathname)) {
      return new Response(null, { status: 204, headers: headers({ ...allow, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Max-Age": "600" }) });
    }
    if (!env.DB || !env.SITE_ORIGIN || !env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET || !env.TWITCH_REDIRECT_URI) {
      return json({ error: "auth_not_configured" }, 503, allow || {});
    }
    try {
      if (request.method === "GET" && url.pathname === "/auth/start") return start(request, env);
      if (request.method === "GET" && url.pathname === "/auth/callback") return callback(request, env);
      if (request.method === "POST" && url.pathname === "/auth/complete") return complete(request, env, allow);
      if (request.method === "GET" && url.pathname === "/auth/me") {
        if (!allow) return json({ error: "invalid_origin" }, 403);
        const user = await sessionUser(request, env);
        return user ? json({ nick: user.twitch_login, role: user.role_code }, 200, allow) : json({ error: "unauthorized" }, 401, allow);
      }
      if (request.method === "POST" && url.pathname === "/auth/logout") {
        if (!allow) return json({ error: "invalid_origin" }, 403);
        const user = await sessionUser(request, env);
        if (!user) return json({ error: "unauthorized" }, 401, allow);
        await env.DB.prepare("UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ?")
          .bind(Math.floor(Date.now() / 1000), user.token_hash).run();
        return json({ ok: true }, 200, allow);
      }
      return json({ error: "not_found" }, 404, allow || {});
    } catch (error) {
      console.error("Authentication request failed", error);
      return json({ error: "server_error" }, 500, allow || {});
    }
  },
};
