import { createClient } from "npm:@supabase/supabase-js@2";
import worker from "./worker.js";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
let supabase: any = null;
function getSupabase(): any {
  if (!supabaseUrl || !serviceRoleKey) throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
  if (!supabase) {
    supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabase;
}

type BoundStatement = { sql: string; args: unknown[] };
function normalizeSql(sql: string) { return sql.replace(/\s+/g, " ").trim().toLowerCase(); }

class D1Compat {
  prepare(sql: string) {
    const statement: BoundStatement & { bind: (...args: unknown[]) => any } = {
      sql, args: [], bind(...args: unknown[]) { this.args = args; return this; },
    };
    return Object.assign(statement, {
      async first() {
        const q = normalizeSql(statement.sql);
        if (q.startsWith("select id,email,password_salt,password_hash,encryption_salt from nexo_users where email")) {
          const { data, error } = await getSupabase().from("nexo_users")
            .select("id,email,password_salt,password_hash,encryption_salt")
            .eq("email", String(statement.args[0] ?? "").toLowerCase()).maybeSingle();
          if (error) throw error;
          return data;
        }
        if (q.startsWith("select s.user_id,s.expires_at,u.email,u.encryption_salt from nexo_sessions")) {
          const { data, error } = await getSupabase().from("nexo_sessions")
            .select("user_id,expires_at,nexo_users!inner(email,encryption_salt)")
            .eq("token_hash", String(statement.args[0] ?? "")).maybeSingle();
          if (error) throw error;
          if (!data) return null;
          const user = Array.isArray(data.nexo_users) ? data.nexo_users[0] : data.nexo_users;
          return { user_id: data.user_id, expires_at: data.expires_at, email: user?.email, encryption_salt: user?.encryption_salt };
        }
        if (q.startsWith("select install_id from nexo_simulation_devices where install_id")) {
          const { data, error } = await getSupabase().from("nexo_simulation_devices")
            .select("install_id").eq("install_id", String(statement.args[0] ?? "")).maybeSingle();
          if (error) throw error;
          return data;
        }
        if (q.startsWith("select revision,iv,ciphertext from nexo_sync_documents")) {
          const { data, error } = await getSupabase().from("nexo_sync_documents")
            .select("revision,iv,ciphertext")
            .eq("user_id", String(statement.args[0])).eq("document_key", String(statement.args[1])).maybeSingle();
          if (error) throw error;
          return data;
        }
        throw new Error("Consulta D1 no adaptada: " + q.slice(0, 160));
      },
      async all() {
        const q = normalizeSql(statement.sql);
        if (q.startsWith("select document_key,iv,ciphertext,revision,updated_at from nexo_sync_documents")) {
          const { data, error } = await getSupabase().from("nexo_sync_documents")
            .select("document_key,iv,ciphertext,revision,updated_at")
            .eq("user_id", String(statement.args[0])).order("document_key", { ascending: true });
          if (error) throw error;
          return { results: data ?? [] };
        }
        throw new Error("Consulta D1 all no adaptada: " + q.slice(0, 160));
      },
      async run() {
        const q = normalizeSql(statement.sql);
        if (q.startsWith("insert into nexo_sessions")) {
          const [token_hash,user_id,expires_at,created_at] = statement.args;
          const { error } = await getSupabase().from("nexo_sessions").insert({ token_hash,user_id,expires_at,created_at });
          if (error) throw error;
          return { success: true };
        }
        if (q.startsWith("delete from nexo_sessions")) {
          const { error } = await getSupabase().from("nexo_sessions").delete().eq("token_hash", String(statement.args[0]));
          if (error) throw error;
          return { success: true };
        }
        if (q.startsWith("insert into nexo_sync_documents")) {
          const [user_id,document_key,iv,ciphertext,revision,updated_at] = statement.args;
          const { data, error } = await getSupabase().rpc("nexo_upsert_sync_document", {
            p_user_id:user_id,p_document_key:document_key,p_iv:iv,p_ciphertext:ciphertext,
            p_revision:revision,p_updated_at:updated_at,
          });
          if (error) throw error;
          return { success: data === "saved", result: data };
        }
        throw new Error("Escritura D1 no adaptada: " + q.slice(0, 160));
      },
    });
  }
  async batch(statements: BoundStatement[]) {
    const user = statements.find(s => normalizeSql(s.sql).startsWith("insert into nexo_users"));
    const session = statements.find(s => normalizeSql(s.sql).startsWith("insert into nexo_sessions"));
    if (!user || !session) throw new Error("Lote D1 no reconocido");
    const [id,email,password_salt,password_hash,encryption_salt,created_at] = user.args;
    const [token_hash,user_id,expires_at,session_created_at] = session.args;
    const { error } = await getSupabase().rpc("nexo_register_user_session", {
      p_id:id,p_email:email,p_password_salt:password_salt,p_password_hash:password_hash,
      p_encryption_salt:encryption_salt,p_created_at:created_at,p_token_hash:token_hash,
      p_expires_at:expires_at,p_session_created_at:session_created_at,
    });
    if (error) throw error;
    return [{ success: true }];
  }
}

const AI = {
  async run(model: string, input: Record<string, unknown>) {
    if (model.toLowerCase().includes("whisper")) return await transcribeWithGroq(input);
    return await generateWithHorde(input);
  },
};

async function transcribeWithGroq(input: Record<string, unknown>) {
  const apiKey = Deno.env.get("GROQ_API_KEY");
  if (!apiKey) throw new Error("GROQ_API_KEY no configurada para transcripción");
  const encoded = String(input.audio ?? "");
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const mime = String(input.mime_type ?? "audio/webm");
  const ext = mime.includes("wav") ? "wav" : mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
  const form = new FormData();
  form.append("file", new File([bytes], "nexo-audio." + ext, { type: mime }));
  form.append("model", "whisper-large-v3-turbo");
  form.append("language", String(input.language ?? "es"));
  const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST", headers: { Authorization: "Bearer " + apiKey }, body: form,
  });
  if (!response.ok) throw new Error("Groq Whisper " + response.status + ": " + (await response.text()).slice(0, 300));
  return await response.json();
}

