package io.github.albiejacobs4droid.homecompass;

import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Downloads offline map files (PMTiles) into the app's private storage and reads byte ranges
 * from them, so the map can be drawn with no internet connection.
 */
@CapacitorPlugin(name = "OfflineMaps")
public class OfflineMapsPlugin extends Plugin {
    private final ExecutorService pool = Executors.newFixedThreadPool(3);
    private final Map<String, RandomAccessFile> open = new HashMap<>();
    private final Map<String, Boolean> cancelled = new HashMap<>();

    private File dir() {
        File d = new File(getContext().getFilesDir(), "maps");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private static boolean safeName(String n) {
        return n != null && n.matches("[a-z0-9-]+\\.pmtiles");
    }

    @PluginMethod
    public void list(PluginCall call) {
        JSArray files = new JSArray();
        File[] all = dir().listFiles();
        if (all != null) for (File f : all) {
            if (!f.getName().endsWith(".pmtiles")) continue;
            JSObject o = new JSObject();
            o.put("name", f.getName());
            o.put("bytes", f.length());
            files.put(o);
        }
        JSObject r = new JSObject();
        r.put("files", files);
        long free = dir().getUsableSpace();
        r.put("freeBytes", free);
        call.resolve(r);
    }

    @PluginMethod
    public void download(PluginCall call) {
        final String url = call.getString("url");
        final String name = call.getString("name");
        if (url == null || !url.startsWith("https://") || !safeName(name)) { call.reject("Bad download"); return; }
        cancelled.put(name, false);
        call.setKeepAlive(true);
        pool.execute(() -> {
            File tmp = new File(dir(), name + ".part"), out = new File(dir(), name);
            HttpURLConnection c = null;
            try {
                URL u = new URL(url);
                int hops = 0;
                while (true) {
                    c = (HttpURLConnection) u.openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(60000);
                    int code = c.getResponseCode();
                    if (code >= 300 && code < 400 && hops++ < 5) {
                        u = new URL(u, c.getHeaderField("Location"));
                        c.disconnect();
                        continue;
                    }
                    if (code != 200) throw new Exception("Server answered " + code);
                    break;
                }
                long total = c.getContentLengthLong(), got = 0, lastSent = 0;
                try (InputStream in = c.getInputStream(); FileOutputStream fo = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[256 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (Boolean.TRUE.equals(cancelled.get(name))) throw new Exception("cancelled");
                        fo.write(buf, 0, n);
                        got += n;
                        if (got - lastSent > 1024 * 1024 || got == total) {
                            lastSent = got;
                            JSObject p = new JSObject();
                            p.put("name", name); p.put("got", got); p.put("total", total);
                            notifyListeners("progress", p);
                        }
                    }
                }
                closeFile(name);
                if (out.exists()) out.delete();
                if (!tmp.renameTo(out)) throw new Exception("Could not save the file");
                JSObject r = new JSObject();
                r.put("name", name); r.put("bytes", out.length());
                call.resolve(r);
            } catch (Exception e) {
                tmp.delete();
                call.reject(e.getMessage() == null ? "Download failed" : e.getMessage());
            } finally {
                if (c != null) c.disconnect();
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled.put(call.getString("name", ""), true);
        call.resolve();
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String name = call.getString("name");
        if (!safeName(name)) { call.reject("Bad name"); return; }
        closeFile(name);
        new File(dir(), name).delete();
        call.resolve();
    }

    /** Reads `length` bytes at `offset` and returns them as base64. */
    @PluginMethod
    public void read(PluginCall call) {
        final String name = call.getString("name");
        // Capacitor's getLong/getInt ignore numbers of the other size, so read them as plain numbers.
        final Object o = call.getData().opt("offset"), l = call.getData().opt("length");
        final long offset = o instanceof Number ? ((Number) o).longValue() : 0L;
        final int length = l instanceof Number ? ((Number) l).intValue() : 0;
        if (!safeName(name) || length <= 0 || length > 64 * 1024 * 1024) { call.reject("Bad read"); return; }
        pool.execute(() -> {
            try {
                byte[] buf = new byte[length];
                int n;
                synchronized (open) {
                    RandomAccessFile f = open.get(name);
                    if (f == null) { f = new RandomAccessFile(new File(dir(), name), "r"); open.put(name, f); }
                    f.seek(offset);
                    n = 0;
                    while (n < length) { int k = f.read(buf, n, length - n); if (k < 0) break; n += k; }
                }
                if (n < 0) n = 0;
                JSObject r = new JSObject();
                r.put("data", Base64.encodeToString(buf, 0, n, Base64.NO_WRAP));
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Could not read the map file");
            }
        });
    }

    private void closeFile(String name) {
        synchronized (open) {
            RandomAccessFile f = open.remove(name);
            if (f != null) try { f.close(); } catch (Exception ignored) {}
        }
    }
}
