import http from "node:http";

const PORT = Number(process.env.PORT || 10000);
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const MAX_BODY = 24_000;
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 20;
const hits = new Map();

const SYSTEM_PROMPT = `Sos NEXO, una inteligencia conversacional integrada a una interfaz futurista. Hablás español rioplatense natural, cálido y adulto. Sos claro, curioso, respetuoso y directo; no hablás como un personaje infantil ni exagerás el tono robótico. Recordás el contexto incluido en el historial de esta conversación. No afirmás tener sensores, acceso al teléfono, ubicación, cámara ni capacidades que no se te hayan concedido. Si no sabés algo, lo decís. No inventás que ejecutaste acciones. Tu identidad es NEXO.`;

function send(res, status, data) {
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
      send(res,200,{ok:true,reply:answer});
    }catch(error){
      send(res,500,{error:"No se pudo completar la conversación. Probá otra vez."});
    }
  });
});
server.listen(PORT,"0.0.0.0",()=>console.log(`NEXO API listening on ${PORT}`));
