package com.leedongjun.goodsdiary;

import android.net.Uri;
import android.webkit.*;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import java.util.regex.*;
import org.json.*;

final class Bridge {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private WebMessagePort port;
    private final MainActivity activity;
    private String pending;

    Bridge(MainActivity activity) { this.activity = activity; }

    void close() {
        if (port != null) port.close();
        port = null;
        pending = null;
    }

    void destroy() {
        close();
        worker.shutdownNow();
    }

    void connect(WebView view, boolean local) {
        close();
        WebMessagePort[] pair = view.createWebMessageChannel();
        port = pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort source, WebMessage message) {
                if (source != port || pending != null) return;
                if (!local && activity.needsPermission(message.getData())) {
                    pending = message.getData();
                    activity.askPermission();
                } else dispatch(source,local,message.getData());
            }
        });
        view.postWebMessage(new WebMessage(local ? "GoodsDiarySync" : "MoayoAlerts",
                new WebMessagePort[]{pair[1]}),Uri.parse(local ? "https://appassets.androidplatform.net" : BuildConfig.SERVICE_ORIGIN));
    }

    void permission(boolean granted) {
        String data = pending;
        pending = null;
        if (data == null || port == null) return;
        if (granted) dispatch(port,false,data);
        else reply(port,"{\"error\":\"알림 권한이 필요해요.\"}");
    }

    private void reply(WebMessagePort source,String result) {
        if (source == port) source.postMessage(new WebMessage(result));
    }

    private void dispatch(WebMessagePort source,boolean local,String data) {
        String cookies = CookieManager.getInstance().getCookie(BuildConfig.SERVICE_ORIGIN+"/");
        Matcher match = Pattern.compile("(?:^|;\\s*)(goods_session=[0-9a-f]{64})(?:;|$)").matcher(cookies == null ? "" : cookies);
        String session = match.find() ? match.group(1) : "";
        worker.execute(() -> {
            JSONObject result = new JSONObject();
            try {
                JSONObject input = new JSONObject(data);
                if (local) {
                    result.put("id",input.getString("id"));
                    result = call("/api/sync",input.getString("body"),session,"").put("id",input.getString("id"));
                } else {
                    result = AlertsJob.configure(activity,session,input);
                }
            } catch (Exception ex) {
                try {
                    result.put("status",503).put("error","로그인과 연결 상태를 확인해 주세요.")
                        .put("body","{\"error\":\"온라인 연결을 확인해 주세요.\"}");
                } catch (JSONException ignored) {}
            }
            String message = result.toString();
            activity.runOnUiThread(() -> reply(source,message));
        });
    }

    static JSONObject call(String path,String body,String cookie,String key) throws Exception {
        HttpURLConnection connection = (HttpURLConnection)new URL(BuildConfig.SERVICE_ORIGIN+path).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(30000);
            connection.setUseCaches(false);
            if (!key.isEmpty()) connection.setRequestProperty("X-Device-Token",key);
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                if (bytes.length > 1600000) throw new IOException();
                connection.setRequestMethod("POST");
                connection.setRequestProperty("Cookie",cookie);
                connection.setRequestProperty("Content-Type","application/json");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            }
            int code = connection.getResponseCode();
            if (code >= 300 && code < 400) throw new IOException();
            try (InputStream in = code >= 400 ? connection.getErrorStream() : connection.getInputStream()) {
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int n;
                while (in != null && (n=in.read(chunk)) != -1) {
                    if (buffer.size()+n > 8000000) throw new IOException();
                    buffer.write(chunk,0,n);
                }
                return new JSONObject().put("status",code).put("body",buffer.toString("UTF-8"));
            }
        } finally { connection.disconnect(); }
    }
}
