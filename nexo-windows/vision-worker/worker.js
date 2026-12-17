const MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";
const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "Content-Type"
};
const windows = new Map();
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: HEADERS });
}
function allowed(ip) {
  const now = Date.now();
  const recent = (windows.get(ip) || []).filter(t => now - t < 60_000);
  if (recent.length >= 8) {
    windows.set(ip, recent);
    return false;
  }
  recent.push(now);
  windows.set(ip, recent);
  if (windows.size > 1500) {
    for (const [key, values] of windows) {
      if (!values.some(t => now - t < 60_000)) windows.delete(key);
    }
  }
  return true;
}
function extractAnswer(result) {
  if (typeof result === "string") return result.trim();
  if (typeof result?.response === "string") return result.response.trim();
  if (typeof result?.result?.response === "string") return result.result.response.trim();
  if (typeof result?.choices?.[0]?.message?.content === "string") return result.choices[0].message.content.trim();
  return "";
}
export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "NEXO Windows Vision", model: MODEL });
    }
    if (url.pathname !== "/api/vision" || request.method !== "POST") {
      return json({ error: "Ruta no encontrada." }, 404);
    }
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!allowed(ip)) return json({ error: "Se alcanzó el límite temporal de análisis. Esperá un minuto y probá otra vez." }, 429);
    try {
      const raw = await request.text();
      if (raw.length > 5_800_000) return json({ error: "La imagen supera el límite permitido. Probá con una foto más pequeña." }, 413);
      const body = JSON.parse(raw || "{}");
      const image = typeof body.image === "string" ? body.image : "";
      const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 1200) : "";
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
        return json({ error: "La imagen no tiene un formato válido. Usá JPG, PNG o WEBP." }, 400);
      }
      if (!prompt) return json({ error: "Escribí qué querés que observe NEXO en la fotografía." }, 400);
      const result = await env.AI.run(MODEL, {
        messages: [
          { role: "system", content: "Sos NEXO, el compañero virtual del operador. Respondé en español rioplatense, con calidez y naturalidad. Analizá la fotografía y respondé lo que pregunta el operador. Describí únicamente lo que sea visible y diferenciá observaciones de suposiciones. Si algo no se distingue, decilo. No identifiques ni confirmes la identidad de ninguna persona por su rostro, ni compares rostros para decidir quién es alguien. No infieras datos sensibles. No inventes detalles." },
          { role: "user", content: prompt }
        ],
        image,
        max_tokens: 500,
        temperature: 0.35
      });
      const reply = extractAnswer(result);
      if (!reply) return json({ error: "El modelo visual no devolvió una respuesta. Probá otra vez." }, 502);
      return json({ ok: true, reply, model: MODEL });
    } catch (error) {
      const detail = String(error?.message || error || "");
      console.error("NEXO Windows vision error:", detail.slice(0, 400));
      if (/license|accept|terms|agreement/i.test(detail)) {
        return json({ error: "El modelo visual todavía requiere aceptar la licencia de Meta en Cloudflare antes del primer uso." }, 503);
      }
      if (/quota|daily|limit|neurons|billing|capacity|busy/i.test(detail)) {
        return json({ error: "El servicio visual alcanzó temporalmente su capacidad o cuota. Volvé a intentar más tarde." }, 429);
      }
      return json({ error: "No se pudo analizar la fotografía. Probá con otra imagen." }, 502);
    }
  }
};
