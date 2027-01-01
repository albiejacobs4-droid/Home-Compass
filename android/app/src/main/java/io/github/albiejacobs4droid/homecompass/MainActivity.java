package io.github.albiejacobs4droid.homecompass;

import android.content.Context;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Bundle;
import android.os.SystemClock;
import android.location.Location;
import android.location.LocationManager;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AlertDialog;

import com.getcapacitor.BridgeActivity;

/**
 * Reads the phone's compass sensor natively and sends the heading (degrees from true north)
 * to the web app by calling window.__nativeHeading(heading, accuracy).
 * The WebView's own deviceorientation events don't fire on many phones, so we don't rely on them.
 */
public class MainActivity extends BridgeActivity implements SensorEventListener {
    private SensorManager sensors;
    private Sensor rotation;
    private Sensor accel, magnet;
    private final float[] gravity = new float[3], geomag = new float[3];
    private boolean haveGravity, haveGeomag;
    private final float[] rot = new float[9], orient = new float[3];
    private volatile float declination = 0f;
    private int accuracy = SensorManager.SENSOR_STATUS_ACCURACY_HIGH;
    private long lastSent = 0, lastDecl = 0, lastMag = 0;
    private volatile float expectedField = 0f; // Earth's field strength here, in microtesla
    private final float[] magRaw = new float[3];
    private boolean infoSent = false;
    private Sensor pressure;
    private long lastPressure = 0;

    /** Corrects magnetic north to true north using the phone's last known location. */
    private void updateDeclination() {
        try {
            LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            Location best = null;
            for (String p : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
            if (best != null) {
                GeomagneticField f = new GeomagneticField((float) best.getLatitude(), (float) best.getLongitude(), (float) best.getAltitude(), System.currentTimeMillis());
                declination = f.getDeclination();
                expectedField = f.getFieldStrength() / 1000f;
            }
        } catch (SecurityException ignored) {
            // location not allowed yet; use magnetic north for now
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OfflineMapsPlugin.class);
        registerPlugin(DriveWatchPlugin.class);
        super.onCreate(savedInstanceState);
        sensors = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        rotation = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rotation == null) rotation = sensors.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
        // Back button: close the top screen in the app; on the main screen, ask before leaving.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                getBridge().getWebView().evaluateJavascript("window.__back ? window.__back() : 'exit'", result -> {
                    if (result != null && result.contains("done")) return;
                    new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Exit Home Compass?")
                        .setMessage("Are you sure you want to close the app?")
                        .setPositiveButton("Exit", (d, w) -> finish())
                        .setNegativeButton("Stay", null)
                        .show();
                });
            }
        });
        pressure = sensors.getDefaultSensor(Sensor.TYPE_PRESSURE); // barometer, for altitude on trips
        if (rotation == null) {
            accel = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            magnet = sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (rotation != null) sensors.registerListener(this, rotation, SensorManager.SENSOR_DELAY_GAME);
        if (accel != null) sensors.registerListener(this, accel, SensorManager.SENSOR_DELAY_GAME);
        if (magnet != null) sensors.registerListener(this, magnet, SensorManager.SENSOR_DELAY_GAME);
        // the magnetometer reports its accuracy separately
        Sensor m = sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
        if (m != null && magnet == null) sensors.registerListener(this, m, SensorManager.SENSOR_DELAY_NORMAL);
        if (pressure != null) sensors.registerListener(this, pressure, SensorManager.SENSOR_DELAY_NORMAL);
    }

    @Override
    public void onPause() {
        super.onPause();
        sensors.unregisterListener(this);
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        int type = e.sensor.getType();
        if (type == Sensor.TYPE_PRESSURE) {
            long t = SystemClock.uptimeMillis();
            if (t - lastPressure < 1000) return; // once a second is plenty
            lastPressure = t;
            final String pj = String.format(java.util.Locale.US, "window.__nativePressure&&window.__nativePressure(%.3f)", e.values[0]);
            runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(pj, null));
            return;
        }
        if (type == Sensor.TYPE_ROTATION_VECTOR || type == Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR) {
            SensorManager.getRotationMatrixFromVector(rot, e.values);
        } else if (type == Sensor.TYPE_ACCELEROMETER && accel != null) {
            System.arraycopy(e.values, 0, gravity, 0, 3); haveGravity = true;
            return;
        } else if (type == Sensor.TYPE_MAGNETIC_FIELD) {
            sendMagnet(e);
            if (magnet == null) return; // otherwise only used for accuracy and the sensor details screen
            System.arraycopy(e.values, 0, geomag, 0, 3); haveGeomag = true;
            if (!haveGravity || !SensorManager.getRotationMatrix(rot, null, gravity, geomag)) return;
        } else return;

        long now = SystemClock.uptimeMillis();
        if (now - lastSent < 40) return; // about 25 updates a second
        lastSent = now;
        if (now - lastDecl > 60000) { lastDecl = now; updateDeclination(); }

        SensorManager.getOrientation(rot, orient);
        double heading = Math.toDegrees(orient[0]) + declination;
        heading = (heading % 360 + 360) % 360;
        final String js = "window.__nativeHeading&&window.__nativeHeading(" + String.format(java.util.Locale.US, "%.1f", heading) + "," + accuracy + ")";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(js, null));
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int acc) {
        if (sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) accuracy = acc;
    }

    private static String q(String s) {
        return s == null ? "''" : "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    /** Sends the magnetometer's readings and details to the compass sensor screen, about 4 times a second. */
    private void sendMagnet(SensorEvent e) {
        System.arraycopy(e.values, 0, magRaw, 0, 3);
        long now = SystemClock.uptimeMillis();
        if (now - lastMag < 250) return;
        lastMag = now;
        StringBuilder js = new StringBuilder();
        if (!infoSent) {
            infoSent = true;
            Sensor m = e.sensor;
            js.append("window.__nativeSensorInfo&&window.__nativeSensorInfo({name:").append(q(m.getName()))
              .append(",vendor:").append(q(m.getVendor()))
              .append(",version:").append(m.getVersion())
              .append(",range:").append(m.getMaximumRange())
              .append(",resolution:").append(m.getResolution())
              .append(",power:").append(m.getPower())
              .append(",rate:").append(m.getMinDelay() > 0 ? Math.round(1e6f / m.getMinDelay()) : 0)
              .append(",fusion:").append(q(rotation != null ? rotation.getName() : "accelerometer + magnetometer"))
              .append(",barometer:").append(q(pressure != null ? pressure.getName() + " (" + pressure.getVendor() + ")" : null))
              .append(",uncal:").append(sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD_UNCALIBRATED) != null)
              .append("});");
        }
        js.append(String.format(java.util.Locale.US, "window.__nativeMag&&window.__nativeMag(%.2f,%.2f,%.2f,%d,%.2f)",
            magRaw[0], magRaw[1], magRaw[2], accuracy, expectedField));
        final String code = js.toString();
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(code, null));
    }

    @Override
    public void onDestroy() {
        // Exiting the app ends the trip, so the background recording and the watch card stop too
        if (isFinishing()) DriveWatchPlugin.stopService(this);
        super.onDestroy();
    }
}
