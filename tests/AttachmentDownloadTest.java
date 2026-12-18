package cn.tracinglight.app;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLStreamHandler;
import java.util.Arrays;

/** Isolated JVM only. No HTTP requests leave the test process. */
public final class AttachmentDownloadTest {
    private static final String SERVER = "https://learning.invalid:8443";
    private static final String FILE = "12-0123456789abcdef0123456789abcdef.pdf";
    private static final String ADDRESS = SERVER + "/api/assignment-attachments/" + FILE;
    private static final String COOKIE = "tracinglight_token=fake.test.session";
    private static final byte[] DATA = {1, 2, 3, 4};
    private static FakeResponse response;

    private static final class FakeResponse extends HttpURLConnection {
        int status = 200;
        String mime = "application/octet-stream";
        String filename = FILE;
        byte[] body = DATA;
        long length = DATA.length;
        boolean closed;

        FakeResponse(URL target) { super(target); }
        @Override public void connect() {}
        @Override public void disconnect() { closed = true; }
        @Override public boolean usingProxy() { return false; }
        @Override public int getResponseCode() {
            assert !getInstanceFollowRedirects() && !getUseCaches();
            assert getConnectTimeout() > 0 && getReadTimeout() > 0;
            assert COOKIE.equals(getRequestProperty("Cookie"));
            return status;
        }
        @Override public long getContentLengthLong() { return length; }
        @Override public String getContentType() { return mime; }
        @Override public String getHeaderField(String name) {
            assert name.equals("Content-Disposition");
            return "attachment; filename=\"" + filename + "\"";
        }
        @Override public InputStream getInputStream() { return new ByteArrayInputStream(body); }
    }

    private static void reject(String url, String cookie) throws Exception {
        try {
            AttachmentDownload.save(SERVER, url, cookie, () -> {
                throw new AssertionError("Unexpected destination write");
            });
            throw new AssertionError("Expected rejection");
        } catch (IOException expected) {
            assert response == null || response.closed;
        }
    }

    public static void main(String[] args) throws Exception {
        if (!AttachmentDownloadTest.class.desiredAssertionStatus()) throw new AssertionError("Use -ea");
        URL.setURLStreamHandlerFactory(scheme -> new URLStreamHandler() {
            @Override protected HttpURLConnection openConnection(URL url) {
                if (!url.toString().equals(ADDRESS) || response == null) throw new AssertionError("Unexpected URL");
                return response;
            }
        });
        assert FILE.equals(AttachmentDownload.filename(SERVER, ADDRESS));
        assert COOKIE.equals(AttachmentDownload.session("other=a; " + COOKIE + "; extra=b"));
        assert AttachmentDownload.session("tracinglight_token=invalid") == null;
        for (String invalid : new String[] {
                ADDRESS.replace("https:", "http:"), ADDRESS.replace(":8443", ""),
                ADDRESS.replace("learning.invalid", "learning.invalid.bad.invalid"),
                ADDRESS.replace("learning.invalid", "alice@learning.invalid"),
                ADDRESS + "?token=invalid", ADDRESS + "#fragment", ADDRESS + "/../other",
                ADDRESS.replace(FILE, "%2F" + FILE), SERVER + "/uploads/" + FILE
        }) reject(invalid, COOKIE);
        reject(ADDRESS, COOKIE + "; extra=b");
        reject(ADDRESS, null);
        URL url = new URL(ADDRESS);
        for (int status : new int[] {302, 401, 403, 404, 500}) {
            response = new FakeResponse(url);
            response.status = status;
            reject(ADDRESS, COOKIE);
        }
        response = new FakeResponse(url);
        response.length = 20 * 1024 * 1024 + 1;
        reject(ADDRESS, COOKIE);
        response = new FakeResponse(url);
        response.mime = "text/html";
        reject(ADDRESS, COOKIE);
        response = new FakeResponse(url);
        response.filename = "other.pdf";
        reject(ADDRESS, COOKIE);
        response = new FakeResponse(url);
        response.length = -1;
        response.body = new byte[20 * 1024 * 1024 + 1];
        try {
            AttachmentDownload.save(SERVER, ADDRESS, COOKIE, java.io.OutputStream::nullOutputStream);
            throw new AssertionError("Accepted oversized chunked file");
        } catch (IOException expected) {
            assert response.closed;
        }
        response = new FakeResponse(url);
        response.length = DATA.length + 1;
        try {
            AttachmentDownload.save(SERVER, ADDRESS, COOKIE, ByteArrayOutputStream::new);
            throw new AssertionError("Truncated response reported success");
        } catch (IOException expected) {
            assert response.closed;
        }
        for (long length : new long[] {-1, DATA.length}) {
            response = new FakeResponse(url);
            response.length = length;
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            AttachmentDownload.save(SERVER, ADDRESS, COOKIE, () -> output);
            assert response.closed && Arrays.equals(DATA, output.toByteArray());
        }
        System.out.println("Private attachment request and response policies passed offline.");
    }
}
