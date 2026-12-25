// Print the text that is readable in a screenshot, one line each, and then what
// its colours say about the map:
//   route PIXELS LEFT TOP RIGHT BOTTOM   the route line and the box around it
//   land PERCENT                         tiles of apps/mobile/e2e/stand-in.mts
// Usage: ios-ocr IMAGE
import CoreGraphics
import Foundation
import ImageIO
import Vision

let url = URL(fileURLWithPath: CommandLine.arguments[1])
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
try VNImageRequestHandler(url: url).perform([request])
for line in request.results ?? [] {
    if let text = line.topCandidates(1).first { print(text.string) }
}

guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
    let context = CGContext(
        data: nil, width: image.width, height: image.height, bitsPerComponent: 8,
        bytesPerRow: image.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
else { fatalError("not an image") }
context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
let bytes = context.data!.bindMemory(to: UInt8.self, capacity: image.width * image.height * 4)
func near(_ at: Int, _ colour: [Int]) -> Bool {
    (0..<3).allSatisfy { abs(Int(bytes[at + $0]) - colour[$0]) < 12 }
}
var (route, land) = (0, 0)
var (left, top, right, bottom) = (image.width, image.height, 0, 0)
for y in 0..<image.height {
    for x in 0..<image.width {
        let at = 4 * (y * image.width + x)
        if near(at, [0, 160, 80]) { land += 1 }
        if near(at, [0xd6, 0x33, 0x6c]) {
            route += 1
            (left, right) = (min(left, x), max(right, x))
            (top, bottom) = (min(top, y), max(bottom, y))
        }
    }
}
print("route \(route) \(left) \(top) \(right) \(bottom)")
print("land \(100 * land / (image.width * image.height))")
