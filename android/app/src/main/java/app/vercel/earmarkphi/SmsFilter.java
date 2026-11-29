package app.vercel.earmarkphi;

import java.util.regex.Pattern;

/** Cheap on-device check: only messages that look like money movements leave the phone's SMS store. */
final class SmsFilter {
    private static final Pattern MONEY = Pattern.compile(
        "(?i)\\b(UGX|USH|UShs?|KES|KSh|TZS|RWF)\\b|/="
    );
    private static final Pattern TRANSACTION = Pattern.compile(
        "(?i)\\b(received|sent|paid|payment|deposit|deposited|withdrawn|withdrawal|credited|debited|bought|airtime|transaction|transfer)\\b"
    );
    private static final Pattern NOISE = Pattern.compile(
        "(?i)\\b(otp|verification code|one[- ]time (pin|password)|failed|unsuccessful|insufficient)\\b"
    );

    private SmsFilter() {}

    static boolean isMoneyMessage(String body) {
        if (body == null) return false;
        return MONEY.matcher(body).find() && TRANSACTION.matcher(body).find() && !NOISE.matcher(body).find();
    }
}
