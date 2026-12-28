package com.tonaloom.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Offline Android host for Tonaloom.
 *
 * The bundled exercise engine keeps the original IndexedDB database name, object
 * store, keys and JSON backup format. This class only adds the capabilities a web
 * page cannot provide by itself: a stable secure origin, Android microphone
 * consent, the system file picker for backup import/export and hardware Back.
 */
public final class MainActivity extends Activity {
    private static final String LOCAL_HOST = "app.tonaloom.local";
    private static final String START_URL = "https://" + LOCAL_HOST + "/index.html";
    private static final int REQUEST_IMPORT = 4101;
    private static final int REQUEST_EXPORT = 4102;
    private static final int REQUEST_AUDIO = 4103;
    private static final int REQUEST_NOTIFICATIONS = 4104;
    private static final long EXIT_WINDOW_MS = 2200L;

    private WebView webView;
    private FrameLayout root;
    private ValueCallback<Uri[]> pendingFileCallback;
    private PermissionRequest pendingPermission;
    private String pendingExportJson;
    private String pendingExportName;
    private boolean exitArmed;
    private boolean notificationPermissionRequested;
    private String lastPlaybackSignature = "";
    private long lastPlaybackPositionMs = -1;
    private long lastPlaybackSentAt;
    private BroadcastReceiver mediaCommandReceiver;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable disarmExit = () -> exitArmed = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            setTaskDescription(new android.app.ActivityManager.TaskDescription(
                    getString(R.string.app_name), R.mipmap.ic_matcha, getColor(R.color.paper)));
        }
        setContentView(R.layout.activity_main);
        root = findViewById(R.id.root);
        webView = findViewById(R.id.webview);
        configureWindow();
        configureWebView();
        registerMediaReceiver();
        webView.loadUrl(START_URL);
    }

    @SuppressLint("UnspecifiedRegisterReceiverFlag")
    private void registerMediaReceiver() {
        mediaCommandReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (webView == null || intent == null) return;
                String command = intent.getStringExtra("command");
                if (command == null) return;
                double position = intent.getDoubleExtra("position", -1);
                String script = "(function(){try{if(window.TonaloomMediaAction)"
                        + "window.TonaloomMediaAction(" + JSONObject.quote(command) + "," + position
                        + ");}catch(e){}})()";
                webView.evaluateJavascript(script, null);
            }
        };
        IntentFilter filter = new IntentFilter(PlaybackService.ACTION_MEDIA_COMMAND);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(mediaCommandReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(mediaCommandReceiver, filter);
        }
    }

    private volatile int topInsetPx;

    private void updateTopInset(int pixels) {
        if (topInsetPx == pixels) return;
        topInsetPx = pixels;
        webView.evaluateJavascript("window.updateTonaloomInsets?.()", null);
    }

    private void configureWindow() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(lightBars, lightBars);
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                            | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                updateTopInset(bars.top);
                view.setPadding(bars.left, 0, bars.right, Math.max(bars.bottom, ime.bottom));
            } else {
                updateTopInset(insets.getSystemWindowInsetTop());
                view.setPadding(
                        insets.getSystemWindowInsetLeft(),
                        0,
                        insets.getSystemWindowInsetRight(),
                        Math.max(insets.getSystemWindowInsetBottom(), insets.getStableInsetBottom()));
            }
            return insets;
        });
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " TonaloomAndroid/3.0");
        settings.setSafeBrowsingEnabled(false);
        webView.setBackgroundColor(Color.parseColor("#F5F4EF"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.addJavascriptInterface(new NativeBridge(), "TonaloomAndroid");
        webView.setWebViewClient(new AppWebViewClient());
        webView.setWebChromeClient(new AppChromeClient());
    }

    private final class AppWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!"https".equalsIgnoreCase(uri.getScheme())
                    || !LOCAL_HOST.equalsIgnoreCase(uri.getHost())) {
                return null;
            }
            if (!"GET".equalsIgnoreCase(request.getMethod())) return notFound();

            String path = uri.getPath();
            if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
            String decoded;
            try {
                decoded = Uri.decode(path).replace('\\', '/');
            } catch (RuntimeException error) {
                return notFound();
            }
            while (decoded.startsWith("/")) decoded = decoded.substring(1);
            if (decoded.isEmpty() || decoded.contains("..") || decoded.indexOf('\0') >= 0) return notFound();
            if (decoded.endsWith("/")) decoded += "index.html";

            // The WebView owns and closes the response body after it has read it.
            // Do not use try-with-resources here: closing the AssetInputStream
            // before returning makes Chromium throw "AssetInputStream is closed"
            // on its background thread and terminates the whole app process.
            InputStream stream = null;
            try {
                stream = getAssets().open(decoded, AssetManager.ACCESS_STREAMING);
                String mime = mimeType(decoded);
                boolean text = mime.startsWith("text/") || mime.contains("javascript")
                        || mime.contains("json") || mime.contains("manifest") || mime.contains("svg");
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-cache");
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Access-Control-Allow-Origin", "https://" + LOCAL_HOST);
                WebResourceResponse response = new WebResourceResponse(
                        mime, text ? "utf-8" : null, 200, "OK", headers, stream);
                stream = null; // ownership transferred to the response
                return response;
            } catch (IOException error) {
                return notFound();
            } finally {
                if (stream != null) {
                    try {
                        stream.close();
                    } catch (IOException ignored) {
                        // Nothing useful can be done for a failed asset close.
                    }
                }
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if ("https".equalsIgnoreCase(uri.getScheme())
                    && LOCAL_HOST.equalsIgnoreCase(uri.getHost())) {
                return false;
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (ActivityNotFoundException ignored) {
                toast(getString(R.string.app_name) + " · " + uri.getHost());
            }
            return true;
        }
    }

    private final class AppChromeClient extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            boolean wantsAudio = Arrays.asList(request.getResources())
                    .contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
            Uri origin = request.getOrigin();
            boolean local = origin != null
                    && "https".equalsIgnoreCase(origin.getScheme())
                    && LOCAL_HOST.equalsIgnoreCase(origin.getHost());
            if (!wantsAudio || !local) {
                request.deny();
                return;
            }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                return;
            }
            if (pendingPermission != null) pendingPermission.deny();
            pendingPermission = request;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO);
        }

        @Override
        public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> callback,
                FileChooserParams params) {
            if (pendingFileCallback != null) pendingFileCallback.onReceiveValue(null);
            pendingFileCallback = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                    "application/json", "text/plain", "application/octet-stream"});
            try {
                startActivityForResult(intent, REQUEST_IMPORT);
            } catch (ActivityNotFoundException error) {
                pendingFileCallback = null;
                callback.onReceiveValue(null);
                toast("未找到可用的文件选择器");
            }
            return true;
        }
    }

    private final class NativeBridge {
        @JavascriptInterface
        public int getTopInsetPx() {
            return topInsetPx;
        }

        @JavascriptInterface
        public void exportBackup(String json, String filename) {
            runOnUiThread(() -> {
                if (json == null) return;
                pendingExportJson = json;
                pendingExportName = safeFilename(filename);
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, pendingExportName);
                try {
                    startActivityForResult(intent, REQUEST_EXPORT);
                } catch (ActivityNotFoundException error) {
                    pendingExportJson = null;
                    notifyWeb("未找到可用的文件保存位置");
                }
            });
        }

        @JavascriptInterface
        public void notify(String message) {
            runOnUiThread(() -> notifyWeb(message));
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }

        @JavascriptInterface
        public void updatePlayback(
                boolean playing,
                String title,
                String artist,
                double duration,
                double position,
                boolean hasPrevious,
                boolean hasNext) {
            runOnUiThread(() -> {
                if (title == null || title.trim().isEmpty()) {
                    releasePlaybackInternal();
                    return;
                }
                long durMs = Math.round(Math.max(0, duration) * 1000);
                long posMs = Math.round(Math.max(0, position) * 1000);
                String signature = playing + "|" + title + "|" + artist + "|" + durMs
                        + "|" + hasPrevious + "|" + hasNext;
                long now = SystemClock.uptimeMillis();
                // The WebView emits progress about four times per second. One
                // native update per second is enough for the lock-screen
                // timeline and avoids needless service intents and metadata
                // broadcasts. Play/pause/track changes still go through at once.
                if (signature.equals(lastPlaybackSignature)
                        && Math.abs(posMs - lastPlaybackPositionMs) < 800
                        && now - lastPlaybackSentAt < 1800) return;
                lastPlaybackSignature = signature;
                lastPlaybackPositionMs = posMs;
                lastPlaybackSentAt = now;
                PlaybackService.startOrUpdate(MainActivity.this, playing, title, artist,
                        duration, position, hasPrevious, hasNext);
                if (playing) requestNotificationPermissionOnce();
            });
        }

        @JavascriptInterface
        public void releasePlayback() {
            runOnUiThread(MainActivity.this::releasePlaybackInternal);
        }
    }

    private void releasePlaybackInternal() {
        lastPlaybackSignature = "";
        lastPlaybackPositionMs = -1;
        lastPlaybackSentAt = 0;
        try {
            stopService(new Intent(this, PlaybackService.class));
        } catch (RuntimeException ignored) {
            // The activity may already be tearing down.
        }
    }

    private void requestNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (notificationPermissionRequested || isFinishing()) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) return;
        notificationPermissionRequested = true;
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
    }

    private static String safeFilename(String filename) {
        String fallback = "tonaloom-backup.json";
        if (filename == null || filename.trim().isEmpty()) return fallback;
        String cleaned = filename.replace('/', '_').replace('\\', '_')
                .replace(":", "_").replace("*", "_").replace("?", "_")
                .replace("\"", "_").replace("<", "_").replace(">", "_").replace("|", "_");
        if (!cleaned.toLowerCase(Locale.ROOT).endsWith(".json")) cleaned += ".json";
        return cleaned.trim().isEmpty() ? fallback : cleaned;
    }

    private void notifyWeb(String message) {
        if (webView == null || message == null) return;
        String quoted = JSONObject.quote(message);
        webView.evaluateJavascript(
                "(function(){var m=" + quoted + ";"
                        + "if(window.TonaloomNativeNotify){window.TonaloomNativeNotify(m);}"
                        + "else if(window.toast){window.toast(m);}"
                        + "})()", null);
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_IMPORT) {
            ValueCallback<Uri[]> callback = pendingFileCallback;
            pendingFileCallback = null;
            if (callback != null) {
                Uri[] result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                callback.onReceiveValue(result);
            }
            return;
        }
        if (requestCode == REQUEST_EXPORT) {
            String json = pendingExportJson;
            pendingExportJson = null;
            pendingExportName = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
            if (json == null) {
                notifyWeb("没有可导出的记录");
                return;
            }
            try (OutputStream output = getContentResolver().openOutputStream(data.getData(), "wt")) {
                if (output == null) throw new IOException("empty output stream");
                output.write(json.getBytes(StandardCharsets.UTF_8));
                output.flush();
                notifyWeb("备份已导出");
            } catch (IOException | SecurityException error) {
                notifyWeb("导出失败，请重新选择保存位置");
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_AUDIO) return;
        PermissionRequest request = pendingPermission;
        pendingPermission = null;
        if (request == null) return;
        boolean granted = grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (granted) {
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            request.deny();
        }
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        String probe = "(function(){try{return !!(window.TonaloomHandleBack"
                + "&&window.TonaloomHandleBack());}catch(e){return false;}})()";
        webView.evaluateJavascript(probe, value -> {
            if ("true".equals(value)) {
                clearExitWindow();
                return;
            }
            if (exitArmed) {
                clearExitWindow();
                finish();
                return;
            }
            exitArmed = true;
            Toast.makeText(this, R.string.back_again, Toast.LENGTH_SHORT).show();
            handler.postDelayed(disarmExit, EXIT_WINDOW_MS);
        });
    }

    private void clearExitWindow() {
        handler.removeCallbacks(disarmExit);
        exitArmed = false;
    }

    @Override
    protected void onPause() {
        clearExitWindow();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        clearExitWindow();
        if (mediaCommandReceiver != null) {
            try {
                unregisterReceiver(mediaCommandReceiver);
            } catch (IllegalArgumentException ignored) {
                // Already unregistered.
            }
            mediaCommandReceiver = null;
        }
        if (pendingPermission != null) {
            pendingPermission.deny();
            pendingPermission = null;
        }
        if (pendingFileCallback != null) {
            pendingFileCallback.onReceiveValue(null);
            pendingFileCallback = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.removeJavascriptInterface("TonaloomAndroid");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private static String mimeType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".cjs") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".webmanifest") || lower.endsWith(".manifest")) return "application/manifest+json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".ogg") || lower.endsWith(".oga")) return "audio/ogg";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".txt") || lower.endsWith(".md")) return "text/plain";
        String guessed = URLConnection.guessContentTypeFromName(path);
        return guessed == null || guessed.isEmpty() ? "application/octet-stream" : guessed;
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse(
                "text/plain",
                "utf-8",
                404,
                "Not Found",
                new HashMap<>(),
                new ByteArrayInputStream("Not found".getBytes(StandardCharsets.UTF_8)));
    }
}
