package cn.tracinglight.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Process;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebChromeClient;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.PermissionRequest;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.net.Uri;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.wifi.WifiManager;
import android.content.Intent;
import android.graphics.Color;
import android.widget.FrameLayout;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private String server = AppConfig.SERVER;
    private ServicePanel panel;
    private volatile int connection;
    private final Object discoveryLock=new Object();
    private LanLink link;
    private String manual="";
    private String lastLanAddress;
    private static final String LAN_ADDRESS_KEY="lan-address:"+AppConfig.DISCOVERY;
    private ConnectivityManager connectivity;
    private Network lastNetwork;
    private final ConnectivityManager.NetworkCallback changes=new ConnectivityManager.NetworkCallback(){
        @Override public void onAvailable(Network network) {
            runOnUiThread(()->{
                boolean changed=lastNetwork!=null && !lastNetwork.equals(network);
                lastNetwork=network;
                if(changed && !isDestroyed() && link!=null && panel==null && manual.isEmpty()) {
                    // Keep the current page, including any unsent answers, on a network change.
                    locate(true);
                }
            });
        }
    };
    private static final int CAMERA_PERMISSION = 41;
    private static final int LOCATION_PERMISSION = 42;
    private static final int FILE_CHOOSER = 43;
    private static final int SAVE_ATTACHMENT = 44;
    private WebView browser;
    private FrameLayout content;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private PermissionRequest pendingCamera;
    private AlertDialog cameraDialog;
    private boolean cameraRuntimePending;
    private ValueCallback<Uri[]> pendingFiles;
    private boolean fileChooserOpen;
    private String attachmentUrl;
    private String attachmentSession;
    private boolean saving;
    private String locationOrigin;
    private GeolocationPermissions.Callback pendingLocation;
    private AlertDialog locationDialog;
    private boolean locationRuntimePending;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (AppConfig.SERVER.startsWith("https://")) {
            String saved=ServiceOrigin.parse(getPreferences(MODE_PRIVATE).getString("service",null));
            if (saved!=null) server=saved;
        }
        if (!AppConfig.DISCOVERY.isEmpty() && server.equals(AppConfig.SERVER)) {
            link=new LanLink(AppConfig.DISCOVERY,5000);
            manual=getPreferences(MODE_PRIVATE).getString("lan-manual","");
            lastLanAddress=LanLink.privateIp(getPreferences(MODE_PRIVATE).getString(LAN_ADDRESS_KEY,null));
            connectivity=getSystemService(ConnectivityManager.class);
            connectivity.registerDefaultNetworkCallback(changes);
        }
        content = new FrameLayout(this);
        int systemBarBackground = Color.rgb(224, 248, 244);
        content.setBackgroundColor(systemBarBackground);
        getWindow().setStatusBarColor(systemBarBackground);
        getWindow().setNavigationBarColor(systemBarBackground);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController controller = getWindow().getDecorView().getWindowInsetsController();
            if (controller != null) controller.setSystemBarsAppearance(lightBars, lightBars);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        content.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                var bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            }
            return insets;
        });
        browser = new WebView(this);
        browser.getSettings().setUserAgentString(browser.getSettings().getUserAgentString() + " TracingLightAndroid/1");
        browser.getSettings().setJavaScriptEnabled(true);
        browser.getSettings().setDomStorageEnabled(true);
        browser.getSettings().setGeolocationEnabled(true);
        browser.getSettings().setAllowFileAccess(false);
        browser.getSettings().setAllowContentAccess(false);
        browser.setDownloadListener((url, agent, disposition, mime, length) -> chooseDestination(url));
        browser.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String address, android.graphics.Bitmap favicon) {
                finishFiles(null);
                finishLocation(false);
                clearAttachment();
            }
            @Override public void onPageFinished(WebView view, String address) {
                if (!isServer(Uri.parse(address))) return;
                if (panel!=null) return;
                String path = Uri.parse(address).getPath();
                if (path != null && path.matches("/(student|teacher|ta|admin)(/.*)?")) {
                    String workspace = "/" + path.split("/")[1];
                    getPreferences(MODE_PRIVATE).edit().putString("workspace:"+server, workspace).apply();
                }
                CookieManager.getInstance().flush();
                if(link!=null && "/".equals(path)) {
                    // The login page loads the demo directory after its first paint.
                    view.postDelayed(()->CookieManager.getInstance().flush(),1500);
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (isServer(url)) return false;
                if (request.isForMainFrame() && "https".equals(url.getScheme())) {
                    Intent external = new Intent(Intent.ACTION_VIEW, url);
                    try { startActivity(external); } catch (android.content.ActivityNotFoundException ignored) {}
                }
                return true;
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, android.webkit.WebResourceResponse response) {
                if (!request.isForMainFrame() || !isServer(request.getUrl()) || response.getStatusCode()<400) return;
                showPanel("服务暂不可用，请重试或检查服务地址。",false,false);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && isServer(request.getUrl())) {
                    if(link!=null && manual.isEmpty() && panel==null) locate(false);
                    else if(panel==null) showPanel("连接中断，请检查网络和电脑上的溯光服务。",false,false);
                }
            }
        });
        browser.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                int mode = params.getMode();
                if (!onServerPage() || fileChooserOpen
                        || (mode != FileChooserParams.MODE_OPEN && mode != FileChooserParams.MODE_OPEN_MULTIPLE)) {
                    callback.onReceiveValue(null);
                    return true;
                }
                // Keep WebView file access disabled. Android grants temporary reads only for picks.
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                String[] acceptTypes = params.getAcceptTypes();
                String[] mimeTypes = java.util.Arrays.stream(acceptTypes == null ? new String[0] : acceptTypes)
                        .filter(type -> type != null && !type.trim().isEmpty())
                        .map(type -> type.startsWith(".")
                                ? android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.substring(1).toLowerCase(java.util.Locale.ROOT))
                                : type)
                        .filter(type -> type != null && type.contains("/"))
                        .distinct().toArray(String[]::new);
                intent.setType(mimeTypes.length == 1 ? mimeTypes[0] : "*/*");
                if (mimeTypes.length > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes);
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, mode == FileChooserParams.MODE_OPEN_MULTIPLE);
                pendingFiles = callback;
                fileChooserOpen = true;
                try { startActivityForResult(intent, FILE_CHOOSER); }
                catch (android.content.ActivityNotFoundException exception) {
                    fileChooserOpen = false;
                    finishFiles(null);
                }
                return true;
            }

            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (!onServerPage() || !isServer(Uri.parse(origin)) || pendingLocation != null || locationRuntimePending) {
                    callback.invoke(origin, false, false);
                    return;
                }
                pendingLocation = callback;
                locationOrigin = origin;
                locationDialog = new AlertDialog.Builder(MainActivity.this)
                        .setTitle("允许溯光使用位置？")
                        .setMessage("仅用于当前页面的定位签到。")
                        .setNegativeButton("拒绝", (dialog, which) -> finishLocation(false))
                        .setPositiveButton("允许", (dialog, which) -> {
                            if (pendingLocation != callback) return;
                            if (hasLocationPermission()) finishLocation(true);
                            else {
                                locationRuntimePending = true;
                                requestPermissions(new String[] {
                                    Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION,
                                }, LOCATION_PERMISSION);
                            }
                        })
                        .setOnCancelListener(dialog -> finishLocation(false))
                        .show();
            }

            @Override public void onGeolocationPermissionsHidePrompt() { finishLocation(false); }

            @Override public void onPermissionRequest(PermissionRequest request) {
                String[] resources = request.getResources();
                if (!isServer(request.getOrigin()) || pendingCamera != null || cameraRuntimePending || resources.length != 1
                        || !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0])) {
                    request.deny();
                    return;
                }
                pendingCamera = request;
                cameraDialog = new AlertDialog.Builder(MainActivity.this)
                        .setTitle("允许溯光使用摄像头？")
                        .setMessage("用于当前页面的摄像头检查。")
                        .setNegativeButton("拒绝", (dialog, which) -> { if (pendingCamera == request) finishCamera(false); })
                        .setPositiveButton("允许", (dialog, which) -> {
                            if (pendingCamera != request) return;
                            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) finishCamera(true);
                            else {
                                cameraRuntimePending = true;
                                requestPermissions(new String[] { Manifest.permission.CAMERA }, CAMERA_PERMISSION);
                            }
                        })
                        .setOnCancelListener(dialog -> { if (pendingCamera == request) finishCamera(false); })
                        .show();
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingCamera == request) {
                    pendingCamera = null;
                    closeCameraDialog();
                }
            }
            @Override public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreen != null) { callback.onCustomViewHidden(); return; }
                fullscreen = view;
                fullscreenCallback = callback;
                browser.setVisibility(View.GONE);
                content.addView(view, new FrameLayout.LayoutParams(-1, -1));
            }
            @Override public void onHideCustomView() { exitFullscreen(); }
        });
        content.addView(browser, new FrameLayout.LayoutParams(-1, -1));
        setContentView(content);
        if (("cn.tracinglight.mobile.SERVER".equals(getIntent().getAction()) && server.startsWith("https://"))
                || server.equals("https://configure.invalid")) {
            getIntent().setAction(Intent.ACTION_MAIN);
            editService();
        } else if (link!=null || state==null || !server.equals(state.getString("origin")) || browser.restoreState(state)==null) {
            connect(server);
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if(!"cn.tracinglight.mobile.SERVER".equals(intent.getAction()) || !server.startsWith("https://")) return;
        String current=browser.getUrl();
        if(fullscreen!=null || saving || fileChooserOpen ||
                (current!=null && current.matches(".*/student/exams/[0-9]+/take([/?#].*)?"))) {
            Toast.makeText(this,"请先完成当前操作再切换服务",Toast.LENGTH_SHORT).show();
            return;
        }
        editService();
    }

    private boolean isServer(Uri url) {
        Uri origin = Uri.parse(server);
        return origin.getScheme().equals(url.getScheme())
                && origin.getHost().equalsIgnoreCase(url.getHost())
                && port(origin) == port(url) && url.getUserInfo() == null;
    }

    private void editService() {
        if (!server.startsWith("https://")) { connect(server); return; }
        showPanel(AppConfig.DISCOVERY.isEmpty()?"仅填写学校或管理员提供的 HTTPS 地址。更换服务后需重新登录。":
            "手机开热点让电脑加入，或让两台设备连接同一 Wi-Fi。也可以手动填写电脑 IP。",false,true);
    }

    private void showPanel(String message,boolean loading,boolean edit) {
        connection++;
        if (panel!=null) content.removeView(panel);
        browser.setVisibility(View.INVISIBLE);
        panel=new ServicePanel(this,server,message,loading,edit,this::connect,this::editService,manual,this::chooseLocal);
        content.addView(panel,new FrameLayout.LayoutParams(-1,-1));
    }

    private void chooseLocal(String address) {
        if(AppConfig.DISCOVERY.isEmpty() || (!address.isEmpty() && LanLink.privateIp(address)==null)) return;
        manual=address;
        if(link!=null) {
            getPreferences(MODE_PRIVATE).edit().putString("lan-manual",manual).apply();
            locate(false,address.isEmpty());
            return;
        }
        connect(AppConfig.SERVER);
    }

    private String discover(LanLink active) throws java.io.IOException {
        WifiManager wifi=(WifiManager)getApplicationContext().getSystemService(WIFI_SERVICE);
        WifiManager.MulticastLock lock=wifi==null?null:wifi.createMulticastLock("tracinglight-discovery");
        try {
            if(lock!=null) lock.acquire();
            return active.find(5200);
        } finally { if(lock!=null && lock.isHeld()) lock.release(); }
    }

    private void locate(boolean background) {
        locate(background,false);
    }

    private void locate(boolean background,boolean findNow) {
        final boolean automatic=manual.isEmpty();
        final String preferred=automatic ? (findNow?null:lastLanAddress) : manual;
        if(!background) showPanel(preferred==null?"正在查找同一网络中的溯光电脑…":"正在连接电脑…",true,false);
        final int ticket=connection;
        final LanLink active=link;
        new Thread(()->{
            LanLink.Attempt attempt;
            try {
                synchronized(discoveryLock) {
                    if(ticket!=connection) return;
                    attempt=LanLink.connect(preferred,automatic,()->{
                        if(ticket!=connection) return null;
                        return discover(active);
                    },address->{
                        if(ticket!=connection) return -1;
                        active.route(address);
                        return probe(AppConfig.SERVER);
                    });
                }
            } catch(java.net.BindException busy) { attempt=new LanLink.Attempt(null,-3); }
              catch(java.io.IOException | SecurityException unavailable) { attempt=new LanLink.Attempt(null,-1); }
            final LanLink.Attempt result=attempt;
            runOnUiThread(()->{
                if(isDestroyed() || ticket!=connection) return;
                int status=result.status;
                if(status==200) {
                    if(automatic && !result.address.equals(lastLanAddress)) {
                        lastLanAddress=result.address;
                        getPreferences(MODE_PRIVATE).edit().putString(LAN_ADDRESS_KEY,lastLanAddress).apply();
                    }
                    if(!background) openWorkspace();
                    return;
                }
                if(!background) showPanel(status==-2?"电脑证书与此安装包不匹配，请检查服务地址。":
                    status==-3?"本机 5000 端口被占用，请关闭端口转发或其他溯光实例。":
                    "未连接到电脑。请启动溯光并连接同一 Wi-Fi 或手机热点，也可在服务设置中填写电脑 IP。",false,false);
                if(automatic && status==-1) {
                    final int retry=connection;
                    content.postDelayed(()->{
                        if(!isDestroyed() && !isFinishing() && retry==connection && hasWindowFocus()) locate(background);
                    },5500);
                }
            });
        },"tl-lan-discovery").start();
    }

    private void connect(String next) {
        if (!server.equals(next)) {
            boolean automatic=!AppConfig.DISCOVERY.isEmpty() && next.equals(AppConfig.SERVER);
            if (!automatic && !next.equals(ServiceOrigin.parse(next))) return;
            new AlertDialog.Builder(this).setTitle("切换服务？").setMessage("仅连接可信的溯光服务。切换后将清除当前登录状态。")
                .setNegativeButton("取消",null).setPositiveButton("切换",(d,w)->{
                    connection++;
                    browser.stopLoading();
                    CookieManager.getInstance().removeAllCookies(removed->{
                        if (isDestroyed()) return;
                        android.webkit.WebStorage.getInstance().deleteAllData();
                        browser.clearCache(true);
                        if(automatic) getPreferences(MODE_PRIVATE).edit().remove("service").putString("lan-manual",manual).apply();
                        else getPreferences(MODE_PRIVATE).edit().putString("service",next).apply();
                        recreate();
                    });
                }).show();
            return;
        }
        if(link!=null) { locate(false); return; }
        if (!server.startsWith("https://")) {
            if (panel!=null) content.removeView(panel);
            panel=null; browser.setVisibility(View.VISIBLE);
            browser.loadUrl(server+startPath());
            return;
        }
        showPanel("正在连接教学平台…",true,false);
        final int ticket=connection;
        new Thread(()->{
            int result=probe(next);
            runOnUiThread(()->{
                if (isDestroyed() || ticket!=connection) return;
                if (result!=200) {
                    showPanel(result==-2?"服务证书校验失败，请检查地址或联系管理员。":
                        "暂时无法连接。请检查网络，并确认电脑上的溯光服务已启动。",false,false);
                } else openWorkspace();
            });
        },"tracinglight-service").start();
    }

    private static int probe(String origin) {
        javax.net.ssl.HttpsURLConnection c=null;
        try {
            java.net.URL url=new java.net.URL(origin+"/");
            boolean local=!AppConfig.DISCOVERY.isEmpty() && origin.equals(AppConfig.SERVER);
            c=(javax.net.ssl.HttpsURLConnection)(local ? url.openConnection(java.net.Proxy.NO_PROXY) : url.openConnection());
            if(local) c.setRequestProperty("Connection","close");
            c.setConnectTimeout(6000);c.setReadTimeout(7000);
            c.setUseCaches(false);c.setInstanceFollowRedirects(false);
            int status=c.getResponseCode();
            if (status!=200 || c.getContentType()==null || !c.getContentType().startsWith("text/html")) return -1;
            try (java.io.InputStream in=c.getInputStream()) {
                byte[] head=new byte[32768];int n=0;
                while(n<head.length) {
                    int count=in.read(head,n,head.length-n);
                    if (count<0) break;
                    n+=count;
                    if(new String(head,0,n,java.nio.charset.StandardCharsets.UTF_8).contains("TracingLight")) return 200;
                }
            }
            return -1;
        } catch (javax.net.ssl.SSLException badCertificate) { return -2; }
          catch (java.io.IOException unavailable) { return -1; }
        finally { if(c!=null)c.disconnect(); }
    }

    private void openWorkspace() {
        content.removeView(panel);panel=null;
        browser.setVisibility(View.VISIBLE);
        browser.loadUrl(server+startPath());
    }

    private static int port(Uri url) {
        return url.getPort() >= 0 ? url.getPort() : "https".equals(url.getScheme()) ? 443 : 80;
    }

    private boolean onServerPage() {
        return browser.getUrl() != null && isServer(Uri.parse(browser.getUrl()));
    }

    private void finishFiles(Uri[] files) {
        ValueCallback<Uri[]> callback = pendingFiles;
        pendingFiles = null;
        if (callback != null) callback.onReceiveValue(files);
    }

    private void clearAttachment() {
        attachmentUrl = null;
        attachmentSession = null;
    }

    private void chooseDestination(String url) {
        String name = AttachmentDownload.filename(server, url);
        if (!onServerPage() || name == null) {
            Toast.makeText(this, "请在浏览器中下载此类文件", Toast.LENGTH_SHORT).show();
            return;
        }
        if (saving) {
            Toast.makeText(this, "请等待当前附件保存完成", Toast.LENGTH_SHORT).show();
            return;
        }
        attachmentSession = AttachmentDownload.session(CookieManager.getInstance().getCookie(url));
        if (attachmentSession == null) {
            Toast.makeText(this, "登录已失效，请重新登录", Toast.LENGTH_SHORT).show();
            return;
        }
        attachmentUrl = url;
        saving = true;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/octet-stream")
                .putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(intent, SAVE_ATTACHMENT);
        } catch (android.content.ActivityNotFoundException unavailable) {
            saving = false;
            clearAttachment();
            Toast.makeText(this, "未找到系统文件保存工具", Toast.LENGTH_SHORT).show();
        }
    }

    private void saveAttachment(Uri target) {
        String url = attachmentUrl;
        String session = attachmentSession;
        clearAttachment();
        saving = false;
        if (target == null) return;
        if (url == null || session == null || !onServerPage()
                || !session.equals(AttachmentDownload.session(CookieManager.getInstance().getCookie(url)))
                || !"content".equals(target.getScheme())
                || checkUriPermission(target, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                        != PackageManager.PERMISSION_GRANTED) {
            Toast.makeText(this, "页面、登录或保存权限已变化，请重新下载", Toast.LENGTH_LONG).show();
            return;
        }
        saving = true;
        Toast.makeText(this, "正在保存作业附件", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            boolean completed;
            try {
                AttachmentDownload.save(server, url, session, () -> getContentResolver().openOutputStream(target, "wt"));
                completed = true;
            } catch (java.io.IOException | RuntimeException error) {
                completed = false;
            }
            String message = completed ? "作业附件已保存" : "附件未完整保存，请检查网络和访问权限后重新下载";
            runOnUiThread(() -> {
                saving = false;
                if (!isDestroyed()) Toast.makeText(this, message, Toast.LENGTH_LONG).show();
            });
        }, "save-assignment-attachment").start();
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == SAVE_ATTACHMENT) {
            saveAttachment(result == RESULT_OK && data != null ? data.getData() : null);
            return;
        }
        if (code != FILE_CHOOSER) return;
        fileChooserOpen = false;
        if (pendingFiles == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            android.content.ClipData selected = data.getClipData();
            if (selected != null) {
                files = new Uri[selected.getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = selected.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                files = new Uri[] { data.getData() };
            }
        }
        if (files != null && onServerPage()) {
            for (Uri file : files) {
                if (file == null || !"content".equals(file.getScheme())
                        || checkUriPermission(file, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                != PackageManager.PERMISSION_GRANTED) {
                    finishFiles(null);
                    return;
                }
            }
            finishFiles(files);
        } else finishFiles(null);
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void finishLocation(boolean allowed) {
        GeolocationPermissions.Callback callback = pendingLocation;
        String origin = locationOrigin;
        pendingLocation = null;
        locationOrigin = null;
        if (locationDialog != null) {
            locationDialog.dismiss();
            locationDialog = null;
        }
        if (callback != null) callback.invoke(origin, allowed && onServerPage(), false);
    }

    private void finishCamera(boolean allowed) {
        PermissionRequest request = pendingCamera;
        pendingCamera = null;
        closeCameraDialog();
        if (request == null) return;
        if (allowed && browser.getUrl() != null && isServer(Uri.parse(browser.getUrl()))) {
            request.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
        } else request.deny();
    }

    private void closeCameraDialog() {
        if (cameraDialog == null) return;
        cameraDialog.dismiss();
        cameraDialog = null;
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == CAMERA_PERMISSION) {
            cameraRuntimePending = false;
            finishCamera(results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED);
        }
        if (code == LOCATION_PERMISSION) {
            locationRuntimePending = false;
            finishLocation(hasLocationPermission());
        }
    }

    private String startPath() {
        String cookies = CookieManager.getInstance().getCookie(server);
        if (cookies == null) return "/";
        for (String cookie : cookies.split(";")) {
            if (cookie.trim().startsWith("tracinglight_token=")) {
                String workspace = getPreferences(MODE_PRIVATE).getString("workspace:"+server, "/");
                // Open the actual landing page without replaying cached role-root redirects.
                switch (workspace) {
                    case "/student": return "/student/learn";
                    case "/teacher": return "/teacher/analytics";
                    case "/ta": case "/admin": return workspace;
                    default: return "/";
                }
            }
        }
        return "/";
    }

    @Override protected void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    private void exitFullscreen() {
        if (fullscreen == null) return;
        content.removeView(fullscreen);
        fullscreen = null;
        browser.setVisibility(View.VISIBLE);
        fullscreenCallback.onCustomViewHidden();
        fullscreenCallback = null;
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        if (panel==null) { state.putString("origin",server);browser.saveState(state); }
        super.onSaveInstanceState(state);
    }

    @Override public void onBackPressed() {
        if (panel!=null) super.onBackPressed();
        else if (fullscreen != null) exitFullscreen();
        else if (browser.canGoBack()) browser.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        connection++;
        if(connectivity!=null) connectivity.unregisterNetworkCallback(changes);
        if(link!=null) link.close();
        clearAttachment();
        finishFiles(null);
        finishLocation(false);
        finishCamera(false);
        exitFullscreen();
        content.removeView(browser);
        browser.destroy();
        super.onDestroy();
    }
}
