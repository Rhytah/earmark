package app.vercel.earmarkphi;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SmsInboxPlugin.class);
        registerPlugin(ReceiptOcrPlugin.class);
        asSmsLink(getIntent());
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        asSmsLink(intent);
        super.onNewIntent(intent);
    }

    /**
     * "Share → Earmark" from Messages (or anywhere) sends text/plain. Turn it into an
     * earmark://sms?text=… link so the web app handles it like an iPhone Shortcuts link.
     */
    private static void asSmsLink(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (text == null || text.toString().trim().isEmpty()) return;
        intent.setAction(Intent.ACTION_VIEW);
        intent.setData(Uri.parse("earmark://sms?text=" + Uri.encode(text.toString().trim())));
    }
}