async function generateWithHorde(input: Record<string, unknown>) {
  const base = "https://oai.aihorde.net/v1";
  const headers = {
    "Content-Type": "application/json",
    Authorization: "Bearer 0000000000",
  };
  const catalogueResponse = await fetch(base + "/models", { headers: { Authorization: headers.Authorization } });
  if (!catalogueResponse.ok) throw new Error("AI Horde model catalogue unavailable: " + catalogueResponse.status);
  const catalogue = await catalogueResponse.json();
  const models = Array.isArray(catalogue?.data) ? catalogue.data : [];
  const candidates = models.filter((item: any) =>
    String(item.id ?? "").toLowerCase().includes("llama") &&
    Number(item.x_horde?.workers ?? 0) > 0 &&
    Array.isArray(item.architecture?.input_modalities) &&
    item.architecture.input_modalities.includes("text")
  );
  if (!candidates.length) throw new Error("No hay workers de modelos Llama disponibles en AI Horde en este momento");
  const rank = (name: string) => {
    const n = name.toLowerCase();
    if (n.includes("llama-3.1-8b") || n.includes("llama-3.3-70b")) return 0;
    if (n.includes("l3-8b-stheno-v3.2")) return 1;
    if (n.includes("llama-3.2-3b-instruct")) return 2;
    if (n.includes("l3-8b")) return 3;
    return 4;
  };
  candidates.sort((a: any,b: any) =>
    rank(String(a.id)) - rank(String(b.id)) ||
    Number(b.x_horde?.workers ?? 0) - Number(a.x_horde?.workers ?? 0) ||
    Number(a.x_horde?.queued ?? 0) - Number(b.x_horde?.queued ?? 0)
  );
  const messages = Array.isArray(input.messages) ? input.messages : [];
  const selected = candidates[0];
  const providerMax = Number(selected.top_provider?.max_completion_tokens ?? 512);
  const requestedMax = Number(input.max_tokens ?? 650);
  const maxTokens = Math.max(32, Math.min(900, providerMax, requestedMax));
  const response = await fetch(base + "/chat/completions", {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(110_000),
    body: JSON.stringify({
      model: selected.id,
      messages,
      max_tokens: maxTokens,
      temperature: Number(input.temperature ?? 0.7),
      top_p: 0.9,
    }),
  });
  if (!response.ok) throw new Error("AI Horde chat " + response.status + ": " + (await response.text()).slice(0, 350));
  const result = await response.json();
  const answer = result?.choices?.[0]?.message?.content;
  if (typeof answer !== "string" || !answer.trim()) throw new Error("AI Horde devolvió una respuesta vacía");
  return { response: answer.trim() };
}

