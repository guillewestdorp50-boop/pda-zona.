import { createClient } from "npm:@supabase/supabase-js@2";
import worker from "./worker.js";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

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
          const { data, error } = await supabase.from("nexo_users")
            .select("id,email,password_salt,password_hash,encryption_salt")
            .eq("email", String(statement.args[0] ?? "").toLowerCase()).maybeSingle();
          if (error) throw error;
          return data;
        }
        if (q.startsWith("select s.user_id,s.expires_at,u.email,u.encryption_salt from nexo_sessions")) {
          const { data, error } = await supabase.from("nexo_sessions")
            .select("user_id,expires_at,nexo_users!inner(email,encryption_salt)")
            .eq("token_hash", String(statement.args[0] ?? "")).maybeSingle();
          if (error) throw error;
          if (!data) return null;
          const user = Array.isArray(data.nexo_users) ? data.nexo_users[0] : data.nexo_users;
          return { user_id: data.user_id, expires_at: data.expires_at, email: user?.email, encryption_salt: user?.encryption_salt };
        }
        if (q.startsWith("select revision,iv,ciphertext from nexo_sync_documents")) {
          const { data, error } = await supabase.from("nexo_sync_documents")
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
          const { data, error } = await supabase.from("nexo_sync_documents")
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
          const { error } = await supabase.from("nexo_sessions").insert({ token_hash,user_id,expires_at,created_at });
          if (error) throw error;
          return { success: true };
        }
        if (q.startsWith("delete from nexo_sessions")) {
          const { error } = await supabase.from("nexo_sessions").delete().eq("token_hash", String(statement.args[0]));
          if (error) throw error;
          return { success: true };
        }
        if (q.startsWith("insert into nexo_sync_documents")) {
          const [user_id,document_key,iv,ciphertext,revision,updated_at] = statement.args;
          const { data, error } = await supabase.rpc("nexo_upsert_sync_document", {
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
    const { error } = await supabase.rpc("nexo_register_user_session", {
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
  const base = "https://aihorde.net/api";
  const headers = {
    "Content-Type": "application/json",
    apikey: "0000000000",
    "Client-Agent": "NEXO:1.0:supabase-edge",
  };
  const modelResponse = await fetch(base + "/v2/status/models?type=text", { headers: { apikey: headers.apikey } });
  if (!modelResponse.ok) throw new Error("AI Horde model catalogue unavailable: " + modelResponse.status);
  const catalogue = await modelResponse.json();
  const llamaModels = (Array.isArray(catalogue) ? catalogue : [])
    .filter((item: any) => String(item.name ?? "").toLowerCase().includes("llama") && Number(item.count ?? 0) > 0)
    .sort((a: any,b: any) => Number(b.count ?? 0) - Number(a.count ?? 0));
  if (!llamaModels.length) throw new Error("No hay workers Llama disponibles en AI Horde en este momento");
  const messages = Array.isArray(input.messages) ? input.messages as Array<{role?:string;content?:string}> : [];
  const prompt = messages.map(m => {
    const role = m.role === "system" ? "INSTRUCCIONES" : m.role === "assistant" ? "NEXO" : "OPERADOR";
    return role + ":\n" + String(m.content ?? "");
  }).join("\n\n") + "\n\nNEXO:";
  const maxLength = Math.max(64, Math.min(900, Number(input.max_tokens ?? 650)));
  const submit = await fetch(base + "/v2/generate/text/async", {
    method: "POST", headers,
    body: JSON.stringify({
      prompt, models: [llamaModels[0].name],
      params: { max_length: maxLength, max_context_length: 8192, temperature: Number(input.temperature ?? 0.7), top_p: 0.9, rep_pen: 1.08 },
      r2: false, dry_run: false,
    }),
  });
  if (!submit.ok) throw new Error("AI Horde submit " + submit.status + ": " + (await submit.text()).slice(0, 300));
  const job = await submit.json();
  const id = String(job.id ?? "");
  if (!id) throw new Error("AI Horde no devolvió ID de trabajo");
  const deadline = Date.now() + 105_000;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 1800));
    const statusResponse = await fetch(base + "/v2/generate/text/status/" + encodeURIComponent(id), { headers: { apikey: headers.apikey } });
    if (!statusResponse.ok) throw new Error("AI Horde status " + statusResponse.status);
    const status = await statusResponse.json();
    if (status.faulted) throw new Error("AI Horde no pudo completar la generación");
    if (status.done) {
      const text = String(status.generations?.[0]?.text ?? "").trim();
      if (!text) throw new Error("AI Horde devolvió una respuesta vacía");
      return { response: text };
    }
  }
  await fetch(base + "/v2/generate/text/status/" + encodeURIComponent(id), { method: "DELETE", headers: { apikey: headers.apikey } }).catch(() => {});
  throw new Error("AI Horde superó el tiempo máximo de espera");
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "access-control-allow-origin":"*", "access-control-allow-methods":"GET,POST,OPTIONS",
    "access-control-allow-headers":"Content-Type, Authorization, X-Nexo-Install-Id",
  }});
  const headers = new Headers(request.headers);
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) headers.set("CF-Connecting-IP", forwarded);
  const adaptedRequest = new Request(request, { headers });
  try {
    return await worker.fetch(adaptedRequest, { DB: new D1Compat(), AI } as any);
  } catch (error) {
    console.error("NEXO Supabase Edge error", error);
    return new Response(JSON.stringify({ error: "Servicio NEXO temporalmente no disponible." }), {
      status: 503, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store" },
    });
  }
});
