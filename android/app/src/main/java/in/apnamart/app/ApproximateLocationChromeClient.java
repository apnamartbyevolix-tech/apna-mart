package in.apnamart.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.GeolocationPermissions;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import java.net.URI;

/** The optional pincode helper needs approximate foreground location only. */
public final class ApproximateLocationChromeClient extends BridgeWebChromeClient {
    private final Bridge bridge;
    private final ActivityResultLauncher<String> permission;
    private GeolocationPermissions.Callback pending;
    private String pendingOrigin;
    private boolean requesting;

    public ApproximateLocationChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        permission = bridge.registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
            requesting = false;
            finish(Boolean.TRUE.equals(granted));
        });
    }

    static boolean sameOrigin(String requested, String configured) {
        try {
            URI origin = new URI(requested), app = new URI(configured);
            return origin.getHost() != null && origin.getHost().equals(app.getHost())
                && origin.getScheme().equals(app.getScheme()) && origin.getPort() == app.getPort()
                && origin.getRawUserInfo() == null && origin.getRawQuery() == null && origin.getRawFragment() == null
                && (origin.getRawPath().isEmpty() || origin.getRawPath().equals("/"));
        } catch (Exception ignored) { return false; }
    }

    static boolean allowedOrigin(String requested, String configured, boolean debug) {
        return StartupActivity.allowedServer(configured, debug) && sameOrigin(requested, configured);
    }

    @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
        String appOrigin = bridge.getServerUrl() != null ? bridge.getServerUrl() : bridge.getLocalUrl();
        boolean debug = (bridge.getContext().getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (!allowedOrigin(origin, appOrigin, debug) || requesting) { callback.invoke(origin, false, false); return; }
        if (ContextCompat.checkSelfPermission(bridge.getContext(), Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
            callback.invoke(origin, true, false);
            return;
        }
        // Capacitor 7 requests FINE too and rejects coarse-only before Android 12.
        pending = callback; pendingOrigin = origin; requesting = true;
        try { permission.launch(Manifest.permission.ACCESS_COARSE_LOCATION); }
        catch (Exception ignored) { requesting = false; finish(false); }
    }

    private void finish(boolean granted) {
        GeolocationPermissions.Callback callback = pending;
        String origin = pendingOrigin;
        pending = null; pendingOrigin = null;
        if (callback != null) callback.invoke(origin, granted, false);
    }

    @Override public void onGeolocationPermissionsHidePrompt() { finish(false); }
}
