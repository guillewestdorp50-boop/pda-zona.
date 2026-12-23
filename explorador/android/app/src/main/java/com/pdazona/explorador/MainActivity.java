package com.pdazona.explorador;
import android.app.Activity;
import android.app.AlertDialog;
import android.text.InputType;
import android.widget.EditText;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.security.KeyStore;
import java.security.SecureRandom;
import android.Manifest;
import android.content.pm.PackageManager;
import android.speech.RecognizerIntent;
import android.media.MediaRecorder;
import android.media.AudioRecord;
import android.media.AudioFormat;
import android.media.MediaPlayer;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import android.speech.SpeechRecognizer;
import android.speech.RecognitionListener;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.ContentValues;
import android.content.SharedPreferences;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.os.Handler;
import android.os.Looper;
import android.os.Environment;
import android.provider.Settings;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.ValueCallback;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import androidx.webkit.WebViewAssetLoader;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.File;
import java.util.Locale;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
public class MainActivity extends Activity {
    private WebView webView;
    private static final int REQUEST_CREATE_NEXO_BACKUP = 9402;
    private static final int REQUEST_NEXO_VISION_IMAGE = 9404;
    private String pendingVisionPrompt = "";
    private Uri pendingVisionImageUri;
    private static final int REQUEST_OPEN_NEXO_BACKUP = 9403;
    private ValueCallback<Uri[]> pendingNexoBackupPicker;
    private volatile String pendingNexoBackupContent = null;
    private String pendingNexoBackupFilename = null;
    private ControlDiscovery controlDiscovery;
    private ControlRemote controlRemote;
    private boolean controlActivityResumed = false;
    private final Handler controlReconnectHandler = new Handler(Looper.getMainLooper());
    private final Runnable controlReconnectRunnable = new Runnable() {
        @Override public void run() {
            if (!controlActivityResumed || controlRemote == null) return;
            if (!controlRemote.isReady() && controlRemote.hasSavedPairing()) controlRemote.reconnectSavedPairing();
            controlReconnectHandler.postDelayed(this, 5000L);
        }
    };
    private PermissionRequest pendingAudioPermissionRequest;
    private AudioRecord nativeAudioRecorder;
    private File nativeAudioRawFile;
    private File nativeAudioFile;
    private Thread nativeAudioCaptureThread;
    private volatile boolean nativeAudioCaptureActive = false;
    private volatile boolean nativeAudioSendRequested = false;
    private volatile boolean nativeAudioCancelled = false;
    private SpeechRecognizer nativeAudioRecognizer;
    private ParcelFileDescriptor nativeAudioSource;
    private static final int NEXO_VOICE_SAMPLE_RATE = 16000;
    private boolean pendingNativeAudioStart = false;
    private SpeechRecognizer speechRecognizer;
    private final Handler voiceHandler = new Handler(Looper.getMainLooper());
    private final StringBuilder voiceTranscript = new StringBuilder();
    private boolean voiceSessionActive = false;
    private boolean voiceRestartPending = false;
    private boolean voiceSpeechInProgress = false;
    private boolean voiceStopRequested = false;
    private boolean voiceRecognizerListening = false;
    private static final long VOICE_RESTART_DELAY_MS = 250L;
    private final Runnable restartVoiceRunnable = () -> {
        voiceRestartPending = false;
        if (voiceSessionActive && !voiceStopRequested && speechRecognizer != null) {
            try {
                voiceRecognizerListening = true;
                speechRecognizer.startListening(createVoiceIntent());
            } catch (Exception ignored) {
                voiceRecognizerListening = false;
                scheduleVoiceRestart();
            }
        }
    };
    private TextToSpeech tts;
    private Voice previewRestoreVoice = null;
    private MediaPlayer replyPlayer;
    private File activeReplyFile;
    private String activeReplyId = "";
    private final Handler replyHandler = new Handler(Looper.getMainLooper());
    private final Runnable replyProgress = new Runnable() { @Override public void run() { if (replyPlayer != null && replyPlayer.isPlaying()) { callAudioCallback("onNexoReplyProgress", JSONObject.quote(activeReplyId) + "," + replyPlayer.getCurrentPosition() + "," + replyPlayer.getDuration()); replyHandler.postDelayed(this, 250); } } };
    private boolean ttsReady = false;
    private String pendingSpeech = null;
    private DownloadManager downloadManager;
    private long activeDownloadId = -1;
    private final Handler updateDownloadHandler = new Handler(Looper.getMainLooper());
    private final Runnable updateDownloadPoll = new Runnable() {
        @Override public void run() {
            long id = activeDownloadId;
            if (id <= 0) return;
            checkUpdateDownload(id);
            if (activeDownloadId == id) updateDownloadHandler.postDelayed(this, 900);
        }
    };
    private BroadcastReceiver downloadReceiver;
    private boolean releaseCheckInProgress = false;
    private long cachedReleaseCheckAt = 0L;
    private String cachedReleaseResult = null;
    private final List<String> pendingReleaseCallbacks = new ArrayList<>();
    private void notifyNexoBackupSaved(boolean ok, String message) {
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(
                "window.onNexoBackupSaved && window.onNexoBackupSaved(" + ok + "," + JSONObject.quote(message) + ");",
                null
            );
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_NEXO_VISION_IMAGE) {
            Uri selected = resultCode == RESULT_OK && data != null ? data.getData() : null;
            if (selected == null) {
                notifyVisionResult(false, pendingVisionPrompt, "No se seleccionó ninguna imagen.");
            } else {
                pendingVisionImageUri = selected;
                try {
                    byte[] previewBytes = prepareVisionJpeg(selected);
                    String preview = "data:image/jpeg;base64," + Base64.encodeToString(previewBytes, Base64.NO_WRAP);
                    runOnUiThread(() -> {
                        if (webView != null) webView.evaluateJavascript(
                            "window.onNexoVisionImagePicked && window.onNexoVisionImagePicked(" + JSONObject.quote(preview) + ");", null
                        );
                    });
                } catch (Exception error) {
                    notifyVisionResult(false, pendingVisionPrompt, error.getMessage() == null ? "No se pudo preparar la vista previa." : error.getMessage());
                }
            }
            return;
        }
        if (requestCode == REQUEST_OPEN_NEXO_BACKUP) {
            ValueCallback<Uri[]> callback = pendingNexoBackupPicker;
            pendingNexoBackupPicker = null;
            if (callback != null) {
                Uri selected = resultCode == RESULT_OK && data != null ? data.getData() : null;
                callback.onReceiveValue(selected == null ? null : new Uri[]{selected});
            }
            return;
        }
        if (requestCode != REQUEST_CREATE_NEXO_BACKUP) return;
        String content = pendingNexoBackupContent;
        pendingNexoBackupContent = null;
        pendingNexoBackupFilename = null;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            notifyNexoBackupSaved(false, "Guardado cancelado. No se creó ningún archivo.");
            return;
        }
        try {
            Uri destination = data.getData();
            java.io.OutputStream output = getContentResolver().openOutputStream(destination, "w");
            if (output == null) throw new IllegalStateException("Android no pudo abrir el destino elegido.");
            try (java.io.BufferedWriter writer = new java.io.BufferedWriter(
                    new java.io.OutputStreamWriter(output, StandardCharsets.UTF_8))) {
                writer.write(content);
                writer.flush();
            }
            notifyNexoBackupSaved(true, "Archivo guardado en la ubicación que elegiste.");
        } catch (Exception error) {
            notifyNexoBackupSaved(false, error.getMessage() == null ? "No se pudo escribir en la ubicación elegida." : error.getMessage());
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        );
        String savedTtsEngine = getPreferences(MODE_PRIVATE).getString("nexo_tts_engine", "");
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int result = tts.setLanguage(new Locale("es", "AR"));
                if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(new Locale("es", "ES"));
                }
                tts.setSpeechRate(0.88f);
                tts.setPitch(1.0f);
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String utteranceId) {
                        if ("exploradores-voice".equals(utteranceId)) notifyNexoSpeech("onNativeSpeechStart");
                    }
                    @Override public void onDone(String utteranceId) {
                        if ("exploradores-preview".equals(utteranceId)) {
                            runOnUiThread(() -> { if (tts != null && previewRestoreVoice != null) tts.setVoice(previewRestoreVoice); previewRestoreVoice = null; });
                        }
                        if ("exploradores-voice".equals(utteranceId)) notifyNexoSpeech("onNativeSpeechDone");
                        if (utteranceId != null && utteranceId.startsWith("nexo-reply:")) onReplySynthesisDone(utteranceId.substring("nexo-reply:".length()));
                    }
                    @Override public void onError(String utteranceId) {
                        if ("exploradores-preview".equals(utteranceId)) {
                            runOnUiThread(() -> { if (tts != null && previewRestoreVoice != null) tts.setVoice(previewRestoreVoice); previewRestoreVoice = null; });
                        }
                        if ("exploradores-voice".equals(utteranceId)) notifyNexoSpeech("onNativeSpeechDone");
                        if (utteranceId != null && utteranceId.startsWith("nexo-reply:")) onReplySynthesisError(utteranceId.substring("nexo-reply:".length()));
                    }
                });
                // Recuperar la voz elegida; si no existe, conservar el perfil anterior como predeterminado.
                String preferredVoice = getPreferences(MODE_PRIVATE).getString("nexo_tts_voice", "");
                boolean selected = false;
                if (tts.getVoices() != null) {
                    for (Voice voice : tts.getVoices()) {
                        if (voice.getName() != null && voice.getName().equals(preferredVoice)) {
                            tts.setVoice(voice);
                            selected = true;
                            break;
                        }
                    }
                    if (!selected) {
                        for (Voice voice : tts.getVoices()) {
                            if (voice.getLocale() != null
                                && "es".equalsIgnoreCase(voice.getLocale().getLanguage())
                                && voice.getName() != null
                                && voice.getName().toLowerCase(Locale.ROOT).startsWith("es-us-x-esd")) {
                                tts.setVoice(voice);
                                break;
                            }
                        }
                    }
                }
                ttsReady = true;
                if (pendingSpeech != null && !pendingSpeech.trim().isEmpty()) {
                    tts.speak(pendingSpeech, TextToSpeech.QUEUE_FLUSH, null, "exploradores-voice");
                    pendingSpeech = null;
                }
            }
        }, savedTtsEngine.isEmpty() ? null : savedTtsEngine);
        downloadManager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        activeDownloadId = getPreferences(MODE_PRIVATE).getLong("active_download_id", -1);
        downloadReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
                long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                checkUpdateDownload(id);
            }
        };
        IntentFilter downloadFilter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(downloadReceiver, downloadFilter, Context.RECEIVER_EXPORTED);
        else registerReceiver(downloadReceiver, downloadFilter);
        if (activeDownloadId > 0) updateDownloadHandler.post(updateDownloadPoll);
        webView = new WebView(this);
        setContentView(webView);
        controlRemote = new ControlRemote(this, payload -> {
            String quoted = JSONObject.quote(payload);
            runOnUiThread(() -> {
                WebView target = webView;
                if (target != null) target.evaluateJavascript(
                    "(function(){var f=document.getElementById('nexoControlFrame');if(f&&f.contentWindow){f.contentWindow.postMessage({channel:'nexo.control.v1',type:'control:pairing-event',payload:JSON.parse(" + quoted + ")},'*');}})();", null);
            });
        });
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        // Chispa debe poder emitir el ladrido cuando llega su animación, sin otro toque del usuario.
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        webView.addJavascriptInterface(new SpeechBridge(), "AndroidSpeech");
        webView.addJavascriptInterface(new VisionBridge(), "AndroidVision");
        webView.addJavascriptInterface(new AudioBridge(), "AndroidAudio");
        webView.addJavascriptInterface(new AppBridge(), "AndroidApp");
        webView.addJavascriptInterface(new UpdateBridge(), "AndroidUpdater");
        webView.addJavascriptInterface(new ControlBridge(), "AndroidControl");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (pendingNexoBackupPicker != null) {
                    pendingNexoBackupPicker.onReceiveValue(null);
                    pendingNexoBackupPicker = null;
                }
                pendingNexoBackupPicker = filePathCallback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/json", "text/plain"});
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivityForResult(intent, REQUEST_OPEN_NEXO_BACKUP);
                    return true;
                } catch (Exception error) {
                    pendingNexoBackupPicker = null;
                    filePathCallback.onReceiveValue(null);
                    Toast.makeText(MainActivity.this, "No se pudo abrir el selector de archivos.", Toast.LENGTH_LONG).show();
                    return false;
                }
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean audioRequested = false;
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) audioRequested = true;
                    }
                    if (!audioRequested) { request.deny(); return; }
                    if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        pendingAudioPermissionRequest = request;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 411);
                    }
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingAudioPermissionRequest == request) pendingAudioPermissionRequest = null;
            }
        });
        WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();
        webView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                return assetLoader.shouldInterceptRequest(Uri.parse(url));
            }
        });
        webView.loadUrl("https://appassets.androidplatform.net/assets/robot.html");
    }
    private void callVoiceCallback(String functionName, String value) {
        if (webView == null) return;
        String payload = JSONObject.quote(value == null ? "" : value);
        runOnUiThread(() -> webView.evaluateJavascript("if(window." + functionName + ")window." + functionName + "(" + payload + ")", null));
    }
    private Intent createVoiceIntent() {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-AR");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "es-AR");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        return intent;
    }
    private void scheduleVoiceRestart() {
        if (!voiceSessionActive || voiceRestartPending) return;
        voiceRestartPending = true;
        voiceHandler.postDelayed(restartVoiceRunnable, VOICE_RESTART_DELAY_MS);
    }
    private void startVoiceRecognition() {
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 410);
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            callVoiceCallback("onNativeSpeechError", "El reconocimiento de voz no está disponible en este dispositivo.");
            return;
        }
        stopVoiceSession(false);
        voiceTranscript.setLength(0);
        voiceSessionActive = true;
        voiceSpeechInProgress = false;
        voiceStopRequested = false;
        voiceRecognizerListening = false;
        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
        speechRecognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle params) {
                voiceRecognizerListening = true;
                callVoiceCallback("onNativeSpeechStatus", "ESCUCHANDO");
            }
            @Override public void onBeginningOfSpeech() {
                voiceSpeechInProgress = true;
                callVoiceCallback("onNativeSpeechStatus", "ESCUCHANDO");
            }
            @Override public void onRmsChanged(float rmsdB) {}
            @Override public void onBufferReceived(byte[] buffer) {}
            @Override public void onEndOfSpeech() {
                voiceRecognizerListening = false;
                callVoiceCallback("onNativeSpeechStatus", "PROCESANDO VOZ");
            }
            @Override public void onError(int error) {
                if (!voiceSessionActive) return;
                voiceRecognizerListening = false;
                voiceSpeechInProgress = false;
                if (voiceStopRequested) {
                    finalizeVoiceSession();
                    return;
                }
                scheduleVoiceRestart();
                if (voiceTranscript.length() == 0 && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                    && error != SpeechRecognizer.ERROR_NO_MATCH) {
                    callVoiceCallback("onNativeSpeechError", "El reconocimiento tuvo una interrupción. Sigo escuchando.");
                }
            }
            @Override public void onResults(Bundle results) {
                if (!voiceSessionActive) return;
                voiceRecognizerListening = false;
                voiceSpeechInProgress = false;
                ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches != null && !matches.isEmpty()) {
                    String segment = matches.get(0).trim();
                    if (!segment.isEmpty()) {
                        if (voiceTranscript.length() > 0) voiceTranscript.append(" ");
                        voiceTranscript.append(segment);
                        callVoiceCallback("onNativeSpeechStatus", "TE ESCUCHO… PODÉS CONTINUAR");
                    }
                }
                if (voiceStopRequested) finalizeVoiceSession();
                else scheduleVoiceRestart();
            }
            @Override public void onPartialResults(Bundle partialResults) {}
            @Override public void onEvent(int eventType, Bundle params) {}
        });
        try {
            voiceRecognizerListening = true;
            speechRecognizer.startListening(createVoiceIntent());
        } catch (Exception e) {
            stopVoiceSession(false);
            callVoiceCallback("onNativeSpeechError", "No pude iniciar el micrófono. Probá otra vez.");
        }
    }
    private void finalizeVoiceSession() {
        if (!voiceSessionActive) return;
        String completeText = voiceTranscript.toString().trim();
        stopVoiceSession(false);
        if (!completeText.isEmpty()) callVoiceCallback("onNativeSpeechResult", completeText);
        else callVoiceCallback("onNativeSpeechError", "No llegó ninguna frase reconocible.");
    }
    private void stopVoiceSession(boolean deliverPendingText) {
        voiceSessionActive = false;
        voiceSpeechInProgress = false;
        voiceStopRequested = false;
        voiceRecognizerListening = false;
        voiceHandler.removeCallbacks(restartVoiceRunnable);
        voiceRestartPending = false;
        if (speechRecognizer != null) {
            try { speechRecognizer.cancel(); } catch (Exception ignored) {}
            try { speechRecognizer.destroy(); } catch (Exception ignored) {}
            speechRecognizer = null;
        }
        if (deliverPendingText && voiceTranscript.length() > 0) {
            String completeText = voiceTranscript.toString().trim();
            voiceTranscript.setLength(0);
            callVoiceCallback("onNativeSpeechResult", completeText);
        }
    }
    private void stopVoiceRecognition() {
        if (!voiceSessionActive) return;
        voiceStopRequested = true;
        voiceHandler.removeCallbacks(restartVoiceRunnable);
        voiceRestartPending = false;
        if (speechRecognizer != null && voiceRecognizerListening) {
            try {
                speechRecognizer.stopListening();
                callVoiceCallback("onNativeSpeechStatus", "PROCESANDO VOZ");
            } catch (Exception e) {
                finalizeVoiceSession();
            }
        } else if (!voiceSpeechInProgress) {
            finalizeVoiceSession();
        }
        // Si el reconocedor ya está procesando una frase, onResults/onError
        // entregará la transcripción completa sin cancelar el motor antes de tiempo.
    }
    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 410) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) startVoiceRecognition();
            else callVoiceCallback("onNativeSpeechError", "Necesito permiso de micrófono para escucharte.");
        }
        if (requestCode == 411) {
            PermissionRequest request = pendingAudioPermissionRequest;
            pendingAudioPermissionRequest = null;
            if (request != null) {
                if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    request.deny();
                    notifyPage("Necesito permiso de micrófono para grabar mensajes de voz.");
                }
            }
        }
        if (requestCode == 412) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted && pendingNativeAudioStart) startNativeAudioRecording();
            else {
                pendingNativeAudioStart = false;
                callAudioCallback("onNativeAudioStarted", "false,'Permiso de micrófono denegado'");
            }
        }
    }
    private void notifyPage(String message) {
        if (webView == null) return;
        String safe = message.replace("\\", "\\\\").replace("'", "\\'");
        runOnUiThread(() -> webView.evaluateJavascript(
            "if(window.onNativeUpdateMessage)window.onNativeUpdateMessage('" + safe + "')", null));
    }
    // DownloadManager no garantiza que la pantalla siga recibiendo el broadcast
    // mientras el proceso se recrea. Consultamos el ID persistido y usamos el
    // mismo cierre tanto para el sondeo como para ACTION_DOWNLOAD_COMPLETE.
    private void checkUpdateDownload(long id) {
        if (id <= 0 || (id != activeDownloadId
            && id != getPreferences(MODE_PRIVATE).getLong("active_download_id", -1))) return;
        DownloadManager.Query query = new DownloadManager.Query().setFilterById(id);
        try (android.database.Cursor cursor = downloadManager.query(query)) {
            if (cursor == null || !cursor.moveToFirst()) {
                finishUpdateDownload(id);
                notifyPage("Android ya no encuentra esta descarga. Tocá Actualizar para iniciar una nueva.");
                return;
            }
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (status == DownloadManager.STATUS_SUCCESSFUL) {
                File apk = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Exploradores-update.apk");
                if (!apk.isFile() || apk.length() == 0) {
                    finishUpdateDownload(id);
                    notifyPage("Android informó que terminó, pero el APK no está disponible. Tocá Actualizar para reintentar.");
                    return;
                }
                getPreferences(MODE_PRIVATE).edit().remove("active_download_id")
                    .putString("pending_update_apk", apk.getAbsolutePath()).apply();
                finishUpdateDownload(id);
                notifyPage("Descarga completa. Abriendo el instalador…");
                Toast.makeText(this, "Actualización descargada. Preparando instalación…", Toast.LENGTH_LONG).show();
                installPendingUpdate();
            } else if (status == DownloadManager.STATUS_FAILED) {
                int reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                finishUpdateDownload(id);
                notifyPage("La descarga falló (código " + reason + "). Tocá Actualizar para reintentar.");
                Toast.makeText(this, "No se pudo descargar la actualización. Probá de nuevo.", Toast.LENGTH_LONG).show();
            } else {
                long downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                if (status == DownloadManager.STATUS_PAUSED) {
                    int reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                    downloadManager.remove(id);
                    finishUpdateDownload(id);
                    notifyPage("Android pausó la descarga (código " + reason + "). Se liberó el intento; tocá Actualizar para reintentar.");
                    Toast.makeText(this, "Descarga pausada por Android. Podés reintentar.", Toast.LENGTH_LONG).show();
                } else if (total > 0) {
                    int percent = (int)Math.min(99, Math.max(0, downloaded * 100L / total));
                    notifyPage("Descargando la actualización… " + percent + "%");
                } else {
                    notifyPage("Descargando la actualización…");
                }
            }
        } catch (Exception error) {
            finishUpdateDownload(id);
            notifyPage("Falló el seguimiento de la descarga (" + error.getClass().getSimpleName() + "). Tocá Actualizar para reintentar.");
        }
    }
    private void finishUpdateDownload(long id) {
        if (activeDownloadId == id) activeDownloadId = -1;
        getPreferences(MODE_PRIVATE).edit().remove("active_download_id").apply();
        updateDownloadHandler.removeCallbacks(updateDownloadPoll);
    }
    private void startUpdateDownload(String url) {
        Uri uri;
        try { uri = Uri.parse(url); } catch (Exception e) {
            notifyPage("El enlace de actualización no es válido."); return;
        }
        String path = uri.getPath() == null ? "" : uri.getPath();
        boolean officialAssetApi = "api.github.com".equalsIgnoreCase(uri.getHost())
            && path.matches("/repos/guillewestdorp50-boop/pda-zona\\./releases/assets/[0-9]+");
        boolean officialReleaseUrl = "github.com".equalsIgnoreCase(uri.getHost())
            && path.startsWith("/guillewestdorp50-boop/pda-zona./releases/download/")
            && path.endsWith(".apk");
        if (!"https".equalsIgnoreCase(uri.getScheme()) || (!officialAssetApi && !officialReleaseUrl)) {
            notifyPage("Por seguridad, solo se permiten actualizaciones oficiales de Exploradores."); return;
        }
        try {
            File folder = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (folder == null) { notifyPage("No se encuentra el almacenamiento para descargar."); return; }
            File old = new File(folder, "Exploradores-update.apk");
            if (old.exists()) old.delete();
            DownloadManager.Request request = new DownloadManager.Request(uri)
                .addRequestHeader("User-Agent", "Exploradores-Android-Updater")
                .setTitle("Actualización de Exploradores");
            if ("api.github.com".equalsIgnoreCase(uri.getHost())) {
                request.addRequestHeader("Accept", "application/octet-stream");
                request.addRequestHeader("X-GitHub-Api-Version", "2022-11-28");
            }
            request.setDescription("Descargando la nueva versión")
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(false)
                .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, "Exploradores-update.apk");
            activeDownloadId = downloadManager.enqueue(request);
            getPreferences(MODE_PRIVATE).edit().putLong("active_download_id", activeDownloadId).apply();
            updateDownloadHandler.removeCallbacks(updateDownloadPoll);
            updateDownloadHandler.post(updateDownloadPoll);
            notifyPage("Descargando la actualización… 0%");
            Toast.makeText(this, "Descargando actualización de Exploradores…", Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            notifyPage("No se pudo iniciar la descarga. Intentá nuevamente.");
        }
    }
    private void installPendingUpdate() {
        String path = getPreferences(MODE_PRIVATE).getString("pending_update_apk", null);
        if (path == null) return;
        File apk = new File(path);
        if (!apk.isFile() || apk.length() == 0) {
            getPreferences(MODE_PRIVATE).edit().remove("pending_update_apk").apply();
            notifyPage("El archivo descargado no está disponible. Volvé a descargarlo.");
            return;
        }
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            Intent settingsIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getPackageName()));
            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(settingsIntent);
            Toast.makeText(this, "Permití instalar actualizaciones para Exploradores y volvé atrás.", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            Uri apkUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apk);
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(apkUri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(install);
            getPreferences(MODE_PRIVATE).edit().remove("pending_update_apk").apply();
        } catch (Exception e) {
            notifyPage("Android no pudo abrir el instalador. Podés volver a intentar desde Actualizar.");
            Toast.makeText(this, "No se pudo abrir el instalador.", Toast.LENGTH_LONG).show();
        }
    }
    @Override protected void onResume() {
        super.onResume();
        controlActivityResumed = true;
        controlReconnectHandler.removeCallbacks(controlReconnectRunnable);
        controlReconnectRunnable.run();
        if (getPreferences(MODE_PRIVATE).contains("pending_update_apk")) installPendingUpdate();
    }

    @Override protected void onPause() {
        controlActivityResumed = false;
        controlReconnectHandler.removeCallbacks(controlReconnectRunnable);
        super.onPause();
    }
    private String appVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionName == null ? "1.0.0" : info.versionName;
        } catch (Exception e) { return "1.0.0"; }
    }
    private int appVersionCode() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (Exception e) { return 0; }
    }

    /** Bridge exclusivo del módulo CONTROL: descubrimiento y prueba de puertos LAN. */
    private final class ControlBridge {
        @JavascriptInterface public void discover() {
            runOnUiThread(() -> {
                if (controlDiscovery != null) controlDiscovery.close();
                controlDiscovery = new ControlDiscovery(MainActivity.this, payload -> {
                    String quoted = JSONObject.quote(payload);
                    runOnUiThread(() -> {
                        if (webView != null) webView.evaluateJavascript(
                            "(function(){var f=document.getElementById('nexoControlFrame');if(f&&f.contentWindow){f.contentWindow.postMessage({channel:'nexo.control.v1',type:'control:discovery-result',payload:JSON.parse(" + quoted + ")},'*');}})();", null);
                    });
                });
                controlDiscovery.discover();
            });
        }
        @JavascriptInterface public void probe(String host) {
            runOnUiThread(() -> {
                if (controlDiscovery != null) controlDiscovery.close();
                controlDiscovery = new ControlDiscovery(MainActivity.this, payload -> {
                    String quoted = JSONObject.quote(payload);
                    runOnUiThread(() -> {
                        if (webView != null) webView.evaluateJavascript(
                            "(function(){var f=document.getElementById('nexoControlFrame');if(f&&f.contentWindow){f.contentWindow.postMessage({channel:'nexo.control.v1',type:'control:discovery-result',payload:JSON.parse(" + quoted + ")},'*');}})();", null);
                    });
                });
                controlDiscovery.probe(host);
            });
        }
        @JavascriptInterface public void startPairing(String host) {
            if (controlRemote != null) controlRemote.startPairing(host);
        }
        @JavascriptInterface public void submitPairingCode(String code) {
            if (controlRemote != null) controlRemote.finishPairing(code);
        }
        @JavascriptInterface public void connectPaired(String host) {
            if (controlRemote != null) controlRemote.connectPaired(host);
        }
        @JavascriptInterface public boolean isReady() {
            return controlRemote != null && controlRemote.isReady();
        }
        @JavascriptInterface public boolean supportsAppLinks() {
            return controlRemote != null && controlRemote.supportsAppLinks();
        }
        @JavascriptInterface public boolean supportsTextInput() {
            return controlRemote != null && controlRemote.supportsTextInput();
        }
        @JavascriptInterface public boolean supportsAbsoluteVolume() {
            return controlRemote != null && controlRemote.supportsAbsoluteVolume();
        }
        @JavascriptInterface public String getVolumeInfo() {
            return controlRemote == null ? "{}" : controlRemote.getVolumeInfo();
        }
        @JavascriptInterface public boolean setVolumePercent(int percent) {
            return controlRemote != null && controlRemote.setVolumePercent(percent);
        }
        @JavascriptInterface public boolean adjustVolumePercent(int delta) {
            return controlRemote != null && controlRemote.adjustVolumePercent(delta);
        }
        @JavascriptInterface public boolean sendKey(int keyCode) {
            return controlRemote != null && controlRemote.sendKey(keyCode);
        }
        @JavascriptInterface public boolean sendKeyBurst(int keyCode, int count, int intervalMs) {
            return controlRemote != null && controlRemote.sendKeyBurst(keyCode, count, intervalMs);
        }
        @JavascriptInterface public boolean hasActiveVolumeBurst() {
            return controlRemote != null && controlRemote.hasActiveVolumeBurst();
        }
        @JavascriptInterface public boolean stopVolumeBurst() {
            return controlRemote != null && controlRemote.stopVolumeBurst();
        }
        @JavascriptInterface public boolean launchApp(String appLink) {
            return controlRemote != null && controlRemote.launchApp(appLink);
        }
        @JavascriptInterface public boolean sendText(String text) {
            return controlRemote != null && controlRemote.sendText(text);
        }
        @JavascriptInterface public void cancel() {
            runOnUiThread(() -> { if (controlDiscovery != null) controlDiscovery.cancel(); });
            if (controlRemote != null) controlRemote.cancel();
        }
    }

    private final class AppBridge {
        @JavascriptInterface public void exit() { runOnUiThread(() -> finish()); }
        @JavascriptInterface public String getInstallId() {
            SharedPreferences prefs = getSharedPreferences("nexo_private_installation", MODE_PRIVATE);
            String id = prefs.getString("install_id", null);
            if (id == null || id.trim().isEmpty()) {
                id = UUID.randomUUID().toString();
                prefs.edit().putString("install_id", id).apply();
            }
            return id;
        }
        @JavascriptInterface public boolean saveConversationFile(String filename, String content) {
            try {
                if (filename == null || !filename.matches("NEXO_[A-Za-z0-9_-]{1,80}\\.json")) return false;
                if (content == null || content.getBytes(StandardCharsets.UTF_8).length > 100L * 1024L * 1024L) return false;
                new JSONObject(content);
                File base = getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS);
                if (base == null) base = new File(getFilesDir(), "Documents");
                File folder = new File(base, "NEXO/Conversaciones");
                if (!folder.exists() && !folder.mkdirs()) return false;
                File target = new File(folder, filename);
                try (FileOutputStream output = new FileOutputStream(target, false)) {
                    output.write(content.getBytes(StandardCharsets.UTF_8));
                    output.flush();
                }
                return target.isFile() && target.length() > 0;
            } catch (Exception error) { return false; }
        }

        @JavascriptInterface public String readSavedConversationFiles() {
            JSONObject result = new JSONObject();
            JSONArray files = new JSONArray();
            int totalFiles = 0;
            int foundFiles = 0;
            int oversizedFiles = 0;
            int emptyFiles = 0;
            int invalidFiles = 0;
            long totalBytes = 0L;
            boolean truncated = false;
            try {
                File base = getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS);
                if (base == null) base = new File(getFilesDir(), "Documents");
                File folder = new File(base, "NEXO/Conversaciones");
                File[] entries = folder.listFiles((dir, name) -> name != null && name.matches("NEXO_[A-Za-z0-9_-]{1,80}\\.json"));
                if (entries == null) entries = new File[0];
                foundFiles = entries.length;
                java.util.Arrays.sort(entries, Comparator.comparing(File::getName));
                for (File entry : entries) {
                    if (!entry.isFile()) continue;
                    long length = entry.length();
                    if (length <= 0L) { emptyFiles++; continue; }
                    if (length > 100L * 1024L * 1024L) { oversizedFiles++; continue; }
                    if (totalFiles >= 5000 || totalBytes + length > 100L * 1024L * 1024L) {
                        truncated = true;
                        break;
                    }
                    try {
                        ByteArrayOutputStream buffer = new ByteArrayOutputStream((int) length);
                        try (FileInputStream input = new FileInputStream(entry)) {
                            byte[] chunk = new byte[8192];
                            int read;
                            while ((read = input.read(chunk)) != -1) buffer.write(chunk, 0, read);
                        }
                        JSONObject payload = new JSONObject(buffer.toString("UTF-8"));
                        if (!"NEXO_CONVERSATION_V1".equals(payload.optString("format")) || !(payload.opt("messages") instanceof JSONArray)) {
                            invalidFiles++;
                            continue;
                        }
                        JSONObject record = new JSONObject();
                        record.put("filename", entry.getName());
                        record.put("payload", payload);
                        files.put(record);
                        totalFiles++;
                        totalBytes += length;
                    } catch (Exception invalidFile) {
                        invalidFiles++;
                    }
                }
                result.put("files", files);
                result.put("foundFiles", foundFiles);
                result.put("totalFiles", totalFiles);
                result.put("totalBytes", totalBytes);
                result.put("oversizedFiles", oversizedFiles);
                result.put("emptyFiles", emptyFiles);
                result.put("invalidFiles", invalidFiles);
                result.put("truncated", truncated);
                result.put("directoryExists", folder.isDirectory());
            } catch (Exception error) {
                try { result.put("error", error.getMessage() == null ? "No se pudieron leer las conversaciones guardadas." : error.getMessage()); }
                catch (Exception ignored) {}
            }
            return result.toString();
        }

        @JavascriptInterface public boolean saveBackup(String content, String filename) {
            if (content == null || content.isEmpty()) {
                return false;
            }
            if (filename == null || !filename.matches("NEXO-respaldo-[A-Za-z0-9T_-]{8,80}\\.json")) {
                return false;
            }
            if (pendingNexoBackupContent != null) {
                return false;
            }
            pendingNexoBackupContent = content;
            pendingNexoBackupFilename = filename;
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_TITLE, pendingNexoBackupFilename);
                    startActivityForResult(intent, REQUEST_CREATE_NEXO_BACKUP);
                } catch (Exception error) {
                    pendingNexoBackupContent = null;
                    pendingNexoBackupFilename = null;
                    notifyNexoBackupSaved(false, error.getMessage() == null ? "No se pudo abrir el selector de archivos." : error.getMessage());
                }
            });
            return true;
        }
    }
    private void notifyNexoSpeech(String callback) {
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript("if(window." + callback + ")window." + callback + "();", null);
        });
    }
    private final class SpeechBridge {
        @JavascriptInterface public void getEngines() {
            runOnUiThread(() -> {
                JSONArray available = new JSONArray();
                if (tts != null) {
                    List<TextToSpeech.EngineInfo> engines = tts.getEngines();
                    if (engines != null) {
                        Collections.sort(engines, (a, b) -> String.valueOf(a.label).compareToIgnoreCase(String.valueOf(b.label)));
                        String selected = getPreferences(MODE_PRIVATE).getString("nexo_tts_engine", "");
                        if (selected.isEmpty()) selected = tts.getDefaultEngine();
                        for (TextToSpeech.EngineInfo engine : engines) {
                            try {
                                JSONObject item = new JSONObject();
                                item.put("name", engine.name);
                                item.put("label", engine.label == null ? engine.name : engine.label.toString());
                                item.put("selected", engine.name.equals(selected));
                                available.put(item);
                            } catch (Exception ignored) { }
                        }
                    }
                }
                if (webView != null) webView.evaluateJavascript("window.onNexoEnginesLoaded && window.onNexoEnginesLoaded(" + JSONObject.quote(available.toString()) + ")", null);
            });
        }
        @JavascriptInterface public void selectEngine(String engineName) {
            if (engineName == null || engineName.trim().isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    if (tts != null) { try { tts.stop(); } catch (Exception ignored) {} try { tts.shutdown(); } catch (Exception ignored) {} }
                    ttsReady = false;
                    tts = new TextToSpeech(MainActivity.this, status -> {
                        boolean ok = status == TextToSpeech.SUCCESS;
                        if (ok) {
                            int languageResult = tts.setLanguage(new Locale("es", "AR"));
                            if (languageResult == TextToSpeech.LANG_MISSING_DATA || languageResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                                tts.setLanguage(new Locale("es", "ES"));
                            }
                            tts.setSpeechRate(0.88f);
                            tts.setPitch(1.0f);
                            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                                @Override public void onStart(String id) { if ("exploradores-voice".equals(id)) notifyNexoSpeech("onNativeSpeechStart"); }
                                 @Override public void onDone(String id) { if ("exploradores-voice".equals(id)) notifyNexoSpeech("onNativeSpeechDone"); if (id != null && id.startsWith("nexo-reply:")) onReplySynthesisDone(id.substring("nexo-reply:".length())); }
                                 @Override public void onError(String id) { if ("exploradores-voice".equals(id)) notifyNexoSpeech("onNativeSpeechDone"); if (id != null && id.startsWith("nexo-reply:")) onReplySynthesisError(id.substring("nexo-reply:".length())); }
                            });
                            ttsReady = true;
                            getPreferences(MODE_PRIVATE).edit().putString("nexo_tts_engine", engineName).remove("nexo_tts_voice").apply();
                        }
                        final boolean result = ok;
                        if (webView != null) webView.evaluateJavascript("window.onNexoEngineSelected && window.onNexoEngineSelected(" + result + "," + JSONObject.quote(engineName) + ")", null);
                        if (ok) getVoices();
                    }, engineName);
                } catch (Exception error) {
                    ttsReady = false;
                    if (webView != null) webView.evaluateJavascript("window.onNexoEngineSelected && window.onNexoEngineSelected(false," + JSONObject.quote(engineName) + ")", null);
                }
            });
        }
        @JavascriptInterface public void getVoices() {
            runOnUiThread(() -> {
                JSONArray available = new JSONArray();
                if (tts != null && ttsReady && tts.getVoices() != null) {
                    List<Voice> spanish = new ArrayList<>();
                    for (Voice voice : tts.getVoices()) {
                        if (voice.getLocale() != null && "es".equalsIgnoreCase(voice.getLocale().getLanguage())) spanish.add(voice);
                    }
                    Collections.sort(spanish, (a, b) -> {
                        String al = a.getLocale().getDisplayName();
                        String bl = b.getLocale().getDisplayName();
                        int byLocale = al.compareToIgnoreCase(bl);
                        return byLocale != 0 ? byLocale : a.getName().compareToIgnoreCase(b.getName());
                    });
                    String selectedName = tts.getVoice() == null ? "" : tts.getVoice().getName();
                    for (Voice voice : spanish) {
                        try {
                            JSONObject item = new JSONObject();
                            item.put("name", voice.getName());
                            item.put("locale", voice.getLocale().toLanguageTag());
                            item.put("localeLabel", voice.getLocale().getDisplayName());
                            item.put("network", voice.isNetworkConnectionRequired());
                            item.put("selected", voice.getName().equals(selectedName));
                            item.put("quality", voice.getQuality());
                            item.put("engine", tts.getDefaultEngine());
                            available.put(item);
                        } catch (Exception ignored) { }
                    }
                }
                if (webView != null) webView.evaluateJavascript("window.onNexoVoicesLoaded && window.onNexoVoicesLoaded(" + JSONObject.quote(available.toString()) + ")", null);
            });
        }
        @JavascriptInterface public void selectVoice(String voiceName) {
            runOnUiThread(() -> {
                boolean found = false;
                if (tts != null && ttsReady && tts.getVoices() != null) {
                    for (Voice voice : tts.getVoices()) {
                        if (voice.getName().equals(voiceName)
                            && voice.getLocale() != null
                            && "es".equalsIgnoreCase(voice.getLocale().getLanguage())) {
                            int result = tts.setVoice(voice);
                            if (result == TextToSpeech.SUCCESS) {
                                getPreferences(MODE_PRIVATE).edit().putString("nexo_tts_voice", voiceName).apply();
                                found = true;
                            }
                            break;
                        }
                    }
                }
                final boolean ok = found;
                if (webView != null) webView.evaluateJavascript("window.onNexoVoiceSelected && window.onNexoVoiceSelected(" + ok + "," + JSONObject.quote(voiceName == null ? "" : voiceName) + ")", null);
            });
        }
        @JavascriptInterface public void openVoiceSettings() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent("com.android.settings.TTS_SETTINGS"));
                } catch (Exception first) {
                    try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (Exception ignored) { }
                }
            });
        }
        @JavascriptInterface public void previewVoice(String voiceName) {
            runOnUiThread(() -> {
                if (tts == null || !ttsReady || voiceName == null) return;
                for (Voice voice : tts.getVoices()) {
                    if (voiceName.equals(voice.getName()) && voice.getLocale() != null
                        && "es".equalsIgnoreCase(voice.getLocale().getLanguage())) {
                        Voice current = tts.getVoice();
                        if (current != null && current.getName().equals(voiceName)) {
                            tts.speak("Hola. Soy NEXO. Esta es una prueba de mi voz.", TextToSpeech.QUEUE_FLUSH, null, "exploradores-preview");
                            return;
                        }
                        previewRestoreVoice = current;
                        if (tts.setVoice(voice) == TextToSpeech.SUCCESS) {
                            tts.speak("Hola. Soy NEXO. Esta es una prueba de mi voz.", TextToSpeech.QUEUE_FLUSH, null, "exploradores-preview");
                        } else {
                            previewRestoreVoice = null;
                        }
                        return;
                    }
                }
            });
        }
        @JavascriptInterface public void speak(String phrase) {
            runOnUiThread(() -> {
                if (tts == null || phrase == null || phrase.trim().isEmpty()) return;
                if (!ttsReady) { pendingSpeech = phrase; return; }
                tts.speak(phrase, TextToSpeech.QUEUE_FLUSH, null, "exploradores-voice");
            });
        }
        @JavascriptInterface public void stop() {
            runOnUiThread(() -> { if (tts != null) tts.stop(); notifyNexoSpeech("onNativeSpeechDone"); });
        }
        @JavascriptInterface public void listen() {
            runOnUiThread(() -> startVoiceRecognition());
        }
        @JavascriptInterface public void stopListening() {
            runOnUiThread(() -> stopVoiceRecognition());
        }
        @JavascriptInterface public void cancelListening() {
            runOnUiThread(() -> stopVoiceSession(false));
        }
    }
    private final class VisionBridge {
        @JavascriptInterface public void pickAndAnalyze(String prompt) {
            runOnUiThread(() -> {
                pendingVisionImageUri = null;
                pendingVisionPrompt = prompt == null ? "" : prompt.trim().substring(0, Math.min(1200, prompt.trim().length()));
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("image/*");
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(intent, REQUEST_NEXO_VISION_IMAGE);
                } catch (Exception error) {
                    notifyVisionResult(false, pendingVisionPrompt, "No se pudo abrir la galería de imágenes.");
                }
            });
        }
        @JavascriptInterface public void analyzeAttached(String prompt) {
            runOnUiThread(() -> {
                if (pendingVisionImageUri == null) {
                    notifyVisionResult(false, prompt, "No hay una foto adjunta. Elegí una imagen nuevamente.");
                    return;
                }
                pendingVisionPrompt = prompt == null ? "" : prompt.trim().substring(0, Math.min(1200, prompt.trim().length()));
                analyzePendingVisionImage();
            });
        }
        @JavascriptInterface public void clearAttached() {
            pendingVisionImageUri = null;
            pendingVisionPrompt = "";
        }
    }

    private final class AudioBridge {
        @JavascriptInterface public void synthesizeReply(String text, String replyId) {
            runOnUiThread(() -> synthesizeNexoReply(text, replyId));
        }
        @JavascriptInterface public void playReply(String replyId) {
            runOnUiThread(() -> playNexoReply(replyId));
        }
        @JavascriptInterface public void pauseReply() {
            runOnUiThread(() -> { if (replyPlayer != null && replyPlayer.isPlaying()) replyPlayer.pause(); });
        }
        @JavascriptInterface public void seekReply(int positionMs) {
            runOnUiThread(() -> { if (replyPlayer != null) { replyPlayer.seekTo(Math.max(0, positionMs)); sendReplyProgress(); } });
        }
        @JavascriptInterface public void configureGroqKey() {
            runOnUiThread(() -> promptForGroqKey(null, false));
        }
        @JavascriptInterface public void startRecording() {
            runOnUiThread(() -> startNativeAudioRecording());
        }
        @JavascriptInterface public void stopRecording() {
            runOnUiThread(() -> stopNativeAudioRecording(true));
        }
        @JavascriptInterface public void cancelRecording() {
            runOnUiThread(() -> stopNativeAudioRecording(false));
        }
        @JavascriptInterface public void transcribeSavedAudio(String base64Wav, String audioId) {
            if (base64Wav == null || base64Wav.isEmpty() || base64Wav.length() > 24_000_000) {
                callAudioCallback("onSavedAudioTranscriptionError", JSONObject.quote(audioId == null ? "" : audioId) + "," + JSONObject.quote("El audio está vacío o supera el tamaño permitido para transcribir."));
                return;
            }
            runOnUiThread(() -> startSavedAudioTranscription(base64Wav, audioId));
        }
    }
    private File getReplyAudioFile(String replyId) {
        File directory = new File(getFilesDir(), "nexo_replies");
        if (!directory.exists()) directory.mkdirs();
        return new File(directory, replyId + ".wav");
    }
    private void synthesizeNexoReply(String text, String replyId) {
        if (text == null || text.trim().isEmpty() || replyId == null || !replyId.matches("[a-zA-Z0-9_-]{1,80}")) {
            callAudioCallback("onNexoReplyError", JSONObject.quote(replyId == null ? "" : replyId) + ",\"Texto o identificador inválido\"");
            return;
        }
        if (!ttsReady || tts == null) {
            callAudioCallback("onNexoReplyError", JSONObject.quote(replyId) + ",\"El motor de voz todavía no está listo\"");
            return;
        }
        File target = getReplyAudioFile(replyId);
        if (target.exists()) target.delete();
        int result = tts.synthesizeToFile(text.trim(), new Bundle(), target, "nexo-reply:" + replyId);
        if (result != TextToSpeech.SUCCESS) {
            callAudioCallback("onNexoReplyError", JSONObject.quote(replyId) + ",\"Android no pudo generar el mensaje de voz\"");
        }
    }
    private void onReplySynthesisDone(String replyId) {
        runOnUiThread(() -> {
            File file = getReplyAudioFile(replyId);
            if (file.isFile() && file.length() > 1000) {
                callAudioCallback("onNexoReplyReady", JSONObject.quote(replyId) + "," + file.length());
                playNexoReply(replyId);
            } else onReplySynthesisError(replyId);
        });
    }
    private void onReplySynthesisError(String replyId) {
        callAudioCallback("onNexoReplyError", JSONObject.quote(replyId) + ",\"No se pudo generar el audio\"");
    }
    private void playNexoReply(String replyId) {
        try {
            if (replyPlayer != null && activeReplyId.equals(replyId)) {
                if (!replyPlayer.isPlaying()) {
                    replyPlayer.start();
                    callAudioCallback("onNexoReplyStarted", JSONObject.quote(replyId) + "," + replyPlayer.getDuration());
                    replyHandler.post(replyProgress);
                }
                return;
            }
            File file = getReplyAudioFile(replyId);
            if (!file.isFile()) { callAudioCallback("onNexoReplyError", JSONObject.quote(replyId) + ",\"El audio guardado no está disponible\""); return; }
            replyHandler.removeCallbacks(replyProgress);
            if (replyPlayer != null) { replyPlayer.release(); replyPlayer = null; }
            replyPlayer = new MediaPlayer();
            replyPlayer.setDataSource(file.getAbsolutePath());
            activeReplyFile = file;
            activeReplyId = replyId;
            replyPlayer.setOnPreparedListener(player -> {
                player.start();
                callAudioCallback("onNexoReplyStarted", JSONObject.quote(replyId) + "," + player.getDuration());
                replyHandler.post(replyProgress);
            });
            replyPlayer.setOnCompletionListener(player -> {
                replyHandler.removeCallbacks(replyProgress);
                callAudioCallback("onNexoReplyCompleted", JSONObject.quote(replyId));
            });
            replyPlayer.setOnErrorListener((player, what, extra) -> {
                replyHandler.removeCallbacks(replyProgress);
                callAudioCallback("onNexoReplyError", JSONObject.quote(replyId) + ",\"No se pudo reproducir el mensaje\"");
                return true;
            });
            replyPlayer.prepareAsync();
        } catch (Exception error) {
            callAudioCallback("onNexoReplyError", JSONObject.quote(replyId) + ",\"Error al abrir el mensaje de voz\"");
        }
    }
    private void sendReplyProgress() {
        if (replyPlayer != null && !activeReplyId.isEmpty()) {
            callAudioCallback("onNexoReplyProgress", JSONObject.quote(activeReplyId) + "," + replyPlayer.getCurrentPosition() + "," + replyPlayer.getDuration());
        }
    }
    private void callAudioCallback(String callback, String arguments) {
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(
                "if(window." + callback + ")window." + callback + "(" + arguments + ")", null);
        });
    }
    private void startNativeAudioRecording() {
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingNativeAudioStart = true;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 412);
            return;
        }
        pendingNativeAudioStart = false;
        if (Build.VERSION.SDK_INT < 31) {
            callAudioCallback("onNativeAudioStarted", "false,'Este Android no admite enviar el audio grabado al servicio de reconocimiento del sistema. El texto y los demás mensajes siguen disponibles.'");
            return;
        }
        try {
            releaseNativeAudioRecorder();
            nativeAudioCancelled = false;
            nativeAudioSendRequested = false;
            nativeAudioRawFile = File.createTempFile("nexo_voice_", ".pcm", getCacheDir());
            int minimumBuffer = AudioRecord.getMinBufferSize(
                NEXO_VOICE_SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );
            if (minimumBuffer <= 0) throw new IOException("Android no ofrece un formato de grabación compatible.");
            nativeAudioRecorder = new AudioRecord(
                MediaRecorder.AudioSource.MIC,
                NEXO_VOICE_SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                Math.max(minimumBuffer * 2, 8192)
            );
            if (nativeAudioRecorder.getState() != AudioRecord.STATE_INITIALIZED) {
                throw new IOException("Android no pudo inicializar el micrófono.");
            }
            nativeAudioCaptureActive = true;
            nativeAudioRecorder.startRecording();
            nativeAudioCaptureThread = new Thread(this::captureNativeAudio, "NexoNativeVoiceCapture");
            nativeAudioCaptureThread.start();
            callAudioCallback("onNativeAudioStarted", "true,''");
        } catch (Exception error) {
            releaseNativeAudioRecorder();
            callAudioCallback("onNativeAudioStarted", "false,'No se pudo iniciar la grabación nativa.'");
        }
    }

    private void captureNativeAudio() {
        String captureError = null;
        byte[] buffer = new byte[8192];
        try (FileOutputStream output = new FileOutputStream(nativeAudioRawFile)) {
            while (nativeAudioCaptureActive) {
                AudioRecord recorder = nativeAudioRecorder;
                if (recorder == null) break;
                int count = recorder.read(buffer, 0, buffer.length);
                if (count > 0) {
                    output.write(buffer, 0, count);
                } else if (count < 0) {
                    if (nativeAudioCaptureActive) throw new IOException("La captura de audio se interrumpió.");
                    break;
                }
            }
            output.flush();
            output.getFD().sync();
        } catch (Exception error) {
            captureError = error.getMessage() == null ? "No se pudo guardar el audio." : error.getMessage();
        }

        AudioRecord recorder = nativeAudioRecorder;
        nativeAudioRecorder = null;
        if (recorder != null) {
            try {
                if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop();
            } catch (Exception ignored) {}
            try { recorder.release(); } catch (Exception ignored) {}
        }

        if (nativeAudioCancelled || !nativeAudioSendRequested) {
            deleteNativeAudioFiles();
            callAudioCallback("onNativeAudioCancelled", "");
            return;
        }
        if (captureError != null || nativeAudioRawFile == null || !nativeAudioRawFile.isFile() || nativeAudioRawFile.length() < 1500) {
            deleteNativeAudioFiles();
            callAudioCallback("onNativeAudioError", JSONObject.quote(captureError == null ? "La grabación está vacía o es demasiado corta." : captureError));
            return;
        }
        try {
            nativeAudioFile = File.createTempFile("nexo_voice_", ".wav", getCacheDir());
            createNativeWavFile(nativeAudioRawFile, nativeAudioFile);
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (FileInputStream input = new FileInputStream(nativeAudioFile)) {
                byte[] chunk = new byte[8192];
                int count;
                while ((count = input.read(chunk)) != -1) bytes.write(chunk, 0, count);
            }
            String encoded = Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
            callAudioCallback("onNativeAudioReady", JSONObject.quote(encoded) + ",\"audio/wav\"");
            runOnUiThread(this::startNativeAudioTranscription);
        } catch (Exception error) {
            deleteNativeAudioFiles();
            callAudioCallback("onNativeAudioError", JSONObject.quote("No se pudo preparar el clip de audio."));
        }
    }

    private void createNativeWavFile(File pcmFile, File wavFile) throws IOException {
        long dataLength = pcmFile.length();
        if (dataLength > 0x7ffff000L) throw new IOException("El mensaje de voz es demasiado largo.");
        try (DataOutputStream output = new DataOutputStream(new FileOutputStream(wavFile))) {
            output.writeBytes("RIFF");
            writeLittleEndianInt(output, (int) (36 + dataLength));
            output.writeBytes("WAVE");
            output.writeBytes("fmt ");
            writeLittleEndianInt(output, 16);
            writeLittleEndianShort(output, 1);
            writeLittleEndianShort(output, 1);
            writeLittleEndianInt(output, NEXO_VOICE_SAMPLE_RATE);
            writeLittleEndianInt(output, NEXO_VOICE_SAMPLE_RATE * 2);
            writeLittleEndianShort(output, 2);
            writeLittleEndianShort(output, 16);
            output.writeBytes("data");
            writeLittleEndianInt(output, (int) dataLength);
            try (FileInputStream input = new FileInputStream(pcmFile)) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            }
            output.flush();
        }
    }

    private void writeLittleEndianInt(DataOutputStream output, int value) throws IOException {
        output.write(value & 0xff);
        output.write((value >>> 8) & 0xff);
        output.write((value >>> 16) & 0xff);
        output.write((value >>> 24) & 0xff);
    }

    private void writeLittleEndianShort(DataOutputStream output, int value) throws IOException {
        output.write(value & 0xff);
        output.write((value >>> 8) & 0xff);
    }

    private String describeNativeSpeechError(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_AUDIO: return "Android recibió un error de audio al leer el clip (código " + error + "). El mensaje grabado se conserva.";
            case SpeechRecognizer.ERROR_CLIENT: return "El servicio de voz rechazó la solicitud de transcripción (código " + error + "). El clip grabado se conserva.";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "Android informó que falta permiso para el reconocimiento de voz (código " + error + "). El clip se conserva.";
            case SpeechRecognizer.ERROR_NETWORK: return "El servicio de reconocimiento informó un problema de red (código " + error + "). El clip se conserva.";
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "El servicio de reconocimiento agotó el tiempo de espera (código " + error + "). El clip se conserva.";
            case SpeechRecognizer.ERROR_NO_MATCH: return "El reconocedor no encontró palabras en el audio (código " + error + "). El clip se conserva.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "El servicio de voz estaba ocupado (código " + error + "). El clip se conserva.";
            case SpeechRecognizer.ERROR_SERVER: return "El servicio de reconocimiento devolvió un error interno (código " + error + "). El clip se conserva.";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "Android no detectó voz suficiente en el clip (código " + error + "). El clip se conserva.";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED: return "El servicio no admite el idioma solicitado para esta transcripción (código " + error + "). Esto no significa que falte instalar español; el clip se conserva.";
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: return "El servicio no tiene disponible ese modelo de idioma en este momento (código " + error + "). El clip se conserva.";
            default: return "Android no pudo transcribir el clip (código " + error + "). El audio grabado se conserva para reproducirlo.";
        }
    }

    private void startSavedAudioTranscription(String base64Wav, String audioId) {
        if (audioId == null || !audioId.matches("[a-zA-Z0-9_-]{1,80}")) return;
        if (Build.VERSION.SDK_INT < 31) {
            callAudioCallback("onSavedAudioTranscriptionError", JSONObject.quote(audioId) + "," + JSONObject.quote("Este Android no admite enviar el audio guardado al servicio de reconocimiento del sistema."));
            return;
        }
        if (nativeAudioCaptureActive || nativeAudioRecognizer != null) {
            callAudioCallback("onSavedAudioTranscriptionError", JSONObject.quote(audioId) + "," + JSONObject.quote("Hay otra operación de audio en curso. Probá nuevamente."));
            return;
        }
        try {
            byte[] wav = Base64.decode(base64Wav, Base64.DEFAULT);
            if (wav.length <= 44 || wav[0] != 'R' || wav[1] != 'I' || wav[2] != 'F' || wav[3] != 'F'
                || wav[8] != 'W' || wav[9] != 'A' || wav[10] != 'V' || wav[11] != 'E') {
                throw new IOException("El audio guardado no tiene un encabezado WAV válido.");
            }
            java.nio.ByteBuffer header = java.nio.ByteBuffer.wrap(wav).order(java.nio.ByteOrder.LITTLE_ENDIAN);
            if (header.getShort(20) != 1 || header.getShort(22) != 1
                || header.getInt(24) != NEXO_VOICE_SAMPLE_RATE || header.getShort(34) != 16
                || wav.length - 44 < 1500) {
                throw new IOException("El audio no usa el formato PCM local compatible para transcripción.");
            }
            nativeAudioRawFile = File.createTempFile("nexo_saved_voice_", ".pcm", getCacheDir());
            try (FileOutputStream output = new FileOutputStream(nativeAudioRawFile)) {
                output.write(wav, 44, wav.length - 44);
                output.flush();
                output.getFD().sync();
            }
            nativeAudioFile = File.createTempFile("nexo_saved_voice_", ".wav", getCacheDir());
            try (FileOutputStream output = new FileOutputStream(nativeAudioFile)) {
                output.write(wav);
                output.flush();
                output.getFD().sync();
            }
            nativeAudioCancelled = false;
            transcribeAudioWithGroq(audioId);
        } catch (Exception error) {
            deleteNativeAudioFiles();
            String message = error.getMessage() == null ? "No se pudo preparar el audio guardado para transcribir." : error.getMessage();
            callAudioCallback("onSavedAudioTranscriptionError", JSONObject.quote(audioId) + "," + JSONObject.quote(message));
        }
    }

    private void startNativeAudioTranscription() {
        transcribeAudioWithGroq(null);
    }

    private void startNativeAudioTranscription(String language, String savedAudioId, boolean allowLocaleFallback) {
        if (nativeAudioCancelled || nativeAudioRawFile == null || !nativeAudioRawFile.isFile()) return;
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                nativeAudioSource = ParcelFileDescriptor.open(nativeAudioRawFile, ParcelFileDescriptor.MODE_READ_ONLY);
            }
            nativeAudioRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            nativeAudioRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onError(int error) {
                    android.util.Log.w("NEXO_AUDIO", "SpeechRecognizer devolvió error " + error + " para " + language);
                    // Algunos reconocedores no aceptan es-AR aunque sí dispongan de español.
                    // Reintentar una sola vez con es-ES, conservando el mismo audio grabado.
                    if (allowLocaleFallback && "es-AR".equals(language)
                        && (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED
                            || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE
                            || error == SpeechRecognizer.ERROR_NO_MATCH)) {
                        releaseNativeAudioTranscriber();
                        startNativeAudioTranscription("es-ES", savedAudioId, false);
                        return;
                    }
                    String message = describeNativeSpeechError(error);
                    if (savedAudioId != null) {
                        callAudioCallback("onSavedAudioTranscriptionError", JSONObject.quote(savedAudioId) + "," + JSONObject.quote(message));
                    } else {
                        callAudioCallback("onNativeAudioTranscriptionError", JSONObject.quote(message));
                    }
                    releaseNativeAudioTranscriber();
                    // El WAV ya fue entregado a JavaScript como Blob y allí se conserva.
                    deleteNativeAudioFiles();
                }
                @Override public void onResults(Bundle results) {
                    ArrayList<String> matches = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String transcript = matches == null || matches.isEmpty() ? "" : matches.get(0).trim();
                    if (transcript.isEmpty() && allowLocaleFallback && "es-AR".equals(language)) {
                        releaseNativeAudioTranscriber();
                        startNativeAudioTranscription("es-ES", savedAudioId, false);
                        return;
                    }
                    if (transcript.isEmpty()) {
                        String message = "No se reconocieron palabras en el mensaje con español argentino ni español de España. El audio original sigue guardado.";
                        if (savedAudioId != null) {
                            callAudioCallback("onSavedAudioTranscriptionError", JSONObject.quote(savedAudioId) + "," + JSONObject.quote(message));
                        } else {
                            callAudioCallback("onNativeAudioTranscriptionError", JSONObject.quote(message));
                        }
                    } else if (savedAudioId != null) {
                        callAudioCallback("onSavedAudioTranscript", JSONObject.quote(savedAudioId) + "," + JSONObject.quote(transcript));
                    } else {
                        callAudioCallback("onNativeAudioTranscript", JSONObject.quote(transcript));
                    }
                    releaseNativeAudioTranscriber();
                    deleteNativeAudioFiles();
                }
                @Override public void onPartialResults(Bundle partialResults) {}
                @Override public void onEvent(int eventType, Bundle params) {}
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language);
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            if (Build.VERSION.SDK_INT >= 33) {
                intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, nativeAudioSource);
                intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1);
                intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT);
                intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, NEXO_VOICE_SAMPLE_RATE);
            } else {
                Uri audioUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", nativeAudioFile);
                intent.putExtra(RecognizerIntent.EXTRA_AUDIO_INJECT_SOURCE, audioUri);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            nativeAudioRecognizer.startListening(intent);
        } catch (Exception error) {
            callAudioCallback("onNativeAudioTranscriptionError", JSONObject.quote("El servicio de reconocimiento nativo no pudo procesar el clip."));
            releaseNativeAudioTranscriber();
            deleteNativeAudioFiles();
        }
    }


    // GROQ Whisper: la clave se cifra con una clave AES no exportable de Android Keystore.
    private static final String GROQ_KEY_ALIAS = "NEXO_GROQ_AES_KEY";
    private static final String GROQ_PREFS = "nexo_secure_voice";
    private static final String GROQ_PREF_CIPHER = "groq_key_cipher";
    private static final String GROQ_PREF_IV = "groq_key_iv";

    private SecretKey getOrCreateGroqEncryptionKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(GROQ_KEY_ALIAS)) {
            return ((java.security.KeyStore.SecretKeyEntry) store.getEntry(GROQ_KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        android.security.keystore.KeyGenParameterSpec spec =
            new android.security.keystore.KeyGenParameterSpec.Builder(
                GROQ_KEY_ALIAS,
                android.security.keystore.KeyProperties.PURPOSE_ENCRYPT | android.security.keystore.KeyProperties.PURPOSE_DECRYPT
            ).setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
             .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)
             .setRandomizedEncryptionRequired(true)
             .build();
        generator.init(spec);
        return generator.generateKey();
    }

    private void saveGroqApiKey(String value) throws Exception {
        String key = value == null ? "" : value.trim();
        if (!key.startsWith("gsk_") || key.length() < 20) throw new IOException("La clave de Groq no parece válida.");
        SecretKey secret = getOrCreateGroqEncryptionKey();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, secret);
        byte[] encrypted = cipher.doFinal(key.getBytes(StandardCharsets.UTF_8));
        getSharedPreferences(GROQ_PREFS, MODE_PRIVATE).edit()
            .putString(GROQ_PREF_IV, Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
            .putString(GROQ_PREF_CIPHER, Base64.encodeToString(encrypted, Base64.NO_WRAP))
            .apply();
    }

    private String readGroqApiKey() throws Exception {
        SharedPreferences prefs = getSharedPreferences(GROQ_PREFS, MODE_PRIVATE);
        String encoded = prefs.getString(GROQ_PREF_CIPHER, "");
        String ivText = prefs.getString(GROQ_PREF_IV, "");
        if (encoded.isEmpty() || ivText.isEmpty()) return "";
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateGroqEncryptionKey(),
            new GCMParameterSpec(128, Base64.decode(ivText, Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(encoded, Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    private void promptForGroqKey(String savedAudioId, boolean retry) {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        input.setHint("gsk_…");
        new AlertDialog.Builder(this)
            .setTitle("Configurar transcripción de audio")
            .setMessage("Pegá tu API key de Groq. Se guarda cifrada en este teléfono y no se envía a AI Horde ni a GitHub.")
            .setView(input)
            .setNegativeButton("Ahora no", (dialog, which) -> reportGroqError(savedAudioId, "Falta configurar la clave de Groq. El audio original se conserva."))
            .setPositiveButton("Guardar y transcribir", (dialog, which) -> {
                try {
                    saveGroqApiKey(input.getText().toString());
                    transcribeAudioWithGroq(savedAudioId);
                } catch (Exception error) {
                    reportGroqError(savedAudioId, error.getMessage() == null ? "No se pudo guardar la clave de Groq." : error.getMessage());
                }
            }).show();
    }

    private void reportGroqError(String savedAudioId, String message) {
        if (savedAudioId != null) {
            callAudioCallback("onSavedAudioTranscriptionError", JSONObject.quote(savedAudioId) + "," + JSONObject.quote(message));
        } else {
            callAudioCallback("onNativeAudioTranscriptionError", JSONObject.quote(message));
        }
        deleteNativeAudioFiles();
    }

    private void transcribeAudioWithGroq(String savedAudioId) {
        if (nativeAudioFile == null || !nativeAudioFile.isFile()) {
            reportGroqError(savedAudioId, "No se encontró el archivo WAV para transcribir.");
            return;
        }
        final String apiKey;
        try {
            apiKey = readGroqApiKey();
        } catch (Exception error) {
            reportGroqError(savedAudioId, "No se pudo abrir la clave cifrada de Groq. Volvé a configurarla.");
            return;
        }
        if (apiKey.isEmpty()) {
            promptForGroqKey(savedAudioId, false);
            return;
        }
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                String boundary = "NexoGroq" + UUID.randomUUID().toString().replace("-", "");
                URL endpoint = new URL("https://api.groq.com/openai/v1/audio/transcriptions");
                connection = (HttpURLConnection) endpoint.openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(90000);
                connection.setDoOutput(true);
                connection.setRequestProperty("Authorization", "Bearer " + apiKey);
                connection.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
                try (java.io.OutputStream output = connection.getOutputStream()) {
                    writeGroqFormField(output, boundary, "model", "whisper-large-v3-turbo");
                    writeGroqFormField(output, boundary, "language", "es");
                    writeGroqFormField(output, boundary, "response_format", "json");
                    writeGroqFormField(output, boundary, "temperature", "0");
                    output.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"nexo-audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                    try (FileInputStream input = new FileInputStream(nativeAudioFile)) {
                        byte[] buffer = new byte[8192];
                        int count;
                        while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                    }
                    output.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
                    output.flush();
                }
                int status = connection.getResponseCode();
                java.io.InputStream responseStream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
                StringBuilder responseText = new StringBuilder();
                if (responseStream != null) {
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(responseStream, StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = reader.readLine()) != null) responseText.append(line);
                    }
                }
                if (status < 200 || status >= 300) {
                    String message = "Groq rechazó la transcripción (HTTP " + status + ").";
                    try {
                        JSONObject errorJson = new JSONObject(responseText.toString());
                        JSONObject detail = errorJson.optJSONObject("error");
                        if (detail != null && detail.has("message")) message = "Groq: " + detail.optString("message");
                    } catch (Exception ignored) {}
                    throw new IOException(message);
                }
                String transcript = new JSONObject(responseText.toString()).optString("text", "").trim();
                if (transcript.isEmpty()) throw new IOException("Groq no encontró palabras en el audio. El clip original se conserva.");
                if (savedAudioId != null) {
                    callAudioCallback("onSavedAudioTranscript", JSONObject.quote(savedAudioId) + "," + JSONObject.quote(transcript));
                } else {
                    callAudioCallback("onNativeAudioTranscript", JSONObject.quote(transcript));
                }
            } catch (Exception error) {
                reportGroqError(savedAudioId, error.getMessage() == null ? "No se pudo conectar con Groq para transcribir el audio." : error.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
                deleteNativeAudioFiles();
            }
        }, "NexoGroqTranscription").start();
    }

    private void promptForVisionGroqKey() {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        input.setHint("gsk_…");
        new AlertDialog.Builder(this)
            .setTitle("Activar visión de NEXO")
            .setMessage("NEXO reutiliza la clave de Groq que ya usa para voz. Se guarda cifrada en este teléfono. El análisis envía la imagen a Groq; el servicio tiene límites gratuitos y también tarifas según el plan.")
            .setView(input)
            .setNegativeButton("Cancelar", (dialog, which) -> notifyVisionResult(false, pendingVisionPrompt, "Análisis cancelado. La imagen no se envió."))
            .setPositiveButton("Guardar y analizar", (dialog, which) -> {
                try {
                    saveGroqApiKey(input.getText().toString());
                    runVisionRequest(pendingVisionImageUri, pendingVisionPrompt);
                } catch (Exception error) {
                    notifyVisionResult(false, pendingVisionPrompt, error.getMessage() == null ? "No se pudo guardar la clave de Groq." : error.getMessage());
                }
            }).show();
    }

    private void analyzePendingVisionImage() {
        if (pendingVisionImageUri == null) return;
        runVisionRequest(pendingVisionImageUri, pendingVisionPrompt);
    }

    private void notifyVisionResult(boolean ok, String prompt, String message) {
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(
                "window.onNexoVisionResult && window.onNexoVisionResult(" + ok + "," + JSONObject.quote(prompt == null ? "" : prompt) + "," + JSONObject.quote(message == null ? "" : message) + ");",
                null
            );
        });
    }

    private byte[] prepareVisionJpeg(Uri uri) throws IOException {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (java.io.InputStream input = getContentResolver().openInputStream(uri)) {
            if (input == null) throw new IOException("No se pudo abrir la imagen seleccionada.");
            BitmapFactory.decodeStream(input, null, bounds);
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw new IOException("El archivo seleccionado no es una imagen compatible.");
        int sample = 1;
        while (Math.max(bounds.outWidth / sample, bounds.outHeight / sample) > 1600) sample *= 2;
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = sample;
        options.inPreferredConfig = Bitmap.Config.RGB_565;
        Bitmap bitmap;
        try (java.io.InputStream input = getContentResolver().openInputStream(uri)) {
            if (input == null) throw new IOException("No se pudo volver a leer la imagen.");
            bitmap = BitmapFactory.decodeStream(input, null, options);
        }
        if (bitmap == null) throw new IOException("Android no pudo decodificar esta imagen.");
        try {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 82, output)) throw new IOException("No se pudo preparar la imagen.");
            byte[] bytes = output.toByteArray();
            if (bytes.length > 4 * 1024 * 1024) throw new IOException("La imagen supera el límite gratuito de AI Horde (4 MB). Elegí una versión más liviana.");
            return bytes;
        } finally { bitmap.recycle(); }
    }

    private String findAvailableVisionModel() throws IOException {
        HttpURLConnection modelsConnection = null;
        try {
            URL modelsUrl = new URL("https://oai.aihorde.net/v1/models");
            modelsConnection = (HttpURLConnection) modelsUrl.openConnection();
            modelsConnection.setRequestMethod("GET");
            modelsConnection.setConnectTimeout(15000);
            modelsConnection.setReadTimeout(20000);
            modelsConnection.setRequestProperty("Authorization", "Bearer 0000000000");
            int status = modelsConnection.getResponseCode();
            java.io.InputStream stream = status >= 200 && status < 300 ? modelsConnection.getInputStream() : modelsConnection.getErrorStream();
            StringBuilder response = new StringBuilder();
            if (stream != null) try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) response.append(line);
            }
            if (status < 200 || status >= 300) throw new IOException("AI Horde no pudo consultar los modelos disponibles (HTTP " + status + ").");
            JSONArray models = new JSONObject(response.toString()).optJSONArray("data");
            if (models == null) throw new IOException("AI Horde no devolvió su lista de modelos.");
            String bestModel = null;
            double bestQueue = Double.MAX_VALUE;
            for (int i = 0; i < models.length(); i++) {
                JSONObject model = models.optJSONObject(i);
                if (model == null) continue;
                JSONObject architecture = model.optJSONObject("architecture");
                JSONArray modalities = architecture == null ? null : architecture.optJSONArray("input_modalities");
                boolean acceptsImages = false;
                if (modalities != null) {
                    for (int m = 0; m < modalities.length(); m++) {
                        if ("image".equalsIgnoreCase(modalities.optString(m))) { acceptsImages = true; break; }
                    }
                }
                JSONObject horde = model.optJSONObject("x_horde");
                int workers = horde == null ? 0 : horde.optInt("workers", 0);
                if (!acceptsImages || workers < 1) continue;
                double queued = horde.has("queued") && !horde.isNull("queued") ? horde.optDouble("queued", Double.MAX_VALUE) : Double.MAX_VALUE;
                if (bestModel == null || queued < bestQueue) {
                    bestModel = model.optString("id", "");
                    bestQueue = queued;
                }
            }
            if (bestModel == null || bestModel.trim().isEmpty()) {
                throw new IOException("AI Horde no tiene ahora trabajadores de visión disponibles. No necesitás token; probá nuevamente más tarde.");
            }
            return bestModel;
        } catch (org.json.JSONException error) {
            throw new IOException("AI Horde devolvió una lista de modelos inválida.", error);
        } finally {
            if (modelsConnection != null) modelsConnection.disconnect();
        }
    }

    private void runVisionRequest(Uri uri, String prompt) {
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                byte[] imageBytes = prepareVisionJpeg(uri);
                String encoded = Base64.encodeToString(imageBytes, Base64.NO_WRAP);
                String model = findAvailableVisionModel();

                JSONObject textPart = new JSONObject();
                textPart.put("type", "text");
                textPart.put("text", "Analizá esta foto como contexto privado para que NEXO pueda continuar la conversación con su personalidad habitual. No respondas directamente al usuario ni redactes una descripción enciclopédica. Devolvé únicamente un resumen visual breve (máximo 2 frases) con lo importante para el mensaje del usuario. Ignorá fondos, telas y texturas irrelevantes salvo que sean el tema de la consulta. Mensaje del usuario: " + (prompt == null || prompt.trim().isEmpty() ? "Mirá esta foto." : prompt.trim()));
                JSONObject imageUrl = new JSONObject();
                imageUrl.put("url", "data:image/jpeg;base64," + encoded);
                JSONObject imagePart = new JSONObject();
                imagePart.put("type", "image_url");
                imagePart.put("image_url", imageUrl);
                JSONArray content = new JSONArray();
                content.put(textPart);
                content.put(imagePart);
                JSONObject userMessage = new JSONObject();
                userMessage.put("role", "user");
                userMessage.put("content", content);
                JSONArray messages = new JSONArray();
                messages.put(userMessage);
                JSONObject body = new JSONObject();
                body.put("model", model);
                body.put("messages", messages);
                body.put("temperature", 0.35);
                body.put("max_tokens", 320);

                URL endpoint = new URL("https://oai.aihorde.net/v1/chat/completions");
                connection = (HttpURLConnection) endpoint.openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(120000);
                connection.setDoOutput(true);
                connection.setRequestProperty("Authorization", "Bearer 0000000000");
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                try (java.io.OutputStream output = connection.getOutputStream()) {
                    output.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
                int status = connection.getResponseCode();
                java.io.InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
                StringBuilder response = new StringBuilder();
                if (stream != null) try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) response.append(line);
                }
                if (status < 200 || status >= 300) {
                    String detail = "AI Horde rechazó la imagen (HTTP " + status + ").";
                    try {
                        JSONObject error = new JSONObject(response.toString());
                        detail = error.optString("error", error.optString("message", detail));
                    } catch (Exception ignored) {}
                    if (status == 404 || status == 503) detail = "AI Horde no tiene en este momento un trabajador compatible con visión. No hace falta token; probá más tarde.";
                    throw new IOException(detail);
                }
                JSONObject result = new JSONObject(response.toString());
                JSONArray choices = result.optJSONArray("choices");
                JSONObject first = choices == null ? null : choices.optJSONObject(0);
                JSONObject answer = first == null ? null : first.optJSONObject("message");
                String reply = answer == null ? "" : answer.optString("content", "").trim();
                if (reply.isEmpty()) throw new IOException("AI Horde no devolvió una respuesta sobre la foto.");
                notifyVisionResult(true, prompt, reply);
            } catch (Exception error) {
                notifyVisionResult(false, prompt, error.getMessage() == null ? "No se pudo analizar la imagen con AI Horde." : error.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
            }
        }, "NexoVisionAIHorde").start();
    }

    private void writeGroqFormField(java.io.OutputStream output, String boundary, String name, String value) throws IOException {
        String part = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + name + "\"\r\n\r\n" + value + "\r\n";
        output.write(part.getBytes(StandardCharsets.UTF_8));
    }

    private void releaseNativeAudioTranscriber() {
        if (nativeAudioRecognizer != null) {
            try { nativeAudioRecognizer.destroy(); } catch (Exception ignored) {}
            nativeAudioRecognizer = null;
        }
        if (nativeAudioSource != null) {
            try { nativeAudioSource.close(); } catch (Exception ignored) {}
            nativeAudioSource = null;
        }
    }

    private void deleteNativeAudioFiles() {
        if (nativeAudioRawFile != null && nativeAudioRawFile.exists()) nativeAudioRawFile.delete();
        if (nativeAudioFile != null && nativeAudioFile.exists()) nativeAudioFile.delete();
        nativeAudioRawFile = null;
        nativeAudioFile = null;
    }

    private void stopNativeAudioRecording(boolean send) {
        nativeAudioSendRequested = send;
        nativeAudioCancelled = !send;
        nativeAudioCaptureActive = false;
        AudioRecord recorder = nativeAudioRecorder;
        if (recorder != null) {
            try {
                if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop();
            } catch (Exception ignored) {}
        } else if (!send) {
            releaseNativeAudioRecorder();
            callAudioCallback("onNativeAudioCancelled", "");
        }
        if (!send && nativeAudioRecognizer != null) releaseNativeAudioTranscriber();
    }

    private void releaseNativeAudioRecorder() {
        nativeAudioCaptureActive = false;
        AudioRecord recorder = nativeAudioRecorder;
        nativeAudioRecorder = null;
        if (recorder != null) {
            try {
                if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop();
            } catch (Exception ignored) {}
            try { recorder.release(); } catch (Exception ignored) {}
        }
        releaseNativeAudioTranscriber();
        deleteNativeAudioFiles();
    }
    public final class UpdateBridge {
        @JavascriptInterface public String getVersionName() { return appVersionName(); }
        @JavascriptInterface public int getVersionCode() { return appVersionCode(); }
        @JavascriptInterface public void installUpdate(String url) {
            runOnUiThread(() -> startUpdateDownload(url));
        }
        @JavascriptInterface public void fetchReleases(String callbackName) {
            if (callbackName == null || !callbackName.matches("[A-Za-z_$][A-Za-z0-9_$]{0,80}")) return;
            final long now = System.currentTimeMillis();
            synchronized (MainActivity.this) {
                if (releaseCheckInProgress) {
                    if (!pendingReleaseCallbacks.contains(callbackName)) pendingReleaseCallbacks.add(callbackName);
                    return;
                }
                releaseCheckInProgress = true;
                pendingReleaseCallbacks.clear();
                pendingReleaseCallbacks.add(callbackName);
            }
            new Thread(() -> {
                HttpURLConnection connection = null;
                JSONObject result = new JSONObject();
                try {
                    URL url = new URL("https://raw.githubusercontent.com/guillewestdorp50-boop/pda-zona./exploradores-robot-lab/explorador/update-manifest.json?nocache=" + System.currentTimeMillis());
                    connection = (HttpURLConnection) url.openConnection();
                    connection.setRequestMethod("GET");
                    connection.setConnectTimeout(8000);
                    connection.setReadTimeout(8000);
                    connection.setUseCaches(false);
                    connection.setRequestProperty("Cache-Control", "no-cache");
                    connection.setRequestProperty("Pragma", "no-cache");
                    connection.setRequestProperty("If-Modified-Since", "0");
                    connection.setRequestProperty("Accept", "application/json");
                    connection.setRequestProperty("User-Agent", "Exploradores-Android-Updater");
                    int code = connection.getResponseCode();
                    if (code != HttpURLConnection.HTTP_OK) {
                        String detail = "GitHub respondió HTTP " + code;
                        try (BufferedReader errorReader = new BufferedReader(new InputStreamReader(
                                connection.getErrorStream(), StandardCharsets.UTF_8))) {
                            String errorLine;
                            StringBuilder errorBody = new StringBuilder();
                            while ((errorLine = errorReader.readLine()) != null && errorBody.length() < 1200) errorBody.append(errorLine);
                            if (errorBody.length() > 0) detail += ": " + errorBody;
                        } catch (Exception ignored) {}
                        throw new Exception(detail);
                    }
                    StringBuilder body = new StringBuilder();
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = reader.readLine()) != null) body.append(line);
                    }
                    String manifestText = body.toString();
                    JSONObject manifest = new JSONObject(manifestText);
                    JSONArray source = manifest.optJSONArray("releases");
                    if (source == null) throw new Exception("El manifiesto de actualizaciones no contiene versiones.");
                    JSONArray releases = new JSONArray();
                    for (int i = 0; i < source.length(); i++) {
                        JSONObject item = source.getJSONObject(i);
                        if (item.optBoolean("draft", false) || item.optBoolean("prerelease", false)) continue;
                        JSONObject compact = new JSONObject();
                        compact.put("tag_name", item.optString("tag_name", ""));
                        compact.put("version_code", item.optInt("version_code", 0));
                        JSONArray sourceAssets = item.optJSONArray("assets");
                        JSONArray assets = new JSONArray();
                        if (sourceAssets != null) {
                            for (int a = 0; a < sourceAssets.length(); a++) {
                                JSONObject sourceAsset = sourceAssets.getJSONObject(a);
                                JSONObject asset = new JSONObject();
                                asset.put("name", sourceAsset.optString("name", ""));
                                asset.put("browser_download_url", sourceAsset.optString("browser_download_url", ""));
                                assets.put(asset);
                            }
                        }
                        compact.put("assets", assets);
                        releases.put(compact);
                    }
                    result.put("ok", true);
                    result.put("releases", releases);
                } catch (Exception e) {
                    try {
                        result.put("ok", false);
                        result.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
                    } catch (Exception ignored) {}
                } finally {
                    if (connection != null) connection.disconnect();
                }
                final String payload = result.toString();
                List<String> callbacks;
                synchronized (MainActivity.this) {
                    cachedReleaseResult = payload;
                    cachedReleaseCheckAt = System.currentTimeMillis();
                    releaseCheckInProgress = false;
                    callbacks = new ArrayList<>(pendingReleaseCallbacks);
                    pendingReleaseCallbacks.clear();
                }
                for (String callback : callbacks) deliverReleaseResult(callback, payload);
            }, "exploradores-release-check").start();
        }
        private void deliverReleaseResult(String callbackName, String payload) {
            // callbackName ya fue validado con una whitelist antes de iniciar la consulta.
            // La notación por índice evita depender de la resolución de propiedades con punto.
            final String safeCallback = JSONObject.quote(callbackName);
            final String script = "var cb=window[" + safeCallback + "];if(typeof cb==='function'){cb(" + payload + ");}";
            runOnUiThread(() -> {
                WebView target = webView;
                if (target != null) target.evaluateJavascript(script, null);
            });
        }
    }
    @Override public void onBackPressed() {
        if (tts != null) tts.stop();
        super.onBackPressed();
    }
    @Override protected void onDestroy() {
        controlActivityResumed = false;
        controlReconnectHandler.removeCallbacks(controlReconnectRunnable);
        stopVoiceSession(false);
        if (controlDiscovery != null) { controlDiscovery.close(); controlDiscovery = null; }
        if (controlRemote != null) { controlRemote.close(); controlRemote = null; }
        replyHandler.removeCallbacks(replyProgress);
        if (replyPlayer != null) { try { replyPlayer.release(); } catch (Exception ignored) {} replyPlayer = null; }
        releaseNativeAudioRecorder();
        if (speechRecognizer != null) { speechRecognizer.destroy(); speechRecognizer = null; }
        if (downloadReceiver != null) {
            try { unregisterReceiver(downloadReceiver); } catch (Exception ignored) {}
        }
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidSpeech");
            webView.removeJavascriptInterface("AndroidAudio");
            webView.removeJavascriptInterface("AndroidUpdater");
            webView.removeJavascriptInterface("AndroidControl");
            webView.destroy();
            webView = null;
        }
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        super.onDestroy();
    }
}