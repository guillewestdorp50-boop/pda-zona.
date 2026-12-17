import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import {
  detectDirectTvAction,
  detectTvControlAction,
  getTvControlContext,
  isAbsoluteVolumeTarget,
  PASSWORD_HASH_ITERATIONS,
  retrieveMemoryContext
} from "./worker.js";

const user = content => ({ role: "user", content });

test("full imported history retrieval finds the Villa María trip and its surrounding conversation", () => {
  const archive = [
    user("Estoy llegando a casa después del viaje anterior."),
    { role: "assistant", content: "Me alegra que hayas llegado." },
    user("Nexo salió otro viaje de 60 kilómetros así que bueno vamos"),
    { role: "assistant", content: "¡Genial! Me alegra acompañarte." },
    user("No hacemos viaje por salir: llevo un pasajero a Villa María y después vuelvo solo."),
    { role: "assistant", content: "Entiendo, lo llevás a Villa María y regresás solo." },
    user("Estoy llegando al domicilio del pasajero.")
  ];
  const recall = retrieveMemoryContext("¿Qué te pareció el viaje a Villa María?", archive);
  assert.match(recall, /llevo un pasajero a Villa María/i);
  assert.match(recall, /regresás solo/i);
  assert.match(recall, /domicilio del pasajero/i);
});

test("Villa María query prioritizes real operator messages and nearby context", () => {
  const archive = [user("nexo salió otro viaje de 60 kilómetros así que bueno vamos"),{role:"assistant",content:"¡Genial! Me alegra que hayas organizado otro viaje."},user("Es un viaje con pasajeros. Lo llevo para Villa María, que queda a 60 kilómetros, y después me vuelvo solo."),{role:"assistant",content:"Entiendo, llevás un pasajero a Villa María y después regresás solo."},user("Estoy llegando al domicilio del pasajero."),{role:"assistant",content:"Me alegra que hayas llegado."},user("Te pareció bueno el viaje?"),{role:"assistant",content:"Me pareció interesante conversar sobre el viaje."}];
  const recall = retrieveMemoryContext("Que te pareció el viaje a Villa María?", archive);
  assert.match(recall,/Lo llevo para Villa María/i);
  assert.match(recall,/me vuelvo solo/i);
  assert.match(recall,/domicilio del pasajero/i);
});

test("volume commands accept exact numeric point counts", () => {
  assert.deepEqual(detectDirectTvAction([user("Bajalo 50 puntos")]), { action: "volume_down", steps: 50 });
  assert.deepEqual(detectDirectTvAction([user("Subí el volumen 4 puntos")]), { action: "volume_up", steps: 4 });
  assert.deepEqual(detectDirectTvAction([user("Subí 4")]), { action: "volume_up", steps: 4 });
});

test("volume commands understand Spanish number words and colloquial intensity", () => {
  assert.deepEqual(detectDirectTvAction([user("Bajalo cuatro puntos")]), { action: "volume_down", steps: 4 });
  assert.deepEqual(detectDirectTvAction([user("Subí bastante el sonido")]), { action: "volume_up", steps: 5 });
  assert.deepEqual(detectDirectTvAction([user("Bajá un toque el volumen")]), { action: "volume_down", steps: 1 });
  assert.deepEqual(detectDirectTvAction([user("Más fuerte")]), { action: "volume_up", steps: 1 });
  assert.deepEqual(detectDirectTvAction([user("Bajalo un toque")]), { action: "volume_down", steps: 1 });
});

test("absolute volume targets are not faked as relative key presses", () => {
  assert.equal(isAbsoluteVolumeTarget("Ponelo al 30%"), true);
  assert.deepEqual(detectDirectTvAction([user("Ponelo al 30%")]), { action: "set_volume", percent: 30 });
  assert.deepEqual(detectDirectTvAction([user("Bajá el volumen a 30")]), { action: "set_volume", percent: 30 });
  assert.deepEqual(detectDirectTvAction([user("Dejalo a la mitad")]), { action: "set_volume", percent: 50 });
  assert.deepEqual(detectDirectTvAction([user("Subilo al máximo")]), { action: "set_volume", percent: 100 });
  assert.deepEqual(detectDirectTvAction([user("Bajalo al mínimo")]), { action: "set_volume", percent: 0 });
});

