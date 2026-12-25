import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.js";

const origin = "https://qabatman43.github.io";
const base = "https://rgg-roll-api.golikovbatman43.workers.dev";

function db() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  sqlite.exec(readFileSync(new URL("./migrations/0001_initial.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("./migrations/0002_roles.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("./migrations/0003_numeric_ids.sql", import.meta.url), "utf8"));
  return {
    sqlite,
    prepare(sql) {
      let params = [];
      const statement = sqlite.prepare(sql);
      return {
        bind(...values) { params = values; return this; },
        async run() { statement.run(...params); return { success: true }; },
        async all() { return { results: statement.all(...params) }; },
        async first() { return statement.get(...params) ?? null; },
      };
    },
  };
}

test("Twitch login creates viewer, preserves assigned role, and uses one-time tickets", async () => {
  const database = db();
  const env = {
    DB: database,
    SITE_ORIGIN: origin,
    TWITCH_CLIENT_ID: "test-client",
    TWITCH_CLIENT_SECRET: "test-secret",
    TWITCH_REDIRECT_URI: `${base}/auth/callback`,
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/token")) return Response.json({ access_token: "test-twitch-token" });
    if (url.endsWith("/validate")) return Response.json({ client_id: "test-client", user_id: "12345", login: "test_nick" });
    throw new Error("Unexpected fetch");
  };
  const send = (path, init = {}) => worker.fetch(new Request(`${base}${path}`, init), env);
  try {
    assert.equal((await send(`/auth/start?origin=${encodeURIComponent("https://evil.example")}`)).status, 400);
    const start = await send(`/auth/start?origin=${encodeURIComponent(origin)}`);
    assert.equal(start.status, 302);
    const authorization = new URL(start.headers.get("Location"));
    assert.equal(authorization.origin, "https://id.twitch.tv");
    assert.equal(authorization.searchParams.get("client_id"), "test-client");
    assert.equal(authorization.searchParams.get("scope"), "");
    const state = authorization.searchParams.get("state");
    const invalid = await send("/auth/callback?state=bad&code=abc");
    assert.equal((await invalid.text()).includes("Не удалось проверить"), true);
    const callback = await send(`/auth/callback?state=${state}&code=abc`);
    const html = await callback.text();
    const ticket = html.match(/ticket:"([0-9a-f]{64})"/)?.[1];
    assert.ok(ticket);
    assert.equal(database.sqlite.prepare("SELECT r.code FROM users u JOIN roles r ON r.id = u.role_id WHERE u.twitch_id = '12345'").get().code, "viewer");
    assert.equal(database.sqlite.prepare("SELECT count(*) AS n FROM user_progress p JOIN users u ON u.id = p.user_id WHERE u.twitch_id = '12345'").get().n, 1);
    const secondCallback = await send(`/auth/callback?state=${state}&code=abc`);
    assert.equal((await secondCallback.text()).includes("устарела"), true);
    const completeInit = { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ ticket }) };
    const complete = await send("/auth/complete", completeInit);
    assert.equal(complete.status, 200);
    const session = await complete.json();
    assert.equal(session.nick, "test_nick");
    assert.equal(session.role, "viewer");
    assert.equal(database.sqlite.prepare("SELECT count(*) AS n FROM user_sessions WHERE token_hash = ?").get(session.token).n, 0);
    assert.equal((await send("/auth/complete", completeInit)).status, 401);
    const authHeaders = { Origin: origin, Authorization: `Bearer ${session.token}` };
    assert.equal((await send("/auth/me", { headers: authHeaders })).status, 200);
    assert.equal((await send("/auth/me", { headers: { Origin: "https://evil.example", Authorization: `Bearer ${session.token}` } })).status, 403);
    assert.equal((await send("/auth/logout", { method: "POST", headers: authHeaders })).status, 200);
    assert.equal((await send("/auth/me", { headers: authHeaders })).status, 401);
    database.sqlite.prepare("UPDATE users SET role_id = (SELECT id FROM roles WHERE code = 'admin') WHERE twitch_id = '12345'").run();
    const restart = await send(`/auth/start?origin=${encodeURIComponent(origin)}`);
    const newState = new URL(restart.headers.get("Location")).searchParams.get("state");
    await send(`/auth/callback?state=${newState}&code=abc`);
    assert.equal(database.sqlite.prepare("SELECT r.code FROM users u JOIN roles r ON r.id = u.role_id WHERE u.twitch_id = '12345'").get().code, "admin");
  } finally {
    globalThis.fetch = originalFetch;
    database.sqlite.close();
  }
});

test("numeric ID migration preserves existing users, roles, and wheel history", () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  sqlite.exec(readFileSync(new URL("./migrations/0001_initial.sql", import.meta.url), "utf8"));
  sqlite.exec("INSERT INTO users (twitch_id, twitch_login, role_code) VALUES ('12345', 'old_nick', 'participant')");
  sqlite.exec("INSERT INTO user_progress (twitch_id, spark_rolls) VALUES ('12345', 301)");
  sqlite.exec("INSERT INTO wheel_progress (twitch_id, mode_code, pity_count) VALUES ('12345', 'standard', 9)");
  sqlite.exec("INSERT INTO wheel_removals (twitch_id, mode_code, removal_no, entry_text, source, counted_for_pity) VALUES ('12345', 'standard', 1, 'test entry', 'roll', 1)");
  sqlite.exec("INSERT INTO global_removals (twitch_id, mode_code, removal_no, entry_text) VALUES ('12345', 'normal', 1, 'test global')");
  sqlite.exec("INSERT INTO role_changes (actor_twitch_id, subject_twitch_id, old_role_code, new_role_code) VALUES ('12345', '12345', 'viewer', 'participant')");
  sqlite.exec(readFileSync(new URL("./migrations/0002_roles.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("./migrations/0003_numeric_ids.sql", import.meta.url), "utf8"));
  assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
  assert.equal(tables.length, 12);
  for (const { name } of tables) {
    const columns = sqlite.prepare(`PRAGMA table_info(${name})`).all();
    assert.equal(columns.find(column => column.name === "id")?.pk, 1, `${name}.id must be the primary key`);
    for (const foreignKey of sqlite.prepare(`PRAGMA foreign_key_list(${name})`).all()) {
      assert.equal(foreignKey.to, "id", `${name}.${foreignKey.from} must reference a numeric ID`);
      assert.equal(columns.find(column => column.name === foreignKey.from)?.type, "INTEGER");
    }
  }
  const user = sqlite.prepare("SELECT u.id, u.twitch_id, r.code AS role FROM users u JOIN roles r ON r.id = u.role_id").get();
  assert.equal(user.twitch_id, "12345");
  assert.equal(user.role, "player");
  assert.equal(sqlite.prepare("SELECT spark_rolls FROM user_progress WHERE user_id = ?").get(user.id).spark_rolls, 301);
  assert.equal(sqlite.prepare("SELECT r.entry_text FROM wheel_removals r JOIN wheel_progress p ON p.id = r.wheel_progress_id WHERE p.user_id = ?").get(user.id).entry_text, "test entry");
  assert.equal(sqlite.prepare("SELECT entry_text FROM global_removals WHERE user_id = ?").get(user.id).entry_text, "test global");
  assert.equal(sqlite.prepare("SELECT c.new_role_id = r.id AS same_role FROM role_changes c JOIN roles r ON r.code = 'player'").get().same_role, 1);
  sqlite.close();
});
