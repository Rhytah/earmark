package app.vercel.earmarkphi;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

/**
 * Reads the text in a receipt photo on the phone with Google ML Kit. Free, offline, private.
 *   recognize({ image: base64 JPEG/PNG }) → { lines: [{ text, x, y, w, h }] }
 * Boxes are 0–1 fractions of the image, measured from the top-left.
 */
@CapacitorPlugin(name = "ReceiptOcr")
public class ReceiptOcrPlugin extends Plugin {

    private TextRecognizer recognizer;

    @PluginMethod
    public void recognize(PluginCall call) {
        String raw = call.getString("image");
        if (raw == null || raw.isEmpty()) {
            call.reject("Couldn't open that image.");
            return;
        }
        Bitmap bitmap;
        try {
            byte[] bytes = Base64.decode(raw.replaceFirst("^data:[^,]*,", ""), Base64.DEFAULT);
            bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException e) {
            bitmap = null;
        }
        if (bitmap == null) {
            call.reject("Couldn't open that image.");
            return;
        }

        if (recognizer == null) recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        final float width = bitmap.getWidth();
        final float height = bitmap.getHeight();

        recognizer
            .process(InputImage.fromBitmap(bitmap, 0))
            .addOnSuccessListener(result -> {
                JSArray lines = new JSArray();
                for (Text.TextBlock block : result.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        Rect box = line.getBoundingBox();
                        JSObject item = new JSObject();
                        item.put("text", line.getText());
                        if (box != null) {
                            item.put("x", box.left / width);
                            item.put("y", box.top / height);
                            item.put("w", box.width() / width);
                            item.put("h", box.height() / height);
                        }
                        lines.put(item);
                    }
                }
                JSObject ret = new JSObject();
                ret.put("lines", lines);
                call.resolve(ret);
            })
            .addOnFailureListener(e -> call.reject("Couldn't read the receipt: " + e.getMessage()));
    }

    @Override
    protected void handleOnDestroy() {
        if (recognizer != null) recognizer.close();
        recognizer = null;
    }
}