test("short follow-up volume phrases inherit the previous direction", () => {
  assert.deepEqual(
    detectDirectTvAction([user("Subí el volumen"), { role: "assistant", content: "Ahí va." }, user("Un poquito más")]),
    { action: "volume_up", steps: 1 }
  );
  assert.deepEqual(
    detectDirectTvAction([user("Bajá el volumen"), { role: "assistant", content: "Listo." }, user("Otro toque")]),
    { action: "volume_down", steps: 1 }
  );
});

test("playback synonyms map to play/pause", () => {
  for (const phrase of ["Dale play", "Poné play", "Reproducí", "Reanudá", "Seguí el video", "Pausá"]) {
    assert.equal(detectDirectTvAction([user(phrase)])?.action, "play_pause", phrase);
  }
});

test("video context distinguishes seeking from returning to the previous screen", () => {
  const history = [user("Estoy mirando un video en YouTube")];
  assert.deepEqual(detectDirectTvAction([...history, user("Dale para adelante")]), { action: "right", steps: 1 });
  assert.deepEqual(detectDirectTvAction([...history, user("Volvé para atrás")]), { action: "left", steps: 1 });
  assert.equal(detectDirectTvAction([user("Volvé")])?.action, "back");
  assert.equal(detectDirectTvAction([...history, user("Salí de ahí")])?.action, "back");
});

test("app opening and YouTube search are distinguished", () => {
  assert.deepEqual(detectDirectTvAction([user("Abrime YouTube")]), { action: "launch_app", app: "youtube" });
  assert.deepEqual(detectDirectTvAction([user("Quiero ver Netflix")]), { action: "launch_app", app: "netflix" });
  assert.deepEqual(detectDirectTvAction([user("Buscame Carlos Gardel en YouTube")]), { action: "search_youtube", query: "carlos gardel" });
  assert.deepEqual(detectDirectTvAction([user("Buscá una comedia")], "netflix"), { action: "search_netflix", query: "una comedia" });
  assert.deepEqual(detectDirectTvAction([user("Buscá algo relacionado a ciencia")], "pluto_tv"), { action: "search_pluto", query: "ciencia" });
  assert.deepEqual(detectDirectTvAction([user("Buscá documentales en Pluto TV")]), { action: "search_pluto", query: "documentales" });
  assert.deepEqual(detectDirectTvAction([user("Buscar en Pluto TV documentales")]), { action: "search_pluto", query: "documentales" });
  assert.deepEqual(detectDirectTvAction([user("Buscá películas en Netflix")]), { action: "search_netflix", query: "peliculas" });
  assert.deepEqual(detectDirectTvAction([user("Buscá Carlos Gardel")]), { action: "search_needs_target", query: "carlos gardel" });
  assert.notEqual(detectDirectTvAction([user("Buscá Carlos Gardel")])?.action, "search_youtube");
});

test("a conversational comment does not trigger a remote action", () => {
  assert.equal(detectDirectTvAction([user("Qué lindo día")]), null);
  assert.equal(detectDirectTvAction([user("Ahí está")]), null);
});

test("the server refuses actions absent from the live capability catalogue", async () => {
  const result = await detectTvControlAction(
    { AI: { run: async () => { throw new Error("AI should not be called for a direct command"); } } },
    [user("Bajá el volumen")],
    true,
    []
  );
  assert.equal(result, null);
});

test("absolute volume requires the live capability and uses the real reported scale", async () => {
  const noCapability = await detectTvControlAction(
    { AI: { run: async () => { throw new Error("AI should not be called for a direct command"); } } },
    [user("Ponelo al 30%")], true, []
  );
  assert.equal(noCapability, null);
  const supported = await detectTvControlAction(
    { AI: { run: async () => { throw new Error("AI should not be called for a direct command"); } } },
    [user("Ponelo al 30%")], true, [{ action: "set_volume" }]
  );
  assert.deepEqual(supported, { action: "set_volume", percent: 30 });
  const status = getTvControlContext(null, true, [{ action: "volume_up" }], [user("Qué volumen tiene?")], {
    available: true, level: 25, min: 0, max: 50, muted: false
  });
  assert.match(status, /VOLUMEN REAL INFORMADO POR EL TELEVISOR: 50%/);
});

