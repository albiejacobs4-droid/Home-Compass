package io.github.albiejacobs4droid.homecompass;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The web app's handle on DriveService: start or update it for a trip, stop it, and collect the route it recorded. */
@CapacitorPlugin(name = "DriveWatch")
public class DriveWatchPlugin extends Plugin {
    private static String askedFor = "";
    private static double num(PluginCall call, String k, double def) {
        Object o = call.getData().opt(k); // Capacitor's getDouble ignores whole numbers
        return o instanceof Number ? ((Number) o).doubleValue() : def;
    }

    @PluginMethod
    public void start(PluginCall call) {
        String id = call.getString("id", "");
        if (!id.equals(DriveService.tripId)) {
            synchronized (DriveService.points) { DriveService.points.clear(); }
            DriveService.arrived = 0;
        }
        DriveService.tripId = id;
        DriveService.name = call.getString("name", "your place");
        DriveService.tLat = num(call, "lat", 0);
        DriveService.tLng = num(call, "lng", 0);
        DriveService.imperial = Boolean.TRUE.equals(call.getBoolean("imperial", false));
        DriveService.watch = Boolean.TRUE.equals(call.getBoolean("watch", true));
        if (!DriveService.watch) ((android.app.NotificationManager) getContext().getSystemService(android.content.Context.NOTIFICATION_SERVICE)).cancel(DriveService.ID_WATCH);
        // Without location allowed, Android would refuse the service (and crash the app), so don't start it
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            call.reject("Location not allowed"); return;
        }
        // Android 13+: notifications need the user's OK, asked once per trip. The trip still records without it.
        if (Build.VERSION.SDK_INT >= 33 && !id.equals(askedFor) && getActivity() != null
            && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askedFor = id;
            getActivity().runOnUiThread(() -> ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.POST_NOTIFICATIONS}, 4142));
        }
        if (DriveService.arrived == 0) {
            try { ContextCompat.startForegroundService(getContext(), new Intent(getContext(), DriveService.class)); }
            catch (Exception e) { call.reject("Couldn't start: " + e.getMessage()); return; }
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopService(getContext());
        call.resolve();
    }

    static void stopService(android.content.Context c) {
        DriveService.tripId = "";
        c.stopService(new Intent(c, DriveService.class));
        ((android.app.NotificationManager) c.getSystemService(android.content.Context.NOTIFICATION_SERVICE)).cancel(DriveService.ID_WATCH);
    }

    /** Route points recorded after "since" (ms), as [lat, lng, time]. */
    @PluginMethod
    public void take(PluginCall call) {
        double since = num(call, "since", 0);
        JSArray out = new JSArray();
        synchronized (DriveService.points) {
            for (double[] p : DriveService.points) if (p[2] > since) {
                JSArray a = new JSArray();
                try { a.put(p[0]); a.put(p[1]); } catch (org.json.JSONException e) { continue; } // only for NaN, which GPS never gives
                a.put((long) p[2]);
                out.put(a);
            }
        }
        JSObject r = new JSObject();
        r.put("points", out);
        r.put("running", DriveService.running);
        r.put("arrived", DriveService.arrived);
        call.resolve(r);
    }
}
