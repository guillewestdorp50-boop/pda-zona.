package com.pdazona.explorador;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Handler;
import android.os.Looper;
import org.json.JSONArray;
import org.json.JSONObject;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Local-only discovery/probing for Android TV Remote v2. */
final class ControlDiscovery {
    interface Listener { void onResult(String json); }
    private final NsdManager nsd;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Listener listener;
    private final Map<String, JSONObject> devices = new LinkedHashMap<>();
    private NsdManager.DiscoveryListener discoveryListener;
    private boolean finished;

    ControlDiscovery(Context context, Listener listener) {
        this.nsd = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
        this.listener = listener;
    }

    void discover() {
        cancel();
        finished = false;
        devices.clear();
        discoveryListener = new NsdManager.DiscoveryListener() {
            @Override public void onDiscoveryStarted(String type) {}
            @Override public void onServiceFound(NsdServiceInfo service) {
                if (!"_androidtvremote2._tcp.".equals(service.getServiceType())) return;
                try {
                    nsd.resolveService(service, new NsdManager.ResolveListener() {
                        @Override public void onResolveFailed(NsdServiceInfo s, int error) {}
                        @Override public void onServiceResolved(NsdServiceInfo resolved) {
                            InetAddress address = resolved.getHost();
                            if (address == null) return;
                            String host = address.getHostAddress();
                            io.execute(() -> addDevice(resolved.getServiceName(), host));
                        }
                    });
                } catch (Exception ignored) {}
            }
            @Override public void onServiceLost(NsdServiceInfo service) {}
            @Override public void onDiscoveryStopped(String type) {}
            @Override public void onStartDiscoveryFailed(String type, int error) { publish(); }
            @Override public void onStopDiscoveryFailed(String type, int error) {}
        };
        try {
            nsd.discoverServices("_androidtvremote2._tcp.", NsdManager.PROTOCOL_DNS_SD, discoveryListener);
        } catch (Exception error) {
            publish();
        }
        main.postDelayed(() -> {
            stopDiscovery();
            publish();
        }, 6500);
    }

    void probe(String host) {
        if (host == null || !host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) {
            try { JSONObject error = new JSONObject(); error.put("ok", false); error.put("error", "Dirección IP no válida"); listener.onResult(error.toString()); } catch (Exception ignored) {}
            return;
        }
        io.execute(() -> {
            boolean pairing = isOpen(host, 6467);
            boolean remote = isOpen(host, 6466);
            try {
                JSONObject item = new JSONObject();
                item.put("name", "Noblex / Android TV");
                item.put("host", host);
                item.put("pairingPort", pairing);
                item.put("remotePort", remote);
                item.put("protocol", pairing && remote);
                JSONArray list = new JSONArray().put(item);
                JSONObject result = new JSONObject();
                result.put("ok", true);
                result.put("devices", list);
                result.put("source", "manual-probe");
                listener.onResult(result.toString());
            } catch (Exception ignored) {}
        });
    }

    private void addDevice(String name, String host) {
        boolean pairing = isOpen(host, 6467);
        boolean remote = isOpen(host, 6466);
        try {
            JSONObject item = new JSONObject();
            item.put("name", name);
            item.put("host", host);
            item.put("pairingPort", pairing);
            item.put("remotePort", remote);
            item.put("protocol", pairing && remote);
            synchronized (devices) { devices.put(host, item); }
            publish();
        } catch (Exception ignored) {}
    }

    private boolean isOpen(String host, int port) {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), 1200);
            return true;
        } catch (Exception ignored) { return false; }
    }

    private void publish() {
        if (finished) return;
        JSONArray list = new JSONArray();
        synchronized (devices) {
            for (JSONObject item : devices.values()) list.put(item);
        }
        try {
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("devices", list);
            result.put("source", "mdns");
            listener.onResult(result.toString());
        } catch (Exception ignored) {}
    }

    private void stopDiscovery() {
        if (discoveryListener != null) {
            try { nsd.stopServiceDiscovery(discoveryListener); } catch (Exception ignored) {}
            discoveryListener = null;
        }
    }

    void cancel() {
        finished = true;
        main.removeCallbacksAndMessages(null);
        stopDiscovery();
    }

    void close() {
        cancel();
        io.shutdownNow();
    }
}
