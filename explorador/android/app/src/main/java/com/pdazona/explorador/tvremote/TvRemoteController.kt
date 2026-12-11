package com.pdazona.explorador.tvremote

import android.content.Context
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.Closeable

/**
 * Lifecycle owner for pairing and remote sessions. The client certificate is persisted
 * in app-private storage and survives ordinary NEXO updates.
 */
class TvRemoteController(context: Context, private val listener: (String, String) -> Unit) : Closeable {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences("nexo_tv_remote", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val main = Handler(Looper.getMainLooper())
    private val identity by lazy { AtvCertificateStore.identity(appContext) }
    private var pairing: AtvPairingSession? = null
    private var remote: AtvRemoteClient? = null
    private var host: String = prefs.getString("host", "") ?: ""

    fun savedHost(): String = host

    fun pair(hostAddress: String) {
        val address = hostAddress.trim()
        if (address.isEmpty()) { emit("error", "Ingresá la dirección IP de la TV."); return }
        host = address
        prefs.edit().putString("host", address).apply()
        scope.launch {
            closePairing()
            closeRemote()
            val savedIdentity = kotlinx.coroutines.withContext(Dispatchers.IO) { identity }
            val session = AtvPairingSession(address, savedIdentity)
            pairing = session
            emit("status", "Conectando con la TV para iniciar el emparejamiento…")
            val result = session.start("NEXO")
            if (result.isSuccess) emit("pairing_code", "La TV debería mostrar un código de seis caracteres.")
            else { pairing = null; emit("error", result.exceptionOrNull()?.message ?: "No se pudo iniciar el emparejamiento.") }
        }
    }

    fun submitCode(code: String) {
        scope.launch {
            val session = pairing
            if (session == null) { emit("error", "Primero iniciá el emparejamiento con la TV."); return@launch }
            emit("status", "Verificando el código de la TV…")
            val result = session.complete(code)
            pairing = null
            if (result.isSuccess) {
                emit("paired", "TV vinculada correctamente. Conectando control remoto…")
                connect()
            } else emit("error", result.exceptionOrNull()?.message ?: "No se pudo vincular la TV.")
        }
    }

    fun connect() {
        if (host.isBlank()) { emit("error", "Primero ingresá la IP de la TV."); return }
        scope.launch {
            closeRemote()
            val savedIdentity = kotlinx.coroutines.withContext(Dispatchers.IO) { identity }
            val client = AtvRemoteClient(host, savedIdentity,
                onPowerState = { on -> emit("power", if (on) "encendida" else "en espera") },
                onDisconnect = { reason -> emit("disconnected", reason) })
            remote = client
            emit("status", "Conectando al control remoto…")
            val result = client.connect()
            if (result.isSuccess) emit("connected", "Control local conectado a $host.")
            else { remote = null; emit("error", result.exceptionOrNull()?.message ?: "No se pudo conectar al control remoto.") }
        }
    }

    fun key(name: String) {
        val code = when (name.trim().uppercase()) {
            "UP", "ARRIBA" -> AtvKey.DPAD_UP
            "DOWN", "ABAJO" -> AtvKey.DPAD_DOWN
            "LEFT", "IZQUIERDA" -> AtvKey.DPAD_LEFT
            "RIGHT", "DERECHA" -> AtvKey.DPAD_RIGHT
            "OK", "ENTER", "SELECT" -> AtvKey.DPAD_CENTER
            "BACK", "ATRAS", "ATRÁS" -> AtvKey.BACK
            "HOME", "INICIO" -> AtvKey.HOME
            "MENU" -> AtvKey.MENU
            "VOLUP", "VOLUMEN_MAS" -> AtvKey.VOLUME_UP
            "VOLDOWN", "VOLUMEN_MENOS" -> AtvKey.VOLUME_DOWN
            "MUTE", "SILENCIO" -> AtvKey.VOLUME_MUTE
            "POWER", "APAGAR", "ENCENDER" -> AtvKey.POWER
            "PLAY", "REPRODUCIR" -> AtvKey.MEDIA_PLAY
            "PAUSE", "PAUSAR" -> AtvKey.MEDIA_PAUSE
            "STOP", "DETENER" -> AtvKey.MEDIA_STOP
            else -> { emit("error", "Comando de TV no reconocido: $name"); return }
        }
        val client = remote
        if (client?.isConnected != true) { emit("error", "La TV no está conectada. Vinculala o reconectá primero."); return }
        client.sendKey(code)
    }

    fun launchApp(name: String) {
        val link = when (name.trim().lowercase()) {
            "youtube", "youtube tv" -> "https://www.youtube.com"
            "netflix" -> "https://www.netflix.com"
            "prime video", "amazon prime" -> "https://app.primevideo.com"
            "disney", "disney+" -> "https://www.disneyplus.com"
            "spotify" -> "https://open.spotify.com"
            else -> { emit("error", "Todavía no tengo el acceso directo configurado para $name."); return }
        }
        val client = remote
        if (client?.isConnected != true) { emit("error", "La TV no está conectada. Vinculala o reconectá primero."); return }
        client.launchAppLink(link)
        emit("command", "Envié la orden para abrir $name.")
    }

    fun disconnect() { closeRemote(); emit("disconnected", "Control remoto desconectado.") }

    private fun emit(event: String, message: String) {
        main.post { listener(event, message) }
    }
    private fun closePairing() { runCatching { pairing?.close() }; pairing = null }
    private fun closeRemote() { runCatching { remote?.close() }; remote = null }
    override fun close() { closePairing(); closeRemote(); scope.cancel() }
}
