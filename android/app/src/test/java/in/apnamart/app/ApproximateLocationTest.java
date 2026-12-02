package in.apnamart.app;

import org.junit.Test;
import static org.junit.Assert.*;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

public class ApproximateLocationTest {
    @Test public void nativeManifestRequestsOnlyOptionalApproximateForegroundLocation() throws Exception {
        File file = new File("src/main/AndroidManifest.xml");
        if (!file.isFile()) file = new File("app/src/main/AndroidManifest.xml");
        String manifest = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
        assertTrue(manifest.contains("android.permission.ACCESS_COARSE_LOCATION"));
        assertFalse(manifest.contains("android.permission.ACCESS_FINE_LOCATION"));
        assertFalse(manifest.contains("android.permission.ACCESS_BACKGROUND_LOCATION"));
    }

    @Test public void geolocationAllowsOnlyTheConfiguredAppOrigin() {
        assertTrue(ApproximateLocationChromeClient.sameOrigin("https://apna-mart.in/", "https://apna-mart.in"));
        assertTrue(ApproximateLocationChromeClient.sameOrigin("http://127.0.0.1:5402/", "http://127.0.0.1:5402"));
        for (String origin : new String[]{"https://apna-mart.in.evil.invalid", "http://apna-mart.in", "https://user@apna-mart.in", "https://apna-mart.in/other", "https://apna-mart.in?evil=1", "https://apna-mart.in#evil", "https://apna-mart.in:8443", "null", ""})
            assertFalse(origin, ApproximateLocationChromeClient.sameOrigin(origin, "https://apna-mart.in"));
        assertFalse(ApproximateLocationChromeClient.sameOrigin("http://127.0.0.1:5402", "http://127.0.0.1:9999"));
    }

    @Test public void releaseNeverGrantsAnUnapprovedConfiguredOrigin() {
        assertTrue(ApproximateLocationChromeClient.allowedOrigin("https://apna-mart.in/", "https://apna-mart.in", false));
        assertFalse(ApproximateLocationChromeClient.allowedOrigin("https://attacker.invalid/", "https://attacker.invalid", false));
        assertFalse(ApproximateLocationChromeClient.allowedOrigin("http://127.0.0.1:5402/", "http://127.0.0.1:5402", false));
        assertTrue(ApproximateLocationChromeClient.allowedOrigin("http://127.0.0.1:5402/", "http://127.0.0.1:5402", true));
        assertFalse(ApproximateLocationChromeClient.allowedOrigin("http://127.0.0.1:9999/", "http://127.0.0.1:9999", true));
    }
}