const audioCors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "Content-Type, Authorization",
  "access-control-expose-headers": "X-Nexo-IV, X-Nexo-Mime-Type, X-Nexo-Saved-At, X-Nexo-Plaintext-SHA256, X-Nexo-Ciphertext-SHA256",
  "cache-control": "no-store",
};
function audioJson(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...audioCors, "content-type": "application/json; charset=utf-8" },
  });
}
function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
function bytesToB64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function authenticateNexoAudio(request: Request) {
  const match = (request.headers.get("Authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{30,80})$/);
  if (!match) return null;
  const tokenHash = bytesToB64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(match[1]))));
  const client = getSupabase();
  const { data, error } = await client.from("nexo_sessions")
    .select("user_id,expires_at").eq("token_hash", tokenHash).maybeSingle();
  if (error) throw error;
  if (!data || Number(data.expires_at) <= Date.now()) {
    if (data) await client.from("nexo_sessions").delete().eq("token_hash", tokenHash);
    return null;
  }
  return data;
}
async function handleAudioRequest(request: Request) {
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/api/audio/")) return null;
  let session;
  try {
    session = await authenticateNexoAudio(request);
  } catch (error) {
    console.error("NEXO audio auth error:", String((error as Error)?.message || error).slice(0, 200));
    return audioJson({ error: "No se pudo validar la sesión NEXO." }, 503);
  }
  if (!session) return audioJson({ error: "Iniciá sesión para acceder a los audios." }, 401);
  const client = getSupabase();

  if (path === "/api/audio/list" && request.method === "GET") {
    const { data, error } = await client.from("nexo_audio_messages")
      .select("audio_id,mime_type,ciphertext_size,saved_at,plaintext_sha256")
      .eq("user_id", session.user_id).order("saved_at", { ascending: true });
    if (error) return audioJson({ error: "No se pudo consultar el archivo de audios." }, 502);
    return audioJson({ ok: true, audios: (data || []).map((row: any) => ({
      audioId: row.audio_id, mimeType: row.mime_type, sizeBytes: Number(row.ciphertext_size),
      savedAt: Number(row.saved_at), plaintextSha256: row.plaintext_sha256,
    })) });
  }

  if (path === "/api/audio/upload" && request.method === "POST") {
    let form: FormData;
    try { form = await request.formData(); }
    catch { return audioJson({ error: "El envío del audio no tiene un formato válido." }, 400); }
    const audioId = String(form.get("audioId") || "");
    const iv = String(form.get("iv") || "");
    const mimeType = String(form.get("mimeType") || "");
    const plaintextSha256 = String(form.get("plaintextSha256") || "");
    const savedAt = Number(form.get("savedAt") || Date.now());
    const file = form.get("file");
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(audioId)) return audioJson({ error: "Identificador de audio inválido." }, 400);
    if (!/^[A-Za-z0-9_-]{16,40}$/.test(iv)) return audioJson({ error: "Vector de cifrado inválido." }, 400);
    if (!/^[a-f0-9]{64}$/.test(plaintextSha256)) return audioJson({ error: "Huella de audio inválida." }, 400);
    if (!["audio/webm","audio/mp4","audio/ogg","audio/wav","audio/mpeg","audio/aac","audio/3gpp","audio/mp3","application/octet-stream"].includes(mimeType)) {
      return audioJson({ error: "Formato de audio no admitido." }, 415);
    }
    if (!(file instanceof File) || file.size < 17 || file.size > 25 * 1024 * 1024) {
      return audioJson({ error: "El audio cifrado debe pesar entre 17 bytes y 25 MB." }, 413);
    }
    const existing = await client.from("nexo_audio_messages")
      .select("storage_path,plaintext_sha256")
      .eq("user_id", session.user_id).eq("audio_id", audioId).maybeSingle();
    if (existing.error) return audioJson({ error: "No se pudo comprobar si el audio ya existe." }, 502);
    if (existing.data) {
      if (existing.data.plaintext_sha256 === plaintextSha256) return audioJson({ ok: true, exists: true, audioId });
      return audioJson({ error: "El identificador ya pertenece a otro audio. No se sobrescribió ningún archivo." }, 409);
    }

    const cipherBytes = new Uint8Array(await file.arrayBuffer());
    const ciphertextSha256 = bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", cipherBytes)));
    const storagePath = String(session.user_id) + "/" + audioId + "/" + ciphertextSha256 + ".bin";
    const upload = await client.storage.from("nexo-audio").upload(
      storagePath, new Blob([cipherBytes], { type: "application/octet-stream" }),
      { contentType: "application/octet-stream", upsert: true },
    );
    if (upload.error) return audioJson({ error: "No se pudo guardar el audio cifrado." }, 502);

    const inserted = await client.from("nexo_audio_messages").insert({
      user_id: session.user_id, audio_id: audioId, storage_path: storagePath,
      iv, mime_type: mimeType, ciphertext_size: cipherBytes.length,
      ciphertext_sha256: ciphertextSha256, plaintext_sha256: plaintextSha256,
      saved_at: Number.isSafeInteger(savedAt) && savedAt > 0 ? savedAt : Date.now(),
      uploaded_at: Date.now(),
    });
    if (inserted.error) {
      const raced = await client.from("nexo_audio_messages").select("storage_path,plaintext_sha256")
        .eq("user_id", session.user_id).eq("audio_id", audioId).maybeSingle();
      if (raced.data?.plaintext_sha256 === plaintextSha256) {
        if (raced.data.storage_path !== storagePath) await client.storage.from("nexo-audio").remove([storagePath]);
        return audioJson({ ok: true, exists: true, audioId });
      }
      await client.storage.from("nexo-audio").remove([storagePath]);
      return audioJson({ error: "No se pudo registrar el audio. No se sobrescribió ningún archivo." }, 409);
    }
    return audioJson({ ok: true, audioId, sizeBytes: cipherBytes.length, savedAt });
  }

  const prefix = "/api/audio/";
  const audioId = decodeURIComponent(path.slice(prefix.length));
  if (request.method === "GET" && /^[A-Za-z0-9_-]{1,100}$/.test(audioId)) {
    const { data: meta, error } = await client.from("nexo_audio_messages")
      .select("storage_path,iv,mime_type,saved_at,plaintext_sha256,ciphertext_sha256,ciphertext_size")
      .eq("user_id", session.user_id).eq("audio_id", audioId).maybeSingle();
    if (error) return audioJson({ error: "No se pudo consultar el audio." }, 502);
    if (!meta) return audioJson({ error: "Audio no encontrado en la cuenta." }, 404);
    const { data: blob, error: downloadError } = await client.storage.from("nexo-audio").download(meta.storage_path);
    if (downloadError || !blob) return audioJson({ error: "No se pudo recuperar el audio cifrado." }, 502);
    const cipherBytes = new Uint8Array(await blob.arrayBuffer());
    const cipherHash = bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", cipherBytes)));
    if (cipherHash !== meta.ciphertext_sha256 || cipherBytes.length !== Number(meta.ciphertext_size)) {
      return audioJson({ error: "La integridad del audio almacenado no coincide." }, 500);
    }
    return new Response(cipherBytes, { status: 200, headers: {
      ...audioCors,
      "content-type": "application/octet-stream",
      "x-nexo-iv": meta.iv,
      "x-nexo-mime-type": meta.mime_type,
      "x-nexo-saved-at": String(meta.saved_at),
      "x-nexo-plaintext-sha256": meta.plaintext_sha256,
      "x-nexo-ciphertext-sha256": meta.ciphertext_sha256,
    }});
  }
  return audioJson({ error: "Ruta de audio no encontrada." }, 404);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "access-control-allow-origin":"*", "access-control-allow-methods":"GET,POST,OPTIONS",
    "access-control-allow-headers":"Content-Type, Authorization, X-Nexo-Install-Id",
  }});
  const headers = new Headers(request.headers);
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) headers.set("CF-Connecting-IP", forwarded);
  const incomingUrl = new URL(request.url);
  const prefix = "/functions/v1/nexo-api";
  const internalPath = incomingUrl.pathname.startsWith(prefix)
    ? (incomingUrl.pathname.slice(prefix.length) || "/")
    : incomingUrl.pathname;
  const internalUrl = new URL(internalPath + incomingUrl.search, incomingUrl.origin);
  const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer();
  const adaptedRequest = new Request(internalUrl, { method: request.method, headers, body });
  try {
    const audioResponse = await handleAudioRequest(adaptedRequest);
    if (audioResponse) return audioResponse;
    return await worker.fetch(adaptedRequest, { DB: new D1Compat(), AI } as any);
  } catch (error) {
    console.error("NEXO Supabase Edge error", error);
    return new Response(JSON.stringify({ error: "Servicio NEXO temporalmente no disponible." }), {
      status: 503, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store" },
    });
  }
});
