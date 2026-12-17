import { createHash } from "node:crypto";

const required = [
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_D1_DATABASE_ID",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
];
for (const key of required) {
  if (!process.env[key]) throw new Error("Falta configurar el secreto " + key);
}

const apply = process.argv.includes("--apply");
const cfToken = process.env.CLOUDFLARE_API_TOKEN;
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID;
const supabaseUrl = process.env.SUPABASE_URL.replace(/\/$/, "");
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const tables = {
  nexo_users: {
    fields: ["id","email","password_salt","password_hash","encryption_salt","created_at"],
    key: row => row.id,
    numeric: ["created_at"],
    query: "SELECT id,email,password_salt,password_hash,encryption_salt,created_at FROM nexo_users ORDER BY id",
  },
  nexo_sessions: {
    fields: ["token_hash","user_id","expires_at","created_at"],
    key: row => row.token_hash,
    numeric: ["expires_at","created_at"],
    query: "SELECT token_hash,user_id,expires_at,created_at FROM nexo_sessions ORDER BY token_hash",
  },
  nexo_sync_documents: {
    fields: ["user_id","document_key","iv","ciphertext","revision","updated_at"],
    key: row => row.user_id + ":" + row.document_key,
    numeric: ["revision","updated_at"],
    query: "SELECT user_id,document_key,iv,ciphertext,revision,updated_at FROM nexo_sync_documents ORDER BY user_id,document_key",
    conflict: "user_id,document_key",
  },
};

async function d1Query(sql) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + cfToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql, params: [] }),
    },
  );
  if (!response.ok) throw new Error("Cloudflare D1 query falló (HTTP " + response.status + ")");
  const payload = await response.json();
  if (!payload.success) throw new Error("Cloudflare D1 rechazó una consulta de exportación");
  return payload.result?.[0]?.results ?? [];
}

async function supabaseRequest(path, init = {}) {
  const response = await fetch(supabaseUrl + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 250);
    throw new Error("Supabase REST " + response.status + " en " + path.split("?")[0] + ": " + detail);
  }
  if (response.status === 204) return [];
  const text = await response.text();
  return text ? JSON.parse(text) : [];
}

function normalize(row, spec) {
  const out = {};
  for (const field of spec.fields) {
    let value = row[field] ?? null;
    if (spec.numeric.includes(field) && value !== null) value = String(value);
    if (field === "email" && value !== null) value = String(value).toLowerCase();
    out[field] = value;
  }
  return out;
}

function digest(rows, spec) {
  const canonical = rows.map(row => normalize(row, spec))
    .sort((a,b) => String(spec.key(a)).localeCompare(String(spec.key(b))));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

function reconcile(table, source, target, spec) {
  const sourceMap = new Map(source.map(row => [String(spec.key(row)), normalize(row, spec)]));
  const targetMap = new Map(target.map(row => [String(spec.key(row)), normalize(row, spec)]));
  for (const [key, row] of targetMap) {
    const sourceRow = sourceMap.get(key);
    if (!sourceRow) throw new Error("Supabase contiene una fila extra en " + table + "; se cancela para evitar mezclar datos.");
    if (JSON.stringify(sourceRow) !== JSON.stringify(row)) {
      throw new Error("Hay una fila distinta entre D1 y Supabase en " + table + "; se cancela sin sobrescribir.");
    }
  }
  return source.filter(row => !targetMap.has(String(spec.key(row))));
}

async function readSupabase(table, spec) {
  const select = spec.fields.join(",");
  return await supabaseRequest(`${table}?select=${encodeURIComponent(select)}&limit=1000`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
}

const snapshot = {};
for (const [table, spec] of Object.entries(tables)) {
  const source = await d1Query(spec.query);
  const target = await readSupabase(table, spec);
  const missing = reconcile(table, source, target, spec);
  snapshot[table] = { source, target, missing, spec };
}

console.log("NEXO D1 → Supabase: validación previa");
for (const [table, item] of Object.entries(snapshot)) {
  console.log(`- ${table}: origen=${item.source.length}, destino=${item.target.length}, pendientes=${item.missing.length}`);
}
const sourceDigest = createHash("sha256").update(
  Object.entries(snapshot).map(([table,item]) => table + ":" + digest(item.source,item.spec)).join("|")
).digest("hex");
console.log("Huella SHA-256 agregada del origen: " + sourceDigest);

if (!apply) {
  console.log("SIMULACIÓN: no se escribió ningún dato. Para aplicar, ejecutar con --apply tras revisar el destino.");
  process.exit(0);
}

for (const [table, item] of Object.entries(snapshot)) {
  const { missing, spec } = item;
  for (let i = 0; i < missing.length; i += 25) {
    const batch = missing.slice(i, i + 25).map(row => normalize(row, spec));
    const conflict = spec.conflict || spec.fields[0];
    await supabaseRequest(
      `${table}?on_conflict=${encodeURIComponent(conflict)}`,
      {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify(batch),
      },
    );
  }
}

for (const [table, item] of Object.entries(snapshot)) {
  const [finalRows, liveSource] = await Promise.all([
    readSupabase(table, item.spec),
    d1Query(item.spec.query),
  ]);
  const finalDigest = digest(finalRows, item.spec);
  const liveDigest = digest(liveSource, item.spec);
  if (finalDigest !== liveDigest || finalRows.length !== liveSource.length) {
    throw new Error("Verificación posterior falló en " + table + " o D1 cambió durante la copia. El origen sigue intacto; no se ejecutó ninguna eliminación.");
  }
  console.log(`VERIFICADO ${table}: ${finalRows.length} filas; SHA-256 ${finalDigest}`);
}
console.log("MIGRACIÓN VERIFICADA. D1 permanece intacta; no se ejecutó ninguna eliminación.");
