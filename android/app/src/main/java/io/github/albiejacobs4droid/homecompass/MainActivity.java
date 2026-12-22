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
    private long lastSent = 0, lastDecl = 0;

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
            }
        } catch (SecurityException ignored) {
            // location not allowed yet; use magnetic north for now
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OfflineMapsPlugin.class);
        super.onCreate(savedInstanceState);
        sensors = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        rotation = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rotation == null) rotation = sensors.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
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
    }

    @Override
    public void onPause() {
        super.onPause();
        sensors.unregisterListener(this);
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        int type = e.sensor.getType();
        if (type == Sensor.TYPE_ROTATION_VECTOR || type == Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR) {
            SensorManager.getRotationMatrixFromVector(rot, e.values);
        } else if (type == Sensor.TYPE_ACCELEROMETER && accel != null) {
            System.arraycopy(e.values, 0, gravity, 0, 3); haveGravity = true;
            return;
        } else if (type == Sensor.TYPE_MAGNETIC_FIELD) {
            if (magnet == null) return; // only used for accuracy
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
}
