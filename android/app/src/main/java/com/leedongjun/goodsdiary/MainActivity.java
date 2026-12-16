package com.leedongjun.goodsdiary;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.widget.FrameLayout;
import android.webkit.*;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    private static final int PICK_IMAGE = 42;
    private WebView app;
    private final RoomExport exports = new RoomExport(this);
    private ValueCallback<Uri[]> pending;
    private Uri cameraOutput;
    private File picture;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        app = new WebView(this);
        FrameLayout container = new FrameLayout(this);
        container.addView(app);
        setContentView(container);
        ViewCompat.setOnApplyWindowInsetsListener(container, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        WebSettings settings = app.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUserAgentString(settings.getUserAgentString() + " GoodsDiaryAndroid/1");
        app.setWebViewClient(new Client());
        app.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (pending != null) pending.onReceiveValue(null);
                pending = callback;
                cameraOutput = null;
                try {
                    Intent intent;
                    if (params.isCaptureEnabled()) {
                        File folder = new File(getCacheDir(), "capture");
                        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException();
                        File[] oldCaptures = folder.listFiles();
                        if (oldCaptures != null) {
                            for (File file : oldCaptures) {
                                if (file.getName().startsWith("goods-")) file.delete();
                            }
                        }
                        picture = File.createTempFile("goods-", ".jpg", folder);
                        cameraOutput = FileProvider.getUriForFile(MainActivity.this,
                                getPackageName() + ".camera", picture);
                        intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        intent.putExtra(MediaStore.EXTRA_OUTPUT, cameraOutput);
                        intent.setClipData(ClipData.newRawUri("photo", cameraOutput));
                        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    } else if (Build.VERSION.SDK_INT >= 33) {
                        intent = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
                    } else {
                        intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*");
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                    }
                    startActivityForResult(intent, PICK_IMAGE);
                } catch (IOException | RuntimeException error) {
                    finishSelection(null);
                    Toast.makeText(MainActivity.this, "사진 앱을 열 수 없어요. 다른 방법으로 선택해 주세요.", Toast.LENGTH_LONG).show();
                }
                return true;
            }
        });
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        app.loadUrl(HOME);
    }

    private void finishSelection(Uri selected) {
        ValueCallback<Uri[]> result = pending;
        pending = null;
        cameraOutput = null;
        if (result != null) result.onReceiveValue(selected == null ? null : new Uri[]{selected});
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (exports.handleResult(request, result, data)) return;
        if (request != PICK_IMAGE || pending == null) return;
        Uri uri = null;
        if (result == RESULT_OK) {
            if (cameraOutput != null && picture.length() > 0) uri = cameraOutput;
            else if (data != null && data.getData() != null && "content".equals(data.getData().getScheme())) {
                uri = data.getData();
            }
        }
        finishSelection(uri);
    }

    @android.annotation.SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() { handleBack(); }

    private void handleBack() {
        app.evaluateJavascript("(()=>{const d=document.querySelector('dialog.studio[open]')||document.querySelector('dialog[open]');"
                + "if(d){d.close();return true}return false})()", closed -> {
            if ("true".equals(closed)) return;
            if (app.canGoBack()) app.goBack();
            else finish();
        });
    }

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority());
    }

    private static boolean server(Uri uri) {
        return "http".equals(uri.getScheme()) && "127.0.0.1:3218".equals(uri.getAuthority());
    }

    private class Client extends WebViewClient {
        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            exports.close();
        }

        @Override public void onPageFinished(WebView view, String url) {
            Uri uri = Uri.parse(url);
            if ((local(uri) || server(uri)) && url.equals(view.getUrl())) exports.connect(view, uri);
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !local(request.getUrl()) && !server(request.getUrl());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (server(uri)) return null;
            String path = uri.getPath();
            if (local(uri) && path != null && !path.contains("..") && !path.contains("\\")) {
                String file = path.equals("/") ? "index.html" : path.substring(1);
                try {
                    InputStream content = getAssets().open(file);
                    String extension = file.substring(file.lastIndexOf('.') + 1);
                    String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
                    if (extension.equals("js") || extension.equals("mjs")) type = "text/javascript";
                    if (extension.equals("wasm")) type = "application/wasm";
                    if (extension.equals("onnx")) type = "application/octet-stream";
                    if (extension.equals("woff2")) type = "font/woff2";
                    return new WebResourceResponse(type, "UTF-8", content);
                } catch (IOException ignored) {
                    // Never forward a missing bundled asset to the network.
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && server(request.getUrl())) {
                view.post(() -> {
                    view.loadUrl(HOME);
                    Toast.makeText(MainActivity.this, "서버에 연결할 수 없어 기기 보관함을 열었어요.", Toast.LENGTH_LONG).show();
                });
            }
        }
    }

    @Override public void onDestroy() {
        finishSelection(null);
        exports.close();
        app.destroy();
        super.onDestroy();
    }
}
