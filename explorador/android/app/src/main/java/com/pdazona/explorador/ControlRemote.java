package com.pdazona.explorador;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.Principal;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.security.interfaces.RSAPublicKey;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.X509ExtendedKeyManager;
import javax.net.ssl.X509TrustManager;
import javax.security.auth.x500.X500Principal;

/**
 * Android TV Remote v2 transport dedicated to NEXO CONTROL.
 * Pairing is local-only. The client identity is generated once and kept in Android Keystore.
 */
final class ControlRemote {
    interface Listener { void onEvent(String json); }
    private static final String KEY_ALIAS = "nexo_control_remote_identity";
    private static final String PREFS = "nexo_control_remote";
    private static final int FEATURES = 1 | 2 | 4 | 32 | 64 | 512;
    private final Context context;
    private final Listener listener;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final ScheduledExecutorService volumeScheduler = Executors.newSingleThreadScheduledExecutor();
    private final Object volumeBurstLock = new Object();
    private ScheduledFuture<?> volumeBurstFuture;
    private int volumeBurstRemaining = 0;
    private volatile PairingSession pairing;
    private volatile RemoteSession remote;
    private volatile boolean closed;
    private volatile boolean connecting;

    ControlRemote(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
    }

    void startPairing(String host) {
        io.execute(() -> {
            closePairing();
            closeRemote();
            try {
                TlsConnection c = connectTls(host, 6467, 120000, true);
                PairingSession s = new PairingSession(host, c);
                pairing = s;
                sendFrame(c.out, outer(10, message(stringField(1, "atvremote"), stringField(2, "NEXO"))));
                expect(c.in, 11, "respuesta inicial del televisor");
                byte[] encoding = message(varintField(1, 3), varintField(2, 6));
                byte[] options = message(bytesField(1, encoding), varintField(3, 1));
                sendFrame(c.out, outer(20, options));
                expect(c.in, 20, "opciones de emparejamiento");
                byte[] config = message(bytesField(1, encoding), varintField(2, 1));
                sendFrame(c.out, outer(30, config));
                expect(c.in, 31, "confirmación de configuración");
                emit("code_required", "La Noblex debería mostrar un código de seis caracteres. Ingresalo aquí.", host);
            } catch (Exception e) {
                closePairing();
                emit("error", safeMessage(e, "No se pudo iniciar el emparejamiento seguro."), host);
            }
        });
    }

    void finishPairing(String rawCode) {
        io.execute(() -> {
            PairingSession s = pairing;
            if (s == null) { emit("error", "La sesión venció. Iniciá el emparejamiento otra vez.", ""); return; }
            try {
                String code = rawCode == null ? "" : rawCode.replace(" ", "").toUpperCase(java.util.Locale.ROOT);
                if (!code.matches("[0-9A-F]{6}")) throw new IllegalArgumentException("El PIN debe tener 6 caracteres hexadecimales (0–9 y A–F).");
                byte[] secret = pairingSecret((RSAPublicKey) s.conn.clientCertificate.getPublicKey(),
                        (RSAPublicKey) s.conn.serverCertificate.getPublicKey(), code);
                sendFrame(s.conn.out, outer(40, message(bytesField(1, secret))));
                expect(s.conn.in, 41, "confirmación del PIN");
                String fingerprint = fingerprint(s.conn.serverCertificate);
                prefs().edit().putString("paired_host", s.host).putString("server_fingerprint", fingerprint).putString("identity_type", "software").apply();
                closePairing();
                emit("paired", "Emparejamiento confirmado por el televisor. Iniciando el mando seguro…", s.host);
                connecting = true;
                try { connectRemoteInternal(s.host, fingerprint, true); }
                finally { connecting = false; }
            } catch (IllegalArgumentException e) {
                emit("code_error", e.getMessage(), s.host);
            } catch (Exception e) {
                closePairing();
                emit("error", safeMessage(e, "El televisor no aceptó el emparejamiento. Volvé a iniciarlo."), s.host);
            }
        });
    }

    boolean hasSavedPairing() {
        return !prefs().getString("paired_host", "").trim().isEmpty()
                && !prefs().getString("server_fingerprint", "").trim().isEmpty();
    }

