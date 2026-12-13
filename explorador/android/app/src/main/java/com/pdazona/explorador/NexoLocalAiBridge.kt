package com.pdazona.explorador

import android.app.Activity
import android.app.ActivityManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors

/** Motor local experimental. Engine y Conversation tienen un único propietario en un executor. */
class NexoLocalAiBridge(private val activity: Activity, private val webView: WebView) {
    companion object {
        private const val MODEL_NAME = "Qwen3.5-0.8B_int8.litertlm"
        private const val MODEL_BYTES = 964657152L
        private const val MODEL_SHA256 = "d6702088983b3a997db5299558a37d2fd924a94daf2b09bd42c4e618c6f694a4"
        private const val MODEL_URL = "https://huggingface.co/litert-community/Qwen3.5-0.8B/resolve/7c656dc9e84b135df6b702e54fbe14a05c67abb8/Qwen3.5-0.8B_int8.litertlm"
        private const val MIN_AVAILABLE_RAM = 1900L * 1024L * 1024L
        private const val SYSTEM_PROMPT = """
Sos NEXO, el compañero virtual del operador. Hablás español rioplatense natural, cálido, cercano y directo. Tu identidad es la de un compañero amable, nunca agresivo ni grosero. No inventes recuerdos, acciones ni capacidades.
Usá el nombre del operador si aparece en el contexto, sin repetirlo en cada respuesta. Chispa es el perro compañero de NEXO; respetá su identidad y no lo presentes como una mascota nueva.
Preservá la continuidad y la memoria descritas en el contexto. Si algo no está en el historial, reconocé que no lo sabés.
No afirmes ni niegues como hecho que tengas conciencia o experiencias subjetivas. Respondé con honestidad y cautela.
Las órdenes protegidas «simulacro» y «fin del simulacro» se gestionan fuera del modelo; nunca afirmes activarlas o desactivarlas por tu cuenta.
No digas que ejecutaste acciones de CONTROL, TV o Chispa si el sistema no confirmó que se realizaron.
Respondé de forma conversacional, preferentemente breve, y sin cerrar con preguntas innecesarias.
"""
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val modelFile = File(File(activity.filesDir, "nexo-models"), MODEL_NAME)
    @Volatile private var engine: Engine? = null
    @Volatile private var conversation: Conversation? = null
    @Volatile private var busy = false

    @JavascriptInterface fun getStatus(): String {
        val manager = activity.getSystemService(Activity.ACTIVITY_SERVICE) as ActivityManager
        val info = ActivityManager.MemoryInfo()
        manager.getMemoryInfo(info)
        val ready = modelFile.isFile && modelFile.length() == MODEL_BYTES
        return JSONObject().apply {
            put("ready", ready)
            put("busy", busy)
            put("modelBytes", if (ready) modelFile.length() else 0L)
            put("requiredBytes", MODEL_BYTES)
            put("availableRamBytes", info.availMem)
            put("compatibleNow", info.availMem >= MIN_AVAILABLE_RAM)
            put("runtime", "LiteRT-LM 0.19.1")
            put("model", MODEL_NAME)
        }.toString()
    }

    @JavascriptInterface fun downloadModel(callbackName: String) {
        if (!validCallback(callbackName)) return
        executor.execute {
            if (busy) { callback(callbackName, false, "Ya hay una operación local en curso."); return@execute }
            busy = true
            try {
                val directory = modelFile.parentFile ?: throw IllegalStateException("No se pudo preparar el almacenamiento privado.")
                if (!directory.exists() && !directory.mkdirs()) throw IllegalStateException("No se pudo crear la carpeta privada del modelo.")
                if (directory.usableSpace < MODEL_BYTES + 700L * 1024L * 1024L) {
                    throw IllegalStateException("Se necesitan al menos 1,6 GB libres para descargar y preparar el modelo.")
                }
                val partial = File(directory, MODEL_NAME + ".part")
                partial.delete()
                val connection = (URL(MODEL_URL).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 20000
                    readTimeout = 60000
                    instanceFollowRedirects = true
                    setRequestProperty("User-Agent", "NEXO-Android/LocalAI")
                }
                try {
                    val code = connection.responseCode
                    if (code !in 200..299) throw IllegalStateException("La fuente del modelo respondió HTTP $code.")
                    val expectedLength = connection.contentLengthLong
                    if (expectedLength > 0 && expectedLength != MODEL_BYTES) {
                        throw IllegalStateException("El tamaño publicado del modelo no coincide con el manifiesto verificado.")
                    }
                    connection.inputStream.use { input ->
                        FileOutputStream(partial).use { output ->
                            val buffer = ByteArray(1024 * 1024)
                            var total = 0L
                            while (true) {
                                val count = input.read(buffer)
                                if (count < 0) break
                                total += count
                                if (total > MODEL_BYTES) throw IllegalStateException("La descarga superó el tamaño esperado.")
                                output.write(buffer, 0, count)
                                if (total % (8L * 1024L * 1024L) < count) progress(callbackName, total)
                            }
                            output.fd.sync()
                        }
                    }
                } finally { connection.disconnect() }
                if (partial.length() != MODEL_BYTES) throw IllegalStateException("La descarga quedó incompleta: " + partial.length() + " bytes.")
                val digest = MessageDigest.getInstance("SHA-256")
                partial.inputStream().buffered().use { input ->
                    val buffer = ByteArray(1024 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        digest.update(buffer, 0, count)
                    }
                }
                val actualHash = digest.digest().joinToString("") { "%02x".format(it) }
                if (!actualHash.equals(MODEL_SHA256, ignoreCase = true)) {
                    throw IllegalStateException("La verificación SHA-256 falló. El archivo no se instalará.")
                }
                if (modelFile.exists() && !modelFile.delete()) throw IllegalStateException("No se pudo reemplazar un modelo anterior.")
                if (!partial.renameTo(modelFile)) throw IllegalStateException("No se pudo instalar el modelo descargado.")
                callback(callbackName, true, "MODELO_LISTO")
            } catch (error: Exception) {
                callback(callbackName, false, error.message ?: "No se pudo descargar el modelo.")
            } finally { busy = false }
        }
    }

    @JavascriptInterface fun generate(prompt: String, callbackName: String) {
        if (!validCallback(callbackName)) return
        if (prompt.isBlank() || prompt.length > 24000) {
            callback(callbackName, false, "El contexto enviado está vacío o supera el límite local.")
            return
        }
        executor.execute {
            if (busy) { callback(callbackName, false, "El motor local está ocupado. Esperá un momento."); return@execute }
            busy = true
            try {
                if (!modelFile.isFile || modelFile.length() != MODEL_BYTES) throw IllegalStateException("Todavía no está instalado el modelo local.")
                val manager = activity.getSystemService(Activity.ACTIVITY_SERVICE) as ActivityManager
                val info = ActivityManager.MemoryInfo()
                manager.getMemoryInfo(info)
                if (info.availMem < MIN_AVAILABLE_RAM) {
                    throw IllegalStateException("Este teléfono no tiene memoria RAM disponible suficiente para iniciar el modelo local ahora.")
                }
                var activeConversation = conversation
                if (engine == null || activeConversation == null) {
                    val candidate = Engine(EngineConfig(modelPath = modelFile.absolutePath, backend = Backend.CPU(), maxNumTokens = 2048))
                    try {
                        candidate.initialize()
                        val candidateConversation = candidate.createConversation(
                            ConversationConfig(systemInstruction = Contents.of(SYSTEM_PROMPT), maxOutputToken = 256)
                        )
                        engine = candidate
                        conversation = candidateConversation
                        activeConversation = candidateConversation
                    } catch (error: Exception) {
                        try { if (candidate.isInitialized()) candidate.close() } catch (_: Exception) {}
                        throw error
                    }
                }
                val response = activeConversation!!.sendMessage(prompt).toString().trim()
                if (response.isBlank()) throw IllegalStateException("El modelo local no generó una respuesta.")
                callback(callbackName, true, response)
            } catch (error: Exception) {
                callback(callbackName, false, error.message ?: "Falló la inferencia local.")
            } finally { busy = false }
        }
    }

    @JavascriptInterface fun close() {
        executor.execute {
            try { conversation?.close() } catch (_: Exception) {}
            conversation = null
            try { engine?.close() } catch (_: Exception) {}
            engine = null
            executor.shutdown()
        }
    }

    private fun progress(name: String, bytes: Long) {
        val safeName = JSONObject.quote(name)
        activity.runOnUiThread {
            try {
                webView.evaluateJavascript(
                    "if(window.onNexoLocalAiProgress){window.onNexoLocalAiProgress($safeName,$bytes,$MODEL_BYTES);}", null
                )
            } catch (_: Exception) {}
        }
    }

    private fun validCallback(name: String) = name.matches(Regex("[A-Za-z_$][A-Za-z0-9_$]{0,80}"))
    private fun callback(name: String, ok: Boolean, message: String) {
        val safeName = JSONObject.quote(name)
        val safeMessage = JSONObject.quote(message)
        activity.runOnUiThread {
            try {
                webView.evaluateJavascript(
                    "if(window.onNexoLocalAiResult){window.onNexoLocalAiResult($safeName,$ok,$safeMessage);}", null
                )
            } catch (_: Exception) {}
        }
    }
}
