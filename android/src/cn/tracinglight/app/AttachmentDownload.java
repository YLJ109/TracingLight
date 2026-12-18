package cn.tracinglight.app;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Download only the application's private assignment files, never arbitrary WebView URLs. */
final class AttachmentDownload {
    private static final int LIMIT = 20 * 1024 * 1024;

    interface Destination {
        OutputStream open() throws IOException;
    }

    static String filename(String server, String url) {
        String prefix = server + "/api/assignment-attachments/";
        if (url == null || !url.startsWith(prefix)) return null;
        String name = url.substring(prefix.length());
        return name.matches("[1-9][0-9]*-[a-f0-9]{32}\\.[a-z0-9]+") ? name : null;
    }

    static String session(String cookies) {
        if (cookies == null) return null;
        for (String cookie : cookies.split(";")) {
            String value = cookie.trim();
            if (value.matches("tracinglight_token=[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+")) {
                return value;
            }
        }
        return null;
    }

    static void save(String server, String url, String cookie, Destination destination) throws IOException {
        String name = filename(server, url);
        if (name == null || cookie == null || !cookie.equals(session(cookie))) {
            throw new IOException("Invalid attachment request");
        }
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(20000);
            connection.setRequestProperty("Cookie", cookie);
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (connection.getResponseCode() != 200
                    || !"application/octet-stream".equalsIgnoreCase(connection.getContentType())
                    || !("attachment; filename=\"" + name + "\"").equals(connection.getHeaderField("Content-Disposition"))) {
                throw new IOException("Attachment unavailable");
            }
            long expected = connection.getContentLengthLong();
            if (expected == 0 || expected > LIMIT) throw new IOException("Invalid attachment size");
            try (InputStream input = connection.getInputStream(); OutputStream output = destination.open()) {
                if (output == null) throw new IOException("Cannot open destination");
                byte[] buffer = new byte[32768];
                int total = 0;
                int count;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > LIMIT || (expected >= 0 && total > expected)) {
                        throw new IOException("Unexpected attachment size");
                    }
                    output.write(buffer, 0, count);
                }
                if (total == 0 || (expected >= 0 && total != expected)) {
                    throw new IOException("Incomplete attachment");
                }
            }
        } finally {
            connection.disconnect();
        }
    }
}
