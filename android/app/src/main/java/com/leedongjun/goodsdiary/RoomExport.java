package com.leedongjun.goodsdiary;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import java.io.IOException;
import java.io.OutputStream;

final class RoomExport {
    private static final int CREATE_IMAGE = 43;
    private static final String PREFIX = "data:image/jpeg;base64,";
    private final Activity host;
    private WebMessagePort port;
    private WebMessagePort saving;
    private String token;
    private String payload;

    RoomExport(Activity host) {
        this.host = host;
    }

    void close() {
        if (port != null) port.close();
        port = null;
    }

    void connect(WebView view, Uri uri) {
        if (port != null) return;
        Uri origin = Uri.parse(uri.getScheme() + "://" + uri.getAuthority());
        WebMessagePort[] pair = view.createWebMessageChannel();
        port = pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort channel, WebMessage message) {
                if (port != channel || view.getUrl() == null) return;
                Uri current = Uri.parse(view.getUrl());
                if (!origin.getScheme().equals(current.getScheme()) ||
                        !origin.getAuthority().equals(current.getAuthority())) return;
                String input = message.getData();
                if (input == null || input.length() < 64 || input.charAt(36) != ':') return;
                String id = input.substring(0,36);
                if (saving != null || input.length() > 5_000_000 || !input.startsWith(PREFIX,37)) {
                    channel.postMessage(new WebMessage(id + ":failed"));
                    return;
                }
                saving = channel;
                token = id;
                payload = input.substring(37 + PREFIX.length());
                if (Build.VERSION.SDK_INT >= 29) write(null);
                else {
                    Intent pick = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .setType("image/jpeg").addCategory(Intent.CATEGORY_OPENABLE)
                            .putExtra(Intent.EXTRA_TITLE, fileName());
                    try {
                        host.startActivityForResult(pick, CREATE_IMAGE);
                    } catch (RuntimeException e) {
                        finish(false);
                    }
                }
            }
        });
        view.postWebMessage(new WebMessage("goods-diary-export", new WebMessagePort[]{pair[1]}), origin);
    }

    private String fileName() {
        return "goods-diary-" + System.currentTimeMillis() + ".jpg";
    }

    boolean handleResult(int request, int result, Intent intent) {
        if (request != CREATE_IMAGE) return false;
        if (saving == null) return true;
        Uri output = intent == null ? null : intent.getData();
        if (result != Activity.RESULT_OK || output == null || !"content".equals(output.getScheme())) finish(false);
        else write(output);
        return true;
    }

    private void finish(boolean ok) {
        if (saving == port && port != null) port.postMessage(new WebMessage(token + (ok ? ":saved" : ":failed")));
        payload = null;
        saving = null;
    }

    private void write(Uri selected) {
        new Thread(() -> {
            ContentResolver resolver = host.getContentResolver();
            Uri target = selected;
            Bitmap image = null;
            try {
                byte[] bytes = Base64.decode(payload, Base64.NO_WRAP);
                BitmapFactory.Options info = new BitmapFactory.Options();
                info.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, info);
                if (!"image/jpeg".equals(info.outMimeType) || info.outWidth < 1 || info.outWidth > 1920 ||
                        info.outHeight < 1 || info.outHeight > 1920) throw new IOException();
                image = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (image == null) throw new IOException();
                ContentValues fields = new ContentValues();
                if (Build.VERSION.SDK_INT >= 29) {
                    fields.put(MediaStore.Images.Media.DISPLAY_NAME, fileName());
                    fields.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    fields.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Goods Diary");
                    fields.put(MediaStore.Images.Media.IS_PENDING, 1);
                    target = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, fields);
                }
                if (target == null) throw new IOException();
                try (OutputStream out = resolver.openOutputStream(target, "w")) {
                    if (out == null || !image.compress(Bitmap.CompressFormat.JPEG, 97, out)) throw new IOException();
                }
                if (Build.VERSION.SDK_INT >= 29) {
                    fields.clear();
                    fields.put(MediaStore.Images.Media.IS_PENDING, 0);
                    if (resolver.update(target, fields, null, null) != 1) throw new IOException();
                }
                host.runOnUiThread(() -> finish(true));
            } catch (IOException | RuntimeException e) {
                if (selected == null && target != null) {
                    try { resolver.delete(target, null, null); }
                    catch (RuntimeException ignored) {}
                }
                host.runOnUiThread(() -> finish(false));
            } finally {
                if (image != null) image.recycle();
            }
        }).start();
    }
}
