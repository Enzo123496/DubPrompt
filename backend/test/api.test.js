import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { signToken } from "../src/auth.js";

// Les tests ne doivent dépendre ni de Gemini ni de MongoDB.
delete process.env.GEMINI_API_KEY;

let server;
let base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

function post(path, body) {
  return fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("GET /api/health indique le mode local et l'absence de base", async () => {
  const response = await fetch(base + "/api/health");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", ai: "local", db: false });
});

test("POST /api/recipes/generate renvoie une recette locale", async () => {
  const response = await post("/api/recipes/generate", {
    prompts: [{ text: "dub techno", weight: 1 }],
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.source, "local");
  assert.equal(body.recipe.kick.length, 16);
  assert.ok(Number.isInteger(body.seed));
});

test("POST /api/recipes/generate avec une graine est reproductible", async () => {
  const body = { prompts: [{ text: "jazz", weight: 0.6 }, { text: "trap", weight: 0.4 }], seed: 123, live: true };
  const first = await (await post("/api/recipes/generate", body)).json();
  const second = await (await post("/api/recipes/generate", body)).json();
  assert.deepEqual(first.recipe, second.recipe);
  assert.equal(first.seed, 123);
});

test("POST /api/recipes/generate refuse une requête sans style", async () => {
  const response = await post("/api/recipes/generate", { prompts: [] });
  assert.equal(response.status, 400);
});

test("l'inscription refuse un formulaire invalide avant de regarder la base (400)", async () => {
  const short = await post("/api/auth/register", { name: "Zoé", email: "zoe@example.com", password: "court" });
  assert.equal(short.status, 400);
  const badEmail = await post("/api/auth/register", { name: "Zoé", email: "pas-un-email", password: "motdepasse" });
  assert.equal(badEmail.status, 400);
});

test("l'inscription et la connexion répondent 503 sans MongoDB", async () => {
  const register = await post("/api/auth/register", { name: "Zoé", email: "zoe@example.com", password: "motdepasse" });
  assert.equal(register.status, 503);
  const login = await post("/api/auth/login", { email: "zoe@example.com", password: "motdepasse" });
  assert.equal(login.status, 503);
});

test("les compositions exigent d'être connecté (401 sans jeton ou avec un faux jeton)", async () => {
  assert.equal((await fetch(base + "/api/compositions")).status, 401);
  const forged = await fetch(base + "/api/compositions", { headers: { Authorization: "Bearer faux.jeton.signe" } });
  assert.equal(forged.status, 401);
  const deleted = await fetch(base + "/api/compositions/abc", { method: "DELETE" });
  assert.equal(deleted.status, 401);
});

test("avec un jeton valide mais sans MongoDB, les compositions répondent 503", async () => {
  const token = signToken({ id: "665f1c2b9a1e4b2c3d4e5f60" });
  const response = await fetch(base + "/api/compositions", { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(response.status, 503);
});

test("une route /api inconnue répond 404 en JSON", async () => {
  const response = await fetch(base + "/api/nexiste-pas");
  assert.equal(response.status, 404);
  assert.equal((await response.json()).message, "Route inconnue");
});

test("en production, le même serveur sert le site Angular", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "dubprompt-site-"));
  await writeFile(join(dir, "index.html"), "<app-root></app-root>");
  await writeFile(join(dir, "main.js"), "console.log('ok')");
  const site = createApp({ staticDir: dir }).listen(0);
  await new Promise((resolve) => site.once("listening", resolve));
  const url = `http://127.0.0.1:${site.address().port}`;
  try {
    assert.match(await (await fetch(url + "/")).text(), /app-root/);
    assert.match(await (await fetch(url + "/main.js")).text(), /ok/);
    assert.match(await (await fetch(url + "/une/page")).text(), /app-root/);
    assert.equal((await fetch(url + "/api/health")).status, 200);
    assert.equal((await fetch(url + "/api/nexiste-pas")).status, 404);
  } finally {
    site.close();
    await rm(dir, { recursive: true });
  }
});
