import Capacitor
import UIKit
import Vision

/// Hosts the web app and registers Earmark's own native plugins.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ReceiptOcrPlugin())
    }
}

/// Reads the text in a receipt photo on the phone with Apple Vision. Free, offline, private.
///   recognize({ image: <base64 JPEG/PNG> }) → { lines: [{ text, x, y, w, h }] }
/// Boxes are 0–1 fractions of the image, measured from the top-left.
@objc(ReceiptOcrPlugin)
public class ReceiptOcrPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ReceiptOcrPlugin"
    public let jsName = "ReceiptOcr"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "recognize", returnType: CAPPluginReturnPromise)
    ]

    @objc func recognize(_ call: CAPPluginCall) {
        guard let raw = call.getString("image"),
              let data = Data(base64Encoded: raw.replacingOccurrences(of: "^data:[^,]*,", with: "", options: .regularExpression)),
              let image = UIImage(data: data),
              let cgImage = image.cgImage else {
            call.reject("Couldn't open that image.")
            return
        }

        let request = VNRecognizeTextRequest { request, error in
            if let error = error {
                call.reject("Couldn't read the receipt: \(error.localizedDescription)")
                return
            }
            let observations = (request.results as? [VNRecognizedTextObservation]) ?? []
            let lines: [[String: Any]] = observations.compactMap { obs in
                guard let best = obs.topCandidates(1).first else { return nil }
                let box = obs.boundingBox
                return [
                    "text": best.string,
                    "x": box.minX,
                    "y": 1 - box.maxY,
                    "w": box.width,
                    "h": box.height,
                ]
            }
            call.resolve(["lines": lines])
        }
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.recognitionLanguages = ["en-US"]

        let orientation = CGImagePropertyOrientation(image.imageOrientation)
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                try VNImageRequestHandler(cgImage: cgImage, orientation: orientation, options: [:]).perform([request])
            } catch {
                call.reject("Couldn't read the receipt: \(error.localizedDescription)")
            }
        }
    }
}

private extension CGImagePropertyOrientation {
    init(_ o: UIImage.Orientation) {
        switch o {
        case .up: self = .up
        case .down: self = .down
        case .left: self = .left
        case .right: self = .right
        case .upMirrored: self = .upMirrored
        case .downMirrored: self = .downMirrored
        case .leftMirrored: self = .leftMirrored
        case .rightMirrored: self = .rightMirrored
        @unknown default: self = .up
        }
    }
}
