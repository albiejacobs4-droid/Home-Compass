package io.github.albiejacobs4droid.homecompass;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Runs while a trip is recording (Pro). It keeps reading GPS when the screen is off or another app is open,
 * keeps the route points for the app to collect, and shows a notification with an arrow, the distance and the speed.
 * Smart watches show phone notifications, so the same card appears on the watch.
 * Android doesn't pass "ongoing" notifications to watches, so the watch card is a normal (but silent) notification
 * of its own, next to the required "recording" notification.
 */
public class DriveService extends Service implements LocationListener {
    static final String CH_TRIP = "trip", CH_WATCH = "watch.silent";
    static final int ID_TRIP = 41, ID_WATCH = 42;

    // Set by DriveWatchPlugin
    static volatile String name = "your place", tripId = "";
    static volatile double tLat, tLng;
    static volatile boolean imperial = false, watch = true;
    static volatile boolean running = false;
    static volatile long arrived = 0;
    static final List<double[]> points = new ArrayList<>(); // lat, lng, time (ms)

    private LocationManager lm;
    private long lastNotify = 0, lastMoving = 0, lastWatch = 0;
    private int lastK = -1;
    private String myTrip = null;
    private float course = -1f;
    private double[] lastPt = null;

    static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel trip = new NotificationChannel(CH_TRIP, "Trip recording", NotificationManager.IMPORTANCE_LOW);
        trip.setDescription("Shows while Home Compass records your trip");
        nm.createNotificationChannel(trip);
        NotificationChannel w = new NotificationChannel(CH_WATCH, "Arrow on my watch", NotificationManager.IMPORTANCE_DEFAULT);
        // No sound and no vibration, ever: the phone and the watch should never buzz for this card
        w.setVibrationPattern(new long[]{0});
        w.setDescription("Arrow, distance and speed during a trip, for your smart watch");
        w.setSound(null, null);
        w.enableVibration(false);
        nm.createNotificationChannel(w);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureChannels(this);
        try {
            ServiceCompat.startForeground(this, ID_TRIP, tripNotification("Getting your position…"),
                Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
        } catch (Exception e) { // location not allowed, or Android refused: no recording in the background
            running = false; stopSelf(); return START_NOT_STICKY;
        }
        if (lm == null) {
            lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            try {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000, 0, this, Looper.getMainLooper());
            } catch (Exception e) { running = false; stopSelf(); return START_NOT_STICKY; }
        }
        if (!tripId.equals(myTrip)) { myTrip = tripId; lastPt = null; lastK = -1; lastWatch = 0; course = -1f; lastMoving = 0; }
        running = true;
        lastNotify = 0;
        return START_NOT_STICKY;
    }

    private PendingIntent openApp() {
        Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification tripNotification(String text) {
        return new NotificationCompat.Builder(this, CH_TRIP)
            .setSmallIcon(R.drawable.ic_stat_compass)
            .setContentTitle("Recording your trip to " + name)
            .setContentText(text)
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
            .setLocalOnly(true) // the watch gets its own card
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setContentIntent(openApp())
            .build();
    }

    static final String[] ARROWS = {"⬆", "↗", "➡", "↘", "⬇", "↙", "⬅", "↖"};
    static final String[] TURN = {"ahead", "ahead, to the right", "to your right", "behind you, right", "behind you", "behind you, left", "to your left", "ahead, to the left"};
    static final String[] POINTS = {"north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"};

    String fmtDist(double m) {
        if (imperial) {
            double mi = m / 1609.344;
            if (mi < 0.2) return Math.round(m * 3.28084 / 10) * 10 + " ft";
            return String.format(Locale.US, mi < 10 ? "%.1f mi" : "%.0f mi", mi);
        }
        if (m < 1000) return Math.round(m / 10) * 10 + " m";
        return String.format(Locale.US, m < 10000 ? "%.1f km" : "%.0f km", m / 1000);
    }

    static Bitmap arrowBitmap(float deg) {
        int s = 128;
        Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.rgb(20, 24, 33)); c.drawCircle(s / 2f, s / 2f, s / 2f, p);
        c.rotate(deg, s / 2f, s / 2f);
        Path a = new Path();
        a.moveTo(s / 2f, 14); a.lineTo(s - 30, s - 22); a.lineTo(s / 2f, s - 44); a.lineTo(30, s - 22); a.close();
        p.setColor(Color.rgb(255, 107, 74)); c.drawPath(a, p);
        return b;
    }

    @Override
    public void onLocationChanged(Location l) {
        if (!running || arrived > 0) return;
        float[] r = new float[2];
        Location.distanceBetween(l.getLatitude(), l.getLongitude(), tLat, tLng, r);
        double dist = r[0];
        float bearing = (r[1] + 360f) % 360f;
        float speed = l.hasSpeed() ? l.getSpeed() : 0f;
        long now = System.currentTimeMillis();
        if (l.hasBearing() && speed >= 2f) { course = l.getBearing(); lastMoving = SystemClock.elapsedRealtime(); }
        boolean moving = course >= 0 && SystemClock.elapsedRealtime() - lastMoving < 60000;

        // keep the route, like the app does: good fixes only, every 10 m or more
        if (!l.hasAccuracy() || l.getAccuracy() <= 50) {
            float[] d = new float[1];
            if (lastPt != null) Location.distanceBetween(lastPt[0], lastPt[1], l.getLatitude(), l.getLongitude(), d);
            if (lastPt == null || d[0] >= Math.max(10, l.getAccuracy() / 2)) {
                lastPt = new double[]{l.getLatitude(), l.getLongitude(), now};
                synchronized (points) { points.add(lastPt); if (points.size() > 20000) points.remove(0); }
            }
        }
        if (dist < 30 && (!l.hasAccuracy() || l.getAccuracy() <= 50)) { arrive(); return; }
        if (SystemClock.elapsedRealtime() - lastNotify < 3000) return;
        lastNotify = SystemClock.elapsedRealtime();

        float rel = moving ? (bearing - course + 720f) % 360f : bearing;
        int k = Math.round(rel / 45f) % 8;
        // Keep the arrow steady near a boundary: only turn it once the direction is clearly in the next sector
        if (lastK >= 0 && k != lastK) {
            float off = Math.abs(((rel - lastK * 45f) % 360f + 540f) % 360f - 180f);
            if (off < 22.5f + 10f) k = lastK;
        }
        String sp = imperial ? Math.round(speed * 2.23694) + " mph" : Math.round(speed * 3.6) + " km/h";
        String title = ARROWS[k] + " " + fmtDist(dist) + " · " + sp;
        String text = moving ? name + " is " + TURN[k] : "Stopped · " + name + " is to the " + POINTS[Math.round(bearing / 45f) % 8];
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.notify(ID_TRIP, tripNotification(fmtDist(dist) + " to go · " + sp));
        // Some watches (Garmin) buzz on every update, so the watch card changes only when the arrow turns
        // (at most every 10 seconds) or every 30 seconds for the distance and speed.
        long el = SystemClock.elapsedRealtime();
        boolean due = lastWatch == 0 || (k != lastK && el - lastWatch >= 10000) || el - lastWatch >= 30000;
        boolean post = watch && due;
        if (post) lastWatch = el;
        lastK = k;
        if (post) nm.notify(ID_WATCH, new NotificationCompat.Builder(this, CH_WATCH)
            .setSmallIcon(R.drawable.ic_stat_compass)
            .setLargeIcon(arrowBitmap(rel))
            .setContentTitle(title)
            .setContentText(text)
            .setOnlyAlertOnce(true).setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setDefaults(0).setVibrate(new long[]{0}).setSound(null)
            .setContentIntent(openApp())
            .build());
    }

    private void arrive() {
        arrived = System.currentTimeMillis();
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (watch) nm.notify(ID_WATCH, new NotificationCompat.Builder(this, CH_WATCH)
            .setSmallIcon(R.drawable.ic_stat_compass)
            .setContentTitle("You have arrived")
            .setContentText("You're at " + name + ".")
            .setOnlyAlertOnce(true).setSilent(true)
            .setAutoCancel(true)
            .setContentIntent(openApp())
            .build());
        stopEverything(false);
    }

    private void stopEverything(boolean clearWatch) {
        running = false;
        if (lm != null) { lm.removeUpdates(this); lm = null; }
        if (clearWatch) ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(ID_WATCH);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() {
        running = false;
        if (lm != null) { lm.removeUpdates(this); lm = null; }
        if (arrived == 0) ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(ID_WATCH);
        super.onDestroy();
    }
    // Swiping the app away from Recents ends the trip too
    @Override public void onTaskRemoved(Intent i) { tripId = ""; stopEverything(true); }
    @Override public IBinder onBind(Intent i) { return null; }
    @Override public void onStatusChanged(String p, int s, Bundle b) {}
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) {}
}