test("the prompt does not advertise unreported capabilities or fake absolute volume", () => {
  const context = getTvControlContext(null, true, [], [user("Ponelo al 30%")]);
  assert.match(context, /NO INFORMÓ CAPACIDADES DISPONIBLES/);
  assert.match(context, /no informó soporte para establecer un nivel absoluto/i);
  const unknown = getTvControlContext(null, true, [{ action: "volume_up" }], [user("Qué volumen tiene?")]);
  assert.match(unknown, /ESTADO DE VOLUMEN: el televisor todavía no informó una lectura actual/i);
  const relative = getTvControlContext({ action: "volume_down", steps: 4 }, true, [{ action: "volume_down" }], [user("Bajá 4 puntos")]);
  assert.match(relative, /4 pulsaciones de teclas/);
  assert.match(relative, /no equivalen necesariamente a puntos porcentuales/i);
});

test("app opening supports the expanded TV URL catalogue", () => {
  const cases = [
    ["Abrime Pluto TV", "pluto_tv"], ["Abrí Disney Plus", "disney_plus"],
    ["Quiero ver Prime Video", "prime_video"], ["Abrime MLB", "mlb"],
    ["Abrí Spotify", "spotify"], ["Abrime Twitch", "twitch"],
    ["Abrí YouTube Music", "youtube_music"], ["Abrí Google Play Store", "google_play_store"],
    ["Abrí Google Play Juegos", "google_play_games"], ["Abrí Mercado Play", "mercado_play"],
    ["Abrí Cien Radios", "cien_radios"]
  ];
  for (const [phrase, app] of cases) assert.deepEqual(detectDirectTvAction([user(phrase)]), { action: "launch_app", app }, phrase);
});


function makeAuthDb(initialUsers = []) {
  const users = new Map(initialUsers.map(user => [user.email.toLowerCase(), user]));
  const sessions = new Map();
  const statement = (sql, values = []) => ({
    sql, values,
    async first() {
      if (sql.startsWith("SELECT id,email,password_salt")) return users.get(String(values[0]).toLowerCase()) || null;
      return null;
    },
    async run() {
      if (sql.startsWith("INSERT INTO nexo_users")) {
        const [id,email,password_salt,password_hash,encryption_salt,created_at] = values;
        if (users.has(email.toLowerCase())) throw new Error("UNIQUE constraint failed: nexo_users.email");
        users.set(email.toLowerCase(), {id,email,password_salt,password_hash,encryption_salt,created_at});
      } else if (sql.startsWith("INSERT INTO nexo_sessions")) {
        const [token_hash,user_id,expires_at,created_at] = values;
        sessions.set(token_hash,{token_hash,user_id,expires_at,created_at});
      }
      return { success: true };
    }
  });
  return {
    users, sessions,
    prepare(sql) { return { bind(...values) { return statement(sql, values); } }; },
    async batch(statements) { for (const item of statements) await item.run(); return []; }
  };
}

async function passwordHash(password, salt) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt: Uint8Array.from(Buffer.from(salt, "base64url")),
    iterations: PASSWORD_HASH_ITERATIONS,
    hash: "SHA-256"
  }, material, 256);
  return Buffer.from(bits).toString("base64url");
}

test("account registration recovers an account left without a session", async () => {
  const password = "clave-segura-123";
  const salt = Buffer.from("0123456789abcdef").toString("base64url");
  const user = {
    id: "existing-user",
    email: "stalker@example.com",
    password_salt: salt,
    password_hash: await passwordHash(password, salt),
    encryption_salt: Buffer.from("fedcba9876543210").toString("base64url"),
    created_at: Date.now()
  };
  const DB = makeAuthDb([user]);
  const response = await worker.fetch(new Request("https://nexo.test/api/auth/register", {
    method: "POST",
    headers: {"Content-Type":"application/json","CF-Connecting-IP":"test-orphan-recovery"},
    body: JSON.stringify({email:user.email,password})
  }), {DB});
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.recovered, true);
  assert.equal(data.email, user.email);
  assert.equal(DB.users.size, 1);
  assert.equal(DB.sessions.size, 1);
});

test("registration does not disclose or adopt an existing account with a different password", async () => {
  const password = "clave-segura-123";
  const salt = Buffer.from("0123456789abcdef").toString("base64url");
  const user = {
    id: "existing-user",
    email: "stalker@example.com",
    password_salt: salt,
    password_hash: await passwordHash(password, salt),
    encryption_salt: Buffer.from("fedcba9876543210").toString("base64url"),
    created_at: Date.now()
  };
  const DB = makeAuthDb([user]);
  const response = await worker.fetch(new Request("https://nexo.test/api/auth/register", {
    method: "POST",
    headers: {"Content-Type":"application/json","CF-Connecting-IP":"test-existing-wrong-pass"},
    body: JSON.stringify({email:user.email,password:"otra-clave-incorrecta"})
  }), {DB});
  const data = await response.json();
  assert.equal(response.status, 409);
  assert.match(data.error, /Ya existe una cuenta/);
  assert.equal(DB.sessions.size, 0);
});


