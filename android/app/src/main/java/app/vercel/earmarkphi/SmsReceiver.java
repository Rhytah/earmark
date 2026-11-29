package app.vercel.earmarkphi;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Telephony;
import android.telephony.SmsMessage;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;

/** Catches incoming SMS, keeps money messages, and tells the user (or the open app) about them. */
public class SmsReceiver extends BroadcastReceiver {
    static final String CHANNEL_ID = "money_messages";
    private static final int NOTIFICATION_ID = 4101;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        if (!PendingSmsStore.isWatching(context)) return;

        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (parts == null || parts.length == 0) return;

        // Long messages arrive in several parts; join them per sender.
        Map<String, StringBuilder> bodies = new LinkedHashMap<>();
        long date = System.currentTimeMillis();
        for (SmsMessage p : parts) {
            if (p == null) continue;
            String from = p.getDisplayOriginatingAddress();
            if (from == null) from = "";
            StringBuilder sb = bodies.get(from);
            if (sb == null) {
                sb = new StringBuilder();
                bodies.put(from, sb);
            }
            sb.append(p.getDisplayMessageBody());
            date = p.getTimestampMillis();
        }

        int added = 0;
        String lastBody = null;
        for (Map.Entry<String, StringBuilder> e : bodies.entrySet()) {
            String body = e.getValue().toString();
            if (!SmsFilter.isMoneyMessage(body)) continue;
            JSONObject item = PendingSmsStore.add(context, e.getKey(), body, date);
            added++;
            lastBody = body;
            SmsInboxPlugin.emitIncoming(item);
        }

        if (added > 0 && !SmsInboxPlugin.isAppInForeground()) {
            showNotification(context, added, lastBody);
        }
    }

    private static void showNotification(Context context, int added, String body) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Money messages", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("New mobile money and bank SMS to add to Earmark");
            nm.createNotificationChannel(channel);
        }

        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        int pending = PendingSmsStore.all(context).length();
        String title = pending > 1 ? pending + " transactions to review" : "New transaction to review";
        String text = body == null ? "Tap to add it to Earmark" : body;

        NotificationCompat.Builder b = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text + "\n\nTap to add it or dismiss it."))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setNumber(pending);
        try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, b.build());
        } catch (SecurityException ignored) {
            // Notifications not allowed; the prompt still appears next time the app opens.
        }
    }

    static void clearNotification(Context context) {
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID);
    }
}
