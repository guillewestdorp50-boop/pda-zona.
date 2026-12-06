package com.pdazona.explorador

import android.app.Activity
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.withContext
import java.util.concurrent.Executors
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import android.os.StatFs

/**
 * Motor local experimental de NEXO.
 * Los mensajes se procesan en el dispositivo; el modo local no hace fallback remoto.
 */
class NexoLocalAiBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    companion object {
        private const val MODEL_URL = "https://huggingface.co/litert-community/Qwen3-0.6B/resolve/f2619f9c7418f43402fbd74a018c507caa33f1c7/Qwen3-0.6B_dynamic_wi4b32_afp32.litertlm"
        private const val MODEL_NAME = "nexo-qwen3-0.6b-int4.litertlm"
        private const val MODEL_BYTES = 344671744L
        private const val MODEL_SHA256 = "03e7da1eb1108b50dffaa9bb52cc7bcbad2eb0c66ca990267f480c1e545d2856"
    }

    private val engineDispatcher = Executors.newSingleThreadExecutor { runnable -> Thread(runnable, "nexo-local-engine") }.asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + engineDispatcher)
    private val modelFile = File(activity.filesDir, MODEL_NAME)
    private val verifiedMarker = File(activity.filesDir, "$MODEL_NAME.sha256")
    @Volatile private var engine: Engine? = null
    @Volatile private var conversation: Conversation? = null
    @Volatile private var busy = false

    @JavascriptInterface
    fun getStatus() {
        val verified = try { verifiedMarker.isFile && verifiedMarker.readText().trim() == MODEL_SHA256 } catch (_: Exception) { false }
        val exists = verified && modelFile.isFile && modelFile.length() == MODEL_BYTES
        post("onLocalAIStatus", exists.toString())
    }

    @JavascriptInterface
    fun downloadModel() {
        scope.launch {
            try {
                withContext(Dispatchers.IO) {
                    val freeBytes = StatFs(activity.filesDir.path).availableBytes
                    if (freeBytes < 700L * 1024L * 1024L) throw IllegalStateException("Necesitás al menos 700 MB libres para instalar el motor local.")
                    val partial = File(activity.filesDir, "$MODEL_NAME.part")
                    partial.delete()
                    modelFile.delete()
                    verifiedMarker.delete()
                    val connection = (URL(MODEL_URL).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 20000
                        readTimeout = 60000
                        instanceFollowRedirects = true
                        setRequestProperty("User-Agent", "NEXO-Android-LocalAI")
                        setRequestProperty("Accept-Encoding", "identity")
                    }
                    try {
                        connection.connect()
                        val status = connection.responseCode
                        if (status != HttpURLConnection.HTTP_OK) {
                            throw IllegalStateException("Descarga del modelo: HTTP $status")
                        }
                        val total = connection.contentLengthLong
                        if (total > 0 && total != MODEL_BYTES) throw IllegalStateException("El tamaño del modelo no coincide con la versión verificada.")
                        var downloadedBytes = 0L
                        val digest = MessageDigest.getInstance("SHA-256")
                        connection.inputStream.use { input ->
                            partial.outputStream().buffered().use { output ->
                                val buffer = ByteArray(1024 * 1024)
                                var count: Int
                                var copied = 0L
                                var lastPercent = -1
                                while (input.read(buffer).also { count = it } >= 0) {
                                    if (count == 0) continue
                                    output.write(buffer, 0, count)
                                    digest.update(buffer, 0, count)
                                    copied += count
                                    downloadedBytes += count
                                    if (total > 0) {
                                        val percent = ((copied * 100) / total).toInt().coerceIn(0, 100)
                                        if (percent != lastPercent) {
                                            lastPercent = percent
                                            post("onLocalModelProgress", percent.toString())
                                        }
                                    }
                                }
                            }
                        }
                        if (downloadedBytes != MODEL_BYTES || partial.length() != MODEL_BYTES) {
                            throw IllegalStateException("La descarga del modelo quedó incompleta.")
                        }
                        val actualHash = digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
                        if (actualHash != MODEL_SHA256) {
                            throw IllegalStateException("La verificación SHA-256 del modelo falló.")
                        }
                        if (!partial.renameTo(modelFile)) {
                            throw IllegalStateException("No se pudo guardar el modelo en el teléfono.")
                        }
                        verifiedMarker.writeText(MODEL_SHA256)
                    } finally {
                        connection.disconnect()
                    }
                }
                post("onLocalModelDownloaded", "true")
            } catch (error: Exception) {
                File(activity.filesDir, "$MODEL_NAME.part").delete()
                modelFile.delete()
                verifiedMarker.delete()
                post("onLocalModelDownloaded", JSONObject.quote(error.message ?: "Falló la descarga"))
            }
        }
    }

    @JavascriptInterface
    fun loadModel(systemInstruction: String) {
        scope.launch {
            try {
                withContext(engineDispatcher) {
                    if (!modelFile.isFile) throw IllegalStateException("Primero hay que descargar el modelo.")
                    conversation?.close()
                    conversation = null
                    engine?.close()
                    engine = null
                    val cacheDirectory = File(activity.cacheDir, "nexo-litert-cache")
                    cacheDirectory.mkdirs()
                    val newEngine = Engine(
                        EngineConfig(
                            modelPath = modelFile.absolutePath,
                            backend = Backend.CPU(),
                            maxNumTokens = 1024,
                            cacheDir = cacheDirectory.absolutePath
                        )
                    )
                    newEngine.initialize()
                    val newConversation = newEngine.createConversation(
                        ConversationConfig(
                            systemInstruction = Contents.of(systemInstruction),
                            extraContext = mapOf("enable_thinking" to false),
                            maxOutputToken = 256
                        )
                    )
                    engine = newEngine
                    conversation = newConversation
                }
                post("onLocalAILoaded", "true")
            } catch (error: Exception) {
                post("onLocalAILoaded", JSONObject.quote(error.message ?: "No se pudo iniciar el motor local"))
            }
        }
    }

    @JavascriptInterface
    fun sendMessage(prompt: String) {
        scope.launch {
            if (busy) {
                post("onLocalAIError", JSONObject.quote("El motor local ya está procesando otra solicitud."))
                return@launch
            }
            val active = conversation
            if (active == null) {
                post("onLocalAIError", JSONObject.quote("El motor local todavía no está iniciado."))
                return@launch
            }
            busy = true
            try {
                val reply = withTimeout(120_000L) {
                    withContext(engineDispatcher) {
                        val output = StringBuilder()
                        active.sendMessageAsync(
                            prompt,
                            extraContext = mapOf("enable_thinking" to false),
                            maxOutputToken = 256
                        ).collect { message ->
                            val chunk = message.toString()
                            if (chunk.isNotBlank()) output.append(chunk)
                        }
                        output.toString().trim()
                    }
                }
                if (reply.isBlank()) throw IllegalStateException("El motor local no generó una respuesta.")
                post("onLocalAIReply", JSONObject.quote(reply))
            } catch (error: TimeoutCancellationException) {
                post("onLocalAIError", JSONObject.quote("El motor local superó los 120 segundos. Reintentá el mensaje."))
            } catch (error: Exception) {
                post("onLocalAIError", JSONObject.quote(error.message ?: "Falló la respuesta local"))
            } finally {
                busy = false
            }
        }
    }

    @JavascriptInterface
    fun shutdown() {
        scope.launch {
            try { conversation?.close() } catch (_: Exception) {}
            conversation = null
            try { engine?.close() } catch (_: Exception) {}
            engine = null
        }
    }

    fun destroy() {
        scope.launch {
            try { conversation?.close() } catch (_: Exception) {}
            conversation = null
            try { engine?.close() } catch (_: Exception) {}
            engine = null
            scope.cancel()
            engineDispatcher.close()
        }
    }

    private fun post(callback: String, value: String) {
        val script = "if(window.$callback)window.$callback($value)"
        webView.post { webView.evaluateJavascript(script, null) }
    }
}