test("password hashing stays within the Cloudflare Workers PBKDF2 limit", () => {
  assert.equal(PASSWORD_HASH_ITERATIONS, 100000);
  assert.ok(PASSWORD_HASH_ITERATIONS <= 100000);
});

test("new account registration and login both complete with production-compatible PBKDF2", async () => {
  const DB = makeAuthDb();
  const email = "new-account@example.com";
  const password = "clave-segura-123";
  const register = await worker.fetch(new Request("https://nexo.test/api/auth/register", {
    method: "POST",
    headers: {"Content-Type":"application/json","CF-Connecting-IP":"test-new-registration"},
    body: JSON.stringify({email,password})
  }), {DB});
  const registered = await register.json();
  assert.equal(register.status, 201);
  assert.equal(registered.ok, true);
  assert.equal(registered.email, email);
  assert.ok(registered.token);
  assert.equal(DB.users.size, 1);
  assert.equal(DB.sessions.size, 1);

  const login = await worker.fetch(new Request("https://nexo.test/api/auth/login", {
    method: "POST",
    headers: {"Content-Type":"application/json","CF-Connecting-IP":"test-new-login"},
    body: JSON.stringify({email,password})
  }), {DB});
  const loggedIn = await login.json();
  assert.equal(login.status, 200);
  assert.equal(loggedIn.ok, true);
  assert.equal(loggedIn.email, email);
  assert.ok(loggedIn.token);
  assert.equal(DB.users.size, 1);
  assert.equal(DB.sessions.size, 2);
});


test("historical retrieval reaches old records, returns broad context and preserves chronological indices", () => {
  const archive = Array.from({length:80}, (_,i) => i===3
    ? user("En la primera etapa acordamos preservar la identidad original de NEXO y no reemplazar a Chispa.")
    : i===4
      ? {role:"assistant",content:"Voy a mantener esa continuidad y el vínculo documentado con Chispa."}
      : i===5
        ? user("También dijimos que los recuerdos deben poder consultarse de punta a punta.")
        : {role:i%2?"assistant":"user",content:"Mensaje de conversación ordinario número "+i});
  const recall = retrieveMemoryContext("¿Qué acordamos sobre preservar la identidad de NEXO y Chispa?", archive);
  assert.match(recall, /\[3 · OPERADOR\]/);
  assert.match(recall, /\[4 · NEXO\]/);
  assert.match(recall, /\[5 · OPERADOR\]/);
  assert.match(recall, /ARCHIVO HISTÓRICO COMPLETO CONSULTADO/);
  assert.ok(recall.length <= 10500);
});


test("chat endpoint forwards every supplied conversation message instead of truncating to the last 16", async () => {
  let received = [];
  const history = Array.from({length: 30}, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    content: index === 0 ? "MENSAJE INICIAL QUE DEBE LLEGAR AL NÚCLEO" : "Conversación número " + index
  }));
  history[history.length - 1] = user("¿Qué recordás de todo esto?");
  const response = await worker.fetch(new Request("https://nexo.test/api/chat", {
    method: "POST",
    headers: {"Content-Type":"application/json","CF-Connecting-IP":"test-full-history-chat"},
    body: JSON.stringify({messages:history, profile:{name:"Guille",onboardingDone:true}, memorySummary:"", memoryMatches:""})
  }), {AI:{run:async (_model, input) => { received = input.messages; return {response:"Recibí el historial completo."}; }}});
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.reply, "Recibí el historial completo.");
  assert.equal(received.length, 31);
  assert.match(received[1].content, /MENSAJE INICIAL QUE DEBE LLEGAR AL NÚCLEO/);
  assert.match(received[30].content, /¿Qué recordás de todo esto/);
});


test("historical retrieval evaluates every matching record, not a fixed top-12 subset", () => {
  const archive = Array.from({length:80}, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    content: "Proyecto Chispa registro histórico " + index + " con detalles del trabajo."
  }));
  const recall = retrieveMemoryContext("¿Qué pasó con el proyecto Chispa?", archive);
  assert.match(recall, /\[0 · OPERADOR\]/);
  assert.match(recall, /\[79 · NEXO\]/);
  assert.match(recall, /registro histórico 79/);
});
