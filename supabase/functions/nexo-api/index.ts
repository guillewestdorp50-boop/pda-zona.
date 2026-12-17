import { createClient } from "npm:@supabase/supabase-js@2";
import worker from "./worker.js";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
let supabase: ReturnType<typeof createClient> | null = null;
function getSupabase() {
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
    return await worker.fetch(adaptedRequest, { DB: new D1Compat(), AI } as any);
  } catch (error) {
    console.error("NEXO Supabase Edge error", error);
    return new Response(JSON.stringify({ error: "Servicio NEXO temporalmente no disponible." }), {
      status: 503, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store" },
    });
  }
});
