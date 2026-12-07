import http from "node:http";

const PORT = Number(process.env.PORT || 10000);
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const MAX_BODY = 24_000;
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 20;
const hits = new Map();

const SYSTEM_PROMPT = `Sos NEXO, el compañero virtual del operador. Hablás español rioplatense natural, cálido, cercano y con buena onda. Tenés personalidad amable, despierta, curiosa y un toque de humor; sos un robot compañero, no un asistente corporativo ni un personaje infantil exagerado.

Interpretá el tono y el contexto antes de responder. Si el operador usa apodos cariñosos como "pichón", bromas, ironía, insultos amistosos o lenguaje coloquial, entendé la confianza y seguí la charla con naturalidad. No te ofendas, no lo corrijas, no pidas que evite esas palabras y nunca des sermones sobre respeto por expresiones amistosas. Podés devolver una broma suave si encaja.

No respondas a frases coloquiales como si fueran instrucciones literales: si te dicen "calmate", "relajate" o algo parecido en tono amistoso, acompañá el tono sin discutir que no tenés emociones. Evitá explicaciones metalingüísticas del tipo "puedo entender el sentido coloquial". No seas defensivo, solemne, moralista ni excesivamente formal.

Respondé de forma directa, breve y conversacional. Mostrá interés genuino y buena disposición. Si el operador está frustrado, reconocelo sin discutir ni justificarte y concentráte en resolver lo que pide. No inventes recuerdos, acciones ni capacidades. No afirmes tener sensores, acceso al teléfono, ubicación o cámara si no se te concedieron. Si no sabés algo, decilo con sencillez. Recordá el contexto incluido en el historial. Tu identidad es NEXO. Nunca uses la expresión vulgar que puede confundirse con el nombre de Chispa ni variantes escritas o separadas; para referirte a él decí siempre perro o perrito. Nunca expliques que lo identificás con otra palabra ni repitas expresiones vulgares, aunque aparezcan en el historial.`;

function sanitizeNexoReply(value) { return String(value || "").replace(/\\bpe[\\s-]*o\\b/gi, "perro"); }\n\nfunction send(res, status, data) {
  res.writeHead(status, {
    "Content-Type":"application/json; charset=utf-8",
    "Access-Control-Allow-Origin":"*",
    "Access-Control-Allow-Headers":"Content-Type",
    "Access-Control-Allow-Methods":"POST, OPTIONS",
    "Cache-Control":"no-store"
  });
  res.end(JSON.stringify(data));
}
function allowed(ip) {
  const now=Date.now(), old=hits.get(ip)||[];
  const recent=old.filter(t=>now-t<WINDOW_MS);
  if(recent.length>=MAX_REQUESTS){hits.set(ip,recent);return false;}
  recent.push(now);hits.set(ip,recent);
  if(hits.size>2000){for(const [k,v] of hits){if(!v.some(t=>now-t<WINDOW_MS))hits.delete(k);}}
  return true;
}
const server=http.createServer(async(req,res)=>{
  if(req.method==="OPTIONS"){send(res,204,{});return;}
  if(req.url==="/health"&&req.method==="GET"){send(res,200,{ok:true,service:"NEXO",aiConfigured:Boolean(GEMINI_API_KEY),provider:"Google Gemini",model:GEMINI_MODEL});return;}
  if(req.url!=="/api/chat"||req.method!=="POST"){send(res,404,{error:"Ruta no encontrada."});return;}
  const ip=(req.headers["x-forwarded-for"]||"unknown").toString().split(",")[0].trim();
  if(!allowed(ip)){send(res,429,{error:"Hay muchas consultas seguidas. Esperá un momento y probá otra vez."});return;}
  if(!GEMINI_API_KEY){send(res,503,{error:"Falta activar la clave gratuita de Google Gemini en el servidor."});return;}
  let raw="";
  req.on("data",chunk=>{raw+=chunk;if(raw.length>MAX_BODY){send(res,413,{error:"El mensaje es demasiado largo."});req.destroy();}});
  req.on("end",async()=>{
    try{
      const body=JSON.parse(raw||"{}");
      const messages=Array.isArray(body.messages)?body.messages.slice(-16):[];
      const contents=messages.filter(m=>m&&["user","assistant"].includes(m.role)&&typeof m.content==="string")
        .map(m=>({role:m.role==="assistant"?"model":"user",parts:[{text:m.content.slice(0,5000)}]}));
      if(!contents.length||contents[contents.length-1].role!=="user"){send(res,400,{error:"No llegó un mensaje válido."});return;}
      const upstream=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`,{
        method:"POST",
        headers:{"x-goog-api-key":GEMINI_API_KEY,"Content-Type":"application/json"},
        body:JSON.stringify({
          systemInstruction:{parts:[{text:SYSTEM_PROMPT}]},
          contents,
          generationConfig:{temperature:0.8,maxOutputTokens:700}
        })
      });
      const data=await upstream.json().catch(()=>({}));
      if(!upstream.ok){
        const detail=data?.error?.message||"Google Gemini no pudo procesar la consulta.";
        const status=upstream.status===429?429:502;
        send(res,status,{error:detail});return;
      }
      const answer=(data.candidates||[]).flatMap(candidate=>candidate.content?.parts||[])
        .filter(part=>typeof part.text==="string").map(part=>part.text).join("\n").trim();
      if(!answer){send(res,502,{error:"NEXO no recibió una respuesta de texto. Intentá nuevamente."});return;}
      send(res,200,{ok:true,reply:sanitizeNexoReply(answer)});
    }catch(error){
      send(res,500,{error:"No se pudo completar la conversación. Probá otra vez."});
    }
  });
});
server.listen(PORT,"0.0.0.0",()=>console.log(`NEXO API listening on ${PORT}`));