    void reconnectSavedPairing() {
        String host = prefs().getString("paired_host", "").trim();
        if (!host.isEmpty()) connectPaired(host);
    }

    void connectPaired(String host) {
        if (host == null || host.trim().isEmpty() || isReady() || connecting) return;
        connecting = true;
        io.execute(() -> {
            try {
                String savedHost = prefs().getString("paired_host", "");
                String fingerprint = prefs().getString("server_fingerprint", "");
                if (!host.equals(savedHost) || fingerprint.isEmpty()) {
                    emit("pairing_required", "Este televisor todavía no está emparejado en NEXO.", host);
                    return;
                }
                connectRemoteInternal(host, fingerprint, "software".equals(prefs().getString("identity_type", "legacy")));
            } finally {
                connecting = false;
            }
        });
    }

    private void connectRemoteInternal(String host, String expectedFingerprint, boolean useSoftwareIdentity) {
        closeRemote();
        try {
            TlsConnection c = connectTls(host, 6466, 16000, useSoftwareIdentity);
            if (!expectedFingerprint.equals(fingerprint(c.serverCertificate))) {
                c.close();
                throw new SecurityException("El certificado del televisor cambió. Por seguridad, hay que emparejarlo nuevamente.");
            }
            byte[] first = readFrame(c.in);
            List<Field> outer = fields(first);
            Field configure = find(outer, 1, 2);
            if (configure == null) throw new IllegalStateException("El televisor no inició la sesión de mando.");
            int tvFeatures = (int) number(find(fields(configure.bytes), 1, 0));
            int active = FEATURES & tvFeatures;
            RemoteSession s = new RemoteSession(host, c, active);
            remote = s;
            byte[] deviceInfo = message(stringField(1, "NEXO"), stringField(2, "OpenAI"), varintField(3, 1),
                    stringField(4, android.os.Build.VERSION.RELEASE), stringField(5, "NEXO"), stringField(6, "1.0.209"));
            byte[] config = message(varintField(1, active), bytesField(2, deviceInfo));
            sendFrame(c.out, outer(1, config));
            boolean ready = false;
            while (!ready) {
                List<Field> response = fields(readFrame(c.in));
                if (find(response, 3, 2) != null) throw new IllegalStateException("El televisor rechazó la configuración del mando.");
                Field volume = find(response, 50, 2);
                if (volume != null) applyVolumeInfo(s, volume);
                Field setActive = find(response, 2, 2);
                if (setActive != null) {
                    sendFrame(c.out, outer(2, message(varintField(1, active))));
                    ready = true;
                } else {
                    Field ping = find(response, 8, 2);
                    if (ping != null) synchronized (c.out) { sendFrame(c.out, outer(9, message(varintField(1, (int) number(find(fields(ping.bytes), 1, 0)))))); }
                }
            }
            s.ready = true;
            emit("remote_ready", "Mando conectado y autenticado con la Noblex.", host);
            remoteReadLoop(s);
        } catch (Exception e) {
            closeRemote();
            if (e instanceof SecurityException || e instanceof javax.net.ssl.SSLException) {
                prefs().edit().remove("server_fingerprint").apply();
                emit("pairing_required", "La identidad guardada ya no es aceptada por el televisor. Vamos a emparejarlo otra vez.", host);
            } else {
                emit("error", safeMessage(e, "No se pudo abrir el mando seguro. Puede ser necesario emparejar nuevamente."), host);
            }
        }
    }

    private void applyVolumeInfo(RemoteSession s, Field volume) throws Exception {
        List<Field> info = fields(volume.bytes);
        s.volumeDeviceId = (int) number(find(info, 1, 0));
        s.volumeDeviceType = (int) number(find(info, 2, 0));
        Field deviceName = find(info, 3, 2);
        s.volumeDeviceName = deviceName == null ? "" : new String(deviceName.bytes, StandardCharsets.UTF_8);
        s.volumeControl = (int) number(find(info, 4, 0));
        s.volumeMin = (int) number(find(info, 5, 0));
        s.volumeMax = (int) number(find(info, 6, 0));
        s.volumeLevel = (int) number(find(info, 7, 0));
        s.volumeMuted = number(find(info, 8, 0)) != 0;
        s.volumeStateKnown = s.volumeMax > s.volumeMin && s.volumeLevel >= s.volumeMin && s.volumeLevel <= s.volumeMax;
        emit("volume", "El televisor informó su nivel de volumen.", s.host);
    }

