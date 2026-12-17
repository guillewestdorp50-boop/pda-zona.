const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "Content-Type"
};
const windows = new Map<string, number[]>();
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: HEADERS });
}
function allowed(ip: string) {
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

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  const url = new URL(request.url);
  const prefix = "/functions/v1/nexo-vision";
  const route = url.pathname.startsWith(prefix) ? (url.pathname.slice(prefix.length) || "/") : url.pathname;
  if (request.method === "GET" && route === "/health") {
    return json({ ok: true, service: "NEXO Vision", provider: "OpenRouter Free Models Router", model: "openrouter/free" });
  }
  if (route !== "/api/vision" || request.method !== "POST") return json({ error: "Ruta no encontrada." }, 404);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!allowed(ip)) return json({ error: "Se alcanzó el límite temporal de análisis. Esperá un minuto y probá otra vez." }, 429);
  const apiKey = Deno.env.get("OPENROUTER_API_KEY");
  if (!apiKey) return json({ error: "El servicio visual todavía no está configurado." }, 503);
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
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://guillewestdorp50-boop.github.io",
        "X-Title": "NEXO Vision",
      },
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({
        model: "openrouter/free",
        messages: [
          { role: "system", content: "Sos NEXO, el compañero virtual del operador. Respondé en español rioplatense, con calidez y naturalidad. Analizá la fotografía y respondé lo que pregunta el operador. Describí únicamente lo que sea visible y diferenciá observaciones de suposiciones. Si algo no se distingue, decilo. No identifiques ni confirmes la identidad de ninguna persona por su rostro, ni compares rostros para decidir quién es alguien. No infieras datos sensibles. No inventes detalles." },
          { role: "user", content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: image, detail: "auto" } },
          ]},
        ],
        max_tokens: 500,
        temperature: 0.35,
      }),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 350);
      return json({ error: response.status === 429
        ? "El cupo gratuito de análisis visual está temporalmente agotado. Probá más tarde."
        : "El proveedor visual no pudo completar el análisis. Probá otra vez." }, response.status === 429 ? 429 : 502);
    }
    const result = await response.json();
    const reply = result?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) return json({ error: "El modelo visual no devolvió una respuesta. Probá otra vez." }, 502);
    return json({ ok: true, reply: reply.trim(), model: result.model || "openrouter/free" });
  } catch (error) {
    console.error("NEXO Vision error:", String((error as Error)?.message || error).slice(0, 350));
    return json({ error: "No se pudo analizar la fotografía. Probá con otra imagen." }, 502);
  }
});
