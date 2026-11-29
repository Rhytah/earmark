package app.vercel.earmarkphi;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/**
 * Money messages waiting for the user to accept or dismiss. Kept on the device until
 * the app says it has handled them, so nothing is lost if the app is closed.
 */
final class PendingSmsStore {
    private static final String PREFS = "earmark_sms";
    private static final String KEY_PENDING = "pending";
    private static final String KEY_WATCHING = "watching";
    private static final int MAX_PENDING = 200;

    private PendingSmsStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean isWatching(Context ctx) {
        return prefs(ctx).getBoolean(KEY_WATCHING, false);
    }

    static void setWatching(Context ctx, boolean on) {
        prefs(ctx).edit().putBoolean(KEY_WATCHING, on).apply();
    }

    static synchronized JSONArray all(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(KEY_PENDING, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    static synchronized JSONObject add(Context ctx, String address, String body, long date) {
        JSONArray list = all(ctx);
        JSONObject item = new JSONObject();
        try {
            item.put("id", UUID.randomUUID().toString());
            item.put("address", address == null ? "" : address);
            item.put("body", body);
            item.put("date", date);
        } catch (JSONException ignored) {
            // JSONObject.put only throws for non-finite numbers
        }
        JSONArray next = new JSONArray();
        int start = Math.max(0, list.length() - (MAX_PENDING - 1));
        for (int i = start; i < list.length(); i++) next.put(list.opt(i));
        next.put(item);
        prefs(ctx).edit().putString(KEY_PENDING, next.toString()).apply();
        return item;
    }

    static synchronized void remove(Context ctx, Set<String> ids) {
        JSONArray list = all(ctx);
        JSONArray next = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o != null && !ids.contains(o.optString("id"))) next.put(o);
        }
        prefs(ctx).edit().putString(KEY_PENDING, next.toString()).apply();
    }

    static Set<String> toSet(JSONArray arr) {
        Set<String> out = new HashSet<>();
        if (arr == null) return out;
        for (int i = 0; i < arr.length(); i++) out.add(arr.optString(i));
        return out;
    }
}