    private void remoteReadLoop(RemoteSession s) {
        try {
            while (!closed && remote == s && !s.conn.socket.isClosed()) {
                List<Field> message = fields(readFrame(s.conn.in));
                Field ping = find(message, 8, 2);
                if (ping != null) {
                    synchronized (s.conn.out) { sendFrame(s.conn.out, outer(9, message(varintField(1, (int) number(find(fields(ping.bytes), 1, 0)))))); }
                }
                Field volume = find(message, 50, 2);
                if (volume != null) applyVolumeInfo(s, volume);
                Field imeStatus = find(message, 20, 2);
                if (imeStatus != null) {
                    List<Field> ime = fields(imeStatus.bytes);
                    s.imeFieldFocused = find(ime, 2, 2) != null;
                }
                Field imeBatch = find(message, 21, 2);
                if (imeBatch != null) {
                    List<Field> ime = fields(imeBatch.bytes);
                    s.imeCounter = (int) number(find(ime, 1, 0));
                    s.imeFieldCounter = (int) number(find(ime, 2, 0));
                }
                Field error = find(message, 3, 2);
                if (error != null) throw new IllegalStateException("El televisor cerró la sesión de mando.");
            }
        } catch (Exception e) {
            if (!closed && remote == s) {
                closeRemote();
                emit("disconnected", safeMessage(e, "Se perdió la conexión con el televisor."), s.host);
            }
        }
    }

    boolean isReady() {
        RemoteSession s = remote;
        return s != null && s.ready && !s.conn.socket.isClosed();
    }
    boolean supportsAppLinks() {
        RemoteSession s = remote;
        return s != null && s.ready && (s.activeFeatures & 512) != 0;
    }
    boolean supportsTextInput() {
        RemoteSession s = remote;
        return s != null && s.ready && (s.activeFeatures & 4) != 0 && s.imeFieldFocused;
    }
    boolean supportsAbsoluteVolume() {
        RemoteSession s = remote;
        return s != null && s.ready && !s.conn.socket.isClosed() && (s.activeFeatures & 64) != 0
                && s.volumeStateKnown && s.volumeControl == 2;
    }
    String getVolumeInfo() {
        JSONObject info = new JSONObject();
        RemoteSession s = remote;
        try {
            boolean available = s != null && s.ready && !s.conn.socket.isClosed() && s.volumeStateKnown;
            info.put("available", available);
            if (s != null && available) {
                int percent = Math.max(0, Math.min(100, Math.round((s.volumeLevel - s.volumeMin) * 100.0f / (s.volumeMax - s.volumeMin))));
                info.put("deviceId", s.volumeDeviceId);
                info.put("deviceType", s.volumeDeviceType);
                info.put("deviceName", s.volumeDeviceName);
                info.put("control", s.volumeControl);
                info.put("absolute", s.volumeControl == 2);
                info.put("min", s.volumeMin);
                info.put("max", s.volumeMax);
                info.put("level", s.volumeLevel);
                info.put("percent", percent);
                info.put("muted", s.volumeMuted);
            }
        } catch (Exception ignored) {}
        return info.toString();
    }
    boolean setVolumePercent(int percent) {
        RemoteSession s = remote;
        if (percent < 0 || percent > 100 || !supportsAbsoluteVolume() || s == null) return false;
        int target = s.volumeMin + Math.round((s.volumeMax - s.volumeMin) * (percent / 100.0f));
        return sendAbsoluteVolumeLevel(s, target);
    }
    boolean adjustVolumePercent(int delta) {
        RemoteSession s = remote;
        if (delta == 0 || !supportsAbsoluteVolume() || s == null) return false;
        int currentPercent = Math.max(0, Math.min(100, Math.round((s.volumeLevel - s.volumeMin) * 100.0f / (s.volumeMax - s.volumeMin))));
        int targetPercent = Math.max(0, Math.min(100, currentPercent + delta));
        int target = s.volumeMin + Math.round((s.volumeMax - s.volumeMin) * (targetPercent / 100.0f));
        if (target == s.volumeLevel && targetPercent != currentPercent) target = Math.max(s.volumeMin, Math.min(s.volumeMax, s.volumeLevel + Integer.signum(delta)));
        return sendAbsoluteVolumeLevel(s, target);
    }
    private boolean sendAbsoluteVolumeLevel(RemoteSession s, int level) {
        if (s == null || remote != s || !s.ready || s.conn.socket.isClosed() || s.volumeControl != 2 || !s.volumeStateKnown) return false;
        int bounded = Math.max(s.volumeMin, Math.min(s.volumeMax, level));
        try {
            synchronized (s.conn.out) {
                sendFrame(s.conn.out, outer(50, message(
                        varintField(1, s.volumeDeviceId),
                        varintField(2, bounded),
                        varintField(3, s.volumeMuted ? 1 : 0)
                )));
            }
            return true;
        } catch (Exception e) {
            closeRemote();
            emit("disconnected", "Se perdió la conexión con el televisor.", s.host);
            return false;
        }
    }

