package app.vercel.earmarkphi;

import android.Manifest;
import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Money SMS for Earmark (Android only).
 *  - read(): money messages already in the inbox
 *  - startWatching()/stopWatching(): catch new money messages as they arrive (SmsReceiver)
 *  - getPending()/removePending(): the queue of new messages waiting for accept/dismiss
 *  - "smsReceived" event: fired while the app is open
 * Messages are filtered on the device, so personal texts never reach the web layer.
 */
@CapacitorPlugin(
    name = "SmsInbox",
    permissions = {
        @Permission(alias = "sms", strings = { Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }),
    }
)
public class SmsInboxPlugin extends Plugin {

    private static SmsInboxPlugin instance;
    private static volatile boolean foreground = false;

    @Override
    public void load() {
        instance = this;
        foreground = true;
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        foreground = true;
        SmsReceiver.clearNotification(getContext());
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        foreground = false;
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        foreground = false;
        if (instance == this) instance = null;
    }

    static boolean isAppInForeground() {
        return instance != null && foreground;
    }

    static void emitIncoming(JSONObject item) {
        SmsInboxPlugin p = instance;
        if (p == null || !foreground) return;
        try {
            p.notifyListeners("smsReceived", JSObject.fromJSONObject(item));
        } catch (Exception ignored) {
            // The app picks it up from getPending() instead.
        }
    }

    // ── Inbox ────────────────────────────────────────────────────────────

    @PluginMethod
    public void read(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "readPermissionCallback");
            return;
        }
        readInbox(call);
    }

    @PermissionCallback
    private void readPermissionCallback(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) readInbox(call);
        else call.reject("SMS permission was not granted", "PERMISSION_DENIED");
    }

    private void readInbox(PluginCall call) {
        long sinceMs = call.getLong("since", System.currentTimeMillis() - 31L * 24 * 60 * 60 * 1000);
        int limit = Math.max(1, Math.min(call.getInt("limit", 500), 2000));

        JSArray messages = new JSArray();
        ContentResolver resolver = getContext().getContentResolver();
        String[] projection = { "address", "body", "date" };
        try (Cursor c = resolver.query(
            Uri.parse("content://sms/inbox"),
            projection,
            "date >= ?",
            new String[] { String.valueOf(sinceMs) },
            "date DESC"
        )) {
            if (c != null) {
                int addressIdx = c.getColumnIndexOrThrow("address");
                int bodyIdx = c.getColumnIndexOrThrow("body");
                int dateIdx = c.getColumnIndexOrThrow("date");
                while (c.moveToNext() && messages.length() < limit) {
                    String body = c.getString(bodyIdx);
                    if (!SmsFilter.isMoneyMessage(body)) continue;
                    JSObject m = new JSObject();
                    m.put("address", c.getString(addressIdx));
                    m.put("body", body);
                    m.put("date", c.getLong(dateIdx));
                    messages.put(m);
                }
            }
        } catch (Exception e) {
            call.reject("Could not read messages: " + e.getMessage());
            return;
        }

        JSObject result = new JSObject();
        result.put("messages", messages);
        call.resolve(result);
    }

    // ── Watching new messages ────────────────────────────────────────────

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void startWatching(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "watchSmsPermissionCallback");
            return;
        }
        askNotificationsThenStart(call);
    }

    @PermissionCallback
    private void watchSmsPermissionCallback(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("SMS permission was not granted", "PERMISSION_DENIED");
            return;
        }
        askNotificationsThenStart(call);
    }

    private void askNotificationsThenStart(PluginCall call) {
        // Notifications are optional: without them the prompt still shows when the app opens.
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "watchNotificationsCallback");
            return;
        }
        finishStart(call);
    }

    @PermissionCallback
    private void watchNotificationsCallback(PluginCall call) {
        finishStart(call);
    }

    private void finishStart(PluginCall call) {
        PendingSmsStore.setWatching(getContext(), true);
        call.resolve(status());
    }

    @PluginMethod
    public void stopWatching(PluginCall call) {
        PendingSmsStore.setWatching(getContext(), false);
        call.resolve(status());
    }

    private JSObject status() {
        JSObject r = new JSObject();
        boolean smsOk = getPermissionState("sms") == PermissionState.GRANTED;
        boolean notifOk = Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED;
        r.put("watching", PendingSmsStore.isWatching(getContext()) && smsOk);
        r.put("smsPermission", smsOk);
        r.put("notifications", notifOk);
        return r;
    }

    // ── Pending queue ────────────────────────────────────────────────────

    @PluginMethod
    public void getPending(PluginCall call) {
        JSONArray list = PendingSmsStore.all(getContext());
        JSObject r = new JSObject();
        try {
            r.put("messages", new JSArray(list.toString()));
        } catch (Exception e) {
            r.put("messages", new JSArray());
        }
        call.resolve(r);
    }

    @PluginMethod
    public void removePending(PluginCall call) {
        JSArray ids = call.getArray("ids", new JSArray());
        PendingSmsStore.remove(getContext(), PendingSmsStore.toSet(ids));
        if (PendingSmsStore.all(getContext()).length() == 0) SmsReceiver.clearNotification(getContext());
        call.resolve();
    }
}
