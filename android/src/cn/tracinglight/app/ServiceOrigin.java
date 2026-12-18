package cn.tracinglight.app;

import java.net.URI;
import java.util.Locale;

/** Canonical HTTPS origin only. Paths, credentials, unusual numeric hosts and loopback are rejected. */
final class ServiceOrigin {
    static String parse(String input) {
        if (input == null || input.length()>280) return null;
        String text=input.trim().toLowerCase(Locale.ROOT);
        if (!text.matches("https://[a-z0-9.-]+(:[0-9]{1,5})?/?")) return null;
        URI uri;
        try { uri=URI.create(text); } catch (IllegalArgumentException bad) { return null; }
        String host=uri.getHost();
        if (host==null || host.length()>253 || !host.contains(".") || host.endsWith(".")
                || host.endsWith(".localhost") || uri.getPort()==0 || uri.getPort()>65535) return null;
        if (host.matches("[0-9.]+")) {
            String[] parts=host.split("\\.");
            if (parts.length!=4) return null;
            for (String part:parts) if (!part.matches("0|[1-9][0-9]{0,2}") || Integer.parseInt(part)>255) return null;
            int first=Integer.parseInt(parts[0]);
            if (first==0 || first==127 || first>=224 || host.startsWith("169.254.")) return null;
        } else if (!host.matches(".*\\.[a-z][a-z0-9-]*")) return null;
        return "https://"+host+(uri.getPort()<0 || uri.getPort()==443 ? "" : ":"+uri.getPort());
    }
}