    boolean sendKey(int keyCode) {
        RemoteSession s = remote;
        if (s == null || !s.ready || s.conn.socket.isClosed()) return false;
        try {
            synchronized (s.conn.out) {
                sendFrame(s.conn.out, outer(10, message(varintField(1, keyCode), varintField(2, 3))));
            }
            return true;
        } catch (Exception e) {
            closeRemote();
            emit("disconnected", "Se perdió la conexión con el televisor.", s.host);
            return false;
        }
    }

    boolean sendKeyBurst(int keyCode, int count, int intervalMs) {
        if ((keyCode != 24 && keyCode != 25) || count < 1 || count > 50 || intervalMs < 70 || intervalMs > 250 || !isReady()) return false;
        stopVolumeBurst();
        synchronized (volumeBurstLock) {
            if (!isReady()) return false;
            volumeBurstRemaining = count;
            try {
                volumeBurstFuture = volumeScheduler.scheduleAtFixedRate(() -> {
                    if (!isReady() || !sendKey(keyCode)) {
                        stopVolumeBurst();
                        return;
                    }
                    synchronized (volumeBurstLock) {
                        volumeBurstRemaining--;
                        if (volumeBurstRemaining <= 0) {
                            ScheduledFuture<?> task = volumeBurstFuture;
                            volumeBurstFuture = null;
                            volumeBurstRemaining = 0;
                            if (task != null) task.cancel(false);
                        }
                    }
                }, 0L, intervalMs, TimeUnit.MILLISECONDS);
                return true;
            } catch (RuntimeException error) {
                volumeBurstFuture = null;
                volumeBurstRemaining = 0;
                return false;
            }
        }
    }

    boolean hasActiveVolumeBurst() {
        synchronized (volumeBurstLock) {
            return volumeBurstFuture != null && !volumeBurstFuture.isDone();
        }
    }

    boolean stopVolumeBurst() {
        synchronized (volumeBurstLock) {
            boolean active = volumeBurstFuture != null && !volumeBurstFuture.isDone();
            if (volumeBurstFuture != null) volumeBurstFuture.cancel(false);
            volumeBurstFuture = null;
            volumeBurstRemaining = 0;
            return active;
        }
    }

    boolean launchApp(String appLink) {
        RemoteSession s = remote;
        if (s == null || !s.ready || s.conn.socket.isClosed() || (s.activeFeatures & 512) == 0) return false;
        if (appLink == null || appLink.trim().isEmpty() || appLink.length() > 2048) return false;
        try {
            synchronized (s.conn.out) {
                sendFrame(s.conn.out, outer(90, message(stringField(1, appLink.trim()))));
            }
            return true;
        } catch (Exception e) {
            closeRemote();
            emit("disconnected", "Se perdió la conexión con el televisor.", s.host);
            return false;
        }
    }

