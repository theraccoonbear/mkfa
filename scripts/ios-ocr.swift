// Print the text that is readable in an image, one line each.
// Usage: ios-ocr IMAGE
import Foundation
import Vision

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
try VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1])).perform([request])
for line in request.results ?? [] {
    if let text = line.topCandidates(1).first { print(text.string) }
}
