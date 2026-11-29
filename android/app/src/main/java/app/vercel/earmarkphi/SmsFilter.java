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

    private static final Pattern SECRET = Pattern.compile(
        "(?i)\\b(otp|verification code|one[- ]time (pin|password)|pin is|password is)\\b"
    );
    /** Full phone numbers (a person); short codes and named senders are organisations. */
    private static final Pattern PHONE_NUMBER = Pattern.compile("^\\+?[0-9 ()-]{7,}$");

    private SmsFilter() {}

    /**
     * For a sender the user picked themselves: anything mentioning money, minus one-time
     * codes. Lets bank formats through that the keyword check would miss.
     */
    static boolean isMoneyFromChosenSender(String body) {
        if (body == null) return false;
        return MONEY.matcher(body).find() && !SECRET.matcher(body).find();
    }

    /** True for named senders (MTNMoMo, Stanbic) and short codes, false for a person's number. */
    static boolean isOrganisationSender(String address) {
        if (address == null || address.trim().isEmpty()) return false;
        return !PHONE_NUMBER.matcher(address.trim()).matches();
    }

    static boolean isMoneyMessage(String body) {
        if (body == null) return false;
        return MONEY.matcher(body).find() && TRANSACTION.matcher(body).find() && !NOISE.matcher(body).find();
    }
}