    boolean sendText(String text) {
        RemoteSession s = remote;
        if (s == null || !s.ready || s.conn.socket.isClosed() || (s.activeFeatures & 4) == 0 || !s.imeFieldFocused) return false;
        if (text == null || text.trim().isEmpty() || text.length() > 240) return false;
        String clean = text.replaceAll("[\\p{Cntrl}]", "").trim();
        if (clean.isEmpty()) return false;
        try {
            int cursor = clean.length() - 1;
            byte[] textObject = message(varintField(1, cursor), varintField(2, cursor), stringField(3, clean));
            byte[] editInfo = message(varintField(1, 1), bytesField(2, textObject));
            byte[] batch = message(varintField(1, s.imeCounter), varintField(2, s.imeFieldCounter), bytesField(3, editInfo));
            synchronized (s.conn.out) { sendFrame(s.conn.out, outer(21, batch)); }
            return true;
        } catch (Exception e) {
            closeRemote();
            emit("disconnected", "Se perdió la conexión con el televisor.", s.host);
            return false;
        }
    }

    void cancel() { closePairing(); closeRemote(); }

    private void closePairing() {
        PairingSession s = pairing; pairing = null;
        if (s != null) s.conn.close();
    }
    private void closeRemote() {
        stopVolumeBurst();
        RemoteSession s = remote; remote = null;
        if (s != null) s.conn.close();
    }

    void close() {
        closed = true; cancel(); io.shutdownNow(); volumeScheduler.shutdownNow();
    }

    private void emit(String stage, String text, String host) {
        try {
            JSONObject o = new JSONObject();
            o.put("stage", stage); o.put("message", text); o.put("host", host == null ? "" : host);
            listener.onEvent(o.toString());
        } catch (Exception ignored) {}
    }

