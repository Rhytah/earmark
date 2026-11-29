package app.vercel.earmarkphi;

import android.Manifest;
import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.regex.Pattern;

/**
 * Reads money-related SMS (mobile money and bank alerts) from the Android inbox.
 * Messages are filtered on the device, so personal texts never reach the web layer.
 */
@CapacitorPlugin(
    name = "SmsInbox",
    permissions = { @Permission(alias = "sms", strings = { Manifest.permission.READ_SMS }) }
)
public class SmsInboxPlugin extends Plugin {

    private static final Pattern MONEY = Pattern.compile(
        "(?i)\\b(UGX|USH|UShs?|KES|KSh|TZS|RWF)\\b|/="
    );
    private static final Pattern TRANSACTION = Pattern.compile(
        "(?i)\\b(received|sent|paid|payment|deposit|deposited|withdrawn|withdrawal|credited|debited|bought|airtime|transaction|transfer)\\b"
    );

    @PluginMethod
    public void read(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "smsPermissionCallback");
            return;
        }
        readInbox(call);
    }

    @PermissionCallback
    private void smsPermissionCallback(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            readInbox(call);
        } else {
            call.reject("SMS permission was not granted", "PERMISSION_DENIED");
        }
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
                    if (body == null) continue;
                    if (!MONEY.matcher(body).find() || !TRANSACTION.matcher(body).find()) continue;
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
}