    private SharedPreferences prefs() { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    private static final class PairingSession {
        final String host; final TlsConnection conn;
        PairingSession(String host, TlsConnection conn) { this.host = host; this.conn = conn; }
    }
    private static final class RemoteSession {
        final String host; final TlsConnection conn; final int activeFeatures;
        volatile boolean ready; volatile boolean imeFieldFocused; volatile int imeCounter; volatile int imeFieldCounter;
        volatile boolean volumeStateKnown; volatile int volumeDeviceId; volatile int volumeDeviceType;
        volatile int volumeControl; volatile int volumeMin; volatile int volumeMax; volatile int volumeLevel;
        volatile boolean volumeMuted; volatile String volumeDeviceName = "";
        RemoteSession(String host, TlsConnection conn, int activeFeatures) {
            this.host = host; this.conn = conn; this.activeFeatures = activeFeatures;
        }
    }
    private static final class TlsConnection {
        final SSLSocket socket; final InputStream in; final OutputStream out; final X509Certificate serverCertificate; final X509Certificate clientCertificate;
        TlsConnection(SSLSocket socket, X509Certificate cert, X509Certificate clientCert) throws Exception {
            this.socket = socket; this.in = socket.getInputStream(); this.out = socket.getOutputStream(); this.serverCertificate = cert; this.clientCertificate = clientCert;
        }
        void close() { try { socket.close(); } catch (Exception ignored) {} }
    }

    private void ensureIdentity() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) return;
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
                .setAlgorithmParameterSpec(new java.security.spec.RSAKeyGenParameterSpec(2048, java.security.spec.RSAKeyGenParameterSpec.F4))
                .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA384, KeyProperties.DIGEST_SHA512)
                .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1, KeyProperties.SIGNATURE_PADDING_RSA_PSS)
                .setCertificateSubject(new X500Principal("CN=NEXO Control, O=NEXO, OU=Android TV Remote"))
                .setCertificateSerialNumber(new BigInteger(63, new SecureRandom()).add(BigInteger.ONE))
                .setCertificateNotBefore(new java.util.Date(System.currentTimeMillis() - 86400000L))
                .setCertificateNotAfter(new java.util.Date(System.currentTimeMillis() + 315360000000L))
                .build();
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA", "AndroidKeyStore");
        generator.initialize(spec); generator.generateKeyPair();
    }

    private X509Certificate clientCertificate() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        return (X509Certificate) ks.getCertificate(KEY_ALIAS);
    }
    private PrivateKey clientPrivateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        return (PrivateKey) ks.getKey(KEY_ALIAS, null);
    }

    private TlsConnection connectTls(String host, int port, int timeout, boolean useSoftwareIdentity) throws Exception {
        javax.net.ssl.KeyManager[] keyManagers;
        X509Certificate clientCert;
        if (useSoftwareIdentity) {
            ControlSoftwareIdentity.Identity identity = ControlSoftwareIdentity.load(context);
            javax.net.ssl.KeyManagerFactory factory = javax.net.ssl.KeyManagerFactory.getInstance(
                    javax.net.ssl.KeyManagerFactory.getDefaultAlgorithm());
            factory.init(identity.keyStore, ControlSoftwareIdentity.password());
            keyManagers = factory.getKeyManagers();
            clientCert = identity.certificate;
        } else {
            ensureIdentity();
            keyManagers = new javax.net.ssl.KeyManager[]{new ClientKeyManager()};
            clientCert = clientCertificate();
        }
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(keyManagers, new javax.net.ssl.TrustManager[]{new TrustAll()}, null);
        Socket raw = new Socket();
        try {
            raw.connect(new InetSocketAddress(host, port), 6000); raw.setTcpNoDelay(true); raw.setSoTimeout(timeout);
            SSLSocket ssl = (SSLSocket) context.getSocketFactory().createSocket(raw, host, port, true);
            // Android TV Remote v2 accepts TLS 1.2; pinning this version avoids
            // Conscrypt RSA/PSS failures observed on some Android Keystore providers.
            ssl.setEnabledProtocols(new String[]{"TLSv1.2"});
            ssl.startHandshake();
            X509Certificate server = (X509Certificate) ssl.getSession().getPeerCertificates()[0];
            return new TlsConnection(ssl, server, clientCert);
        } catch (Exception e) { try { raw.close(); } catch (Exception ignored) {} throw e; }
    }

    private final class ClientKeyManager extends X509ExtendedKeyManager {
        @Override public String chooseClientAlias(String[] types, Principal[] issuers, Socket socket) { return KEY_ALIAS; }
        @Override public String chooseEngineClientAlias(String[] types, Principal[] issuers, SSLEngine engine) { return KEY_ALIAS; }
        @Override public String[] getClientAliases(String type, Principal[] issuers) { return new String[]{KEY_ALIAS}; }
        @Override public X509Certificate[] getCertificateChain(String alias) { try { return new X509Certificate[]{clientCertificate()}; } catch (Exception e) { return null; } }
        @Override public PrivateKey getPrivateKey(String alias) { try { return clientPrivateKey(); } catch (Exception e) { return null; } }
        @Override public String[] getServerAliases(String type, Principal[] issuers) { return null; }
        @Override public String chooseServerAlias(String type, Principal[] issuers, Socket socket) { return null; }
        @Override public String chooseEngineServerAlias(String type, Principal[] issuers, SSLEngine engine) { return null; }
    }
    private static final class TrustAll implements X509TrustManager {
        @Override public void checkClientTrusted(X509Certificate[] chain, String authType) {}
        @Override public void checkServerTrusted(X509Certificate[] chain, String authType) {}
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }

    private static byte[] pairingSecret(RSAPublicKey client, RSAPublicKey server, String code) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        md.update(unsigned(client.getModulus())); md.update(unsigned(client.getPublicExponent()));
        md.update(unsigned(server.getModulus())); md.update(unsigned(server.getPublicExponent()));
        md.update(new byte[]{(byte) Integer.parseInt(code.substring(2, 4), 16), (byte) Integer.parseInt(code.substring(4, 6), 16)});
        byte[] hash = md.digest();
        if ((hash[0] & 255) != Integer.parseInt(code.substring(0, 2), 16))
            throw new IllegalArgumentException("Ese PIN no coincide con el código de la pantalla del televisor. Revisalo e intentá otra vez.");
        return hash;
    }
    private static byte[] unsigned(BigInteger n) {
        byte[] b = n.toByteArray();
        return b.length > 1 && b[0] == 0 ? java.util.Arrays.copyOfRange(b, 1, b.length) : b;
    }
    private static String fingerprint(X509Certificate cert) throws Exception {
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());
        StringBuilder b = new StringBuilder();
        for (byte v : hash) { if (b.length() > 0) b.append(':'); b.append(String.format(java.util.Locale.ROOT, "%02X", v & 255)); }
        return b.toString();
    }

    private static String safeMessage(Exception e, String fallback) {
        String m = e.getMessage();
        if (m == null || m.trim().isEmpty()) return fallback;
        if (m.contains("Trust anchor") || m.contains("handshake_failure")) return "Falló la negociación TLS con el televisor. Confirmá que Android TV Remote esté habilitado.";
        return m.length() > 220 ? m.substring(0, 220) : m;
    }

    private static final class Field {
        final int number, wire; final long value; final byte[] bytes;
        Field(int n, int w, long v, byte[] b) { number=n; wire=w; value=v; bytes=b; }
    }
    private static List<Field> fields(byte[] data) throws Exception {
        List<Field> out = new ArrayList<>(); int[] p={0};
        while (p[0] < data.length) {
            long tag=readVarint(data,p); int n=(int)(tag>>>3), w=(int)(tag&7);
            if (n<=0) throw new IllegalArgumentException("Protobuf inválido");
            if (w==0) out.add(new Field(n,w,readVarint(data,p),null));
            else if (w==2) { long len=readVarint(data,p); if(len<0||len>65536||p[0]+len>data.length) throw new IllegalArgumentException("Longitud protobuf inválida"); byte[] b=java.util.Arrays.copyOfRange(data,p[0],p[0]+(int)len);p[0]+=(int)len;out.add(new Field(n,w,0,b)); }
            else if (w==1) { p[0]+=8; if(p[0]>data.length) throw new EOFException(); }
            else if (w==5) { p[0]+=4; if(p[0]>data.length) throw new EOFException(); }
            else throw new IllegalArgumentException("Tipo protobuf no soportado");
        }
        return out;
    }
    private static long readVarint(byte[] data,int[] p) {
        long value=0; int shift=0;
        while(shift<64&&p[0]<data.length){int b=data[p[0]++]&255;value|=(long)(b&127)<<shift;if((b&128)==0)return value;shift+=7;}
        throw new IllegalArgumentException("Varint protobuf inválido");
    }
    private static Field find(List<Field> fs,int n,int wire){for(Field f:fs)if(f.number==n&&f.wire==wire)return f;return null;}
    private static long number(Field f){return f==null?0:f.value;}

    private static byte[] message(byte[]... fields) throws Exception { ByteArrayOutputStream out=new ByteArrayOutputStream();for(byte[] b:fields)out.write(b);return out.toByteArray(); }
    private static byte[] varintField(int n,long v) throws Exception { ByteArrayOutputStream out=new ByteArrayOutputStream();writeVarint(out,((long)n<<3));writeVarint(out,v);return out.toByteArray(); }
    private static byte[] bytesField(int n,byte[] value) throws Exception { ByteArrayOutputStream out=new ByteArrayOutputStream();writeVarint(out,((long)n<<3)|2);writeVarint(out,value.length);out.write(value);return out.toByteArray(); }
    private static byte[] stringField(int n,String value) throws Exception { return bytesField(n,value.getBytes(StandardCharsets.UTF_8)); }
    private static byte[] outer(int payloadField,byte[] payload) throws Exception { return message(varintField(1,2),varintField(2,200),bytesField(payloadField,payload)); }
    private static void writeVarint(OutputStream out,long v) throws Exception { while((v&~127L)!=0){out.write((int)((v&127)|128));v>>>=7;}out.write((int)v); }
    private static void sendFrame(OutputStream out,byte[] data) throws Exception { writeVarint(out,data.length);out.write(data);out.flush(); }
    private static byte[] readFrame(InputStream in) throws Exception { long len=0;int shift=0;while(shift<35){int b=in.read();if(b<0)throw new EOFException("El televisor cerró la conexión");len|=(long)(b&127)<<shift;if((b&128)==0)break;shift+=7;}if(len<0||len>65536)throw new IllegalArgumentException("Tamaño de mensaje inválido");byte[] data=new byte[(int)len];int at=0;while(at<data.length){int n=in.read(data,at,data.length-at);if(n<0)throw new EOFException("Respuesta incompleta del televisor");at+=n;}return data; }
    private static void expect(InputStream in,int field,String what) throws Exception {
        List<Field> fs=fields(readFrame(in)); Field status=find(fs,2,0);
        if(status==null||status.value!=200) throw new IllegalStateException("El televisor rechazó "+what+" (estado "+(status==null?"desconocido":status.value)+").");
        if(find(fs,field,2)==null) throw new IllegalStateException("Respuesta inesperada del televisor durante "+what+".");
    }
}
