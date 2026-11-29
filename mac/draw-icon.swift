// Draws Screenwall's app icon, three phone screens side by side on a white tile, into a 1024-pixel PNG.
// make-app.sh runs it: swift draw-icon.swift <png path>
import AppKit

let canvasSize: CGFloat = 1024
let tile = NSRect(x: 100, y: 100, width: 824, height: 824) // Apple's icon grid: the margin holds the shadow
let tileCornerRadius: CGFloat = 185
let screenSize = NSSize(width: 168, height: 364)
let screenGap: CGFloat = 44
let screenCornerRadius: CGFloat = 36
let outlineWidth: CGFloat = 22

let bitmap = createTransparentBitmap()
drawInto(bitmap) {
    drawTile()
    drawScreens()
}
savePng(bitmap, to: CommandLine.arguments[1])

func createTransparentBitmap() -> NSBitmapImageRep {
    NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: Int(canvasSize),
        pixelsHigh: Int(canvasSize),
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
}

func drawInto(_ bitmap: NSBitmapImageRep, _ draw: () -> Void) {
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    draw()
    NSGraphicsContext.restoreGraphicsState()
}

func drawTile() {
    let shadow = NSShadow()
    shadow.shadowColor = NSColor(white: 0, alpha: 0.25)
    shadow.shadowOffset = NSSize(width: 0, height: -10)
    shadow.shadowBlurRadius = 20
    NSGraphicsContext.saveGraphicsState()
    shadow.set()
    NSColor.white.setFill()
    NSBezierPath(roundedRect: tile, xRadius: tileCornerRadius, yRadius: tileCornerRadius).fill()
    NSGraphicsContext.restoreGraphicsState()
}

// The middle screen is filled and the outer two are outlined, like a row of screens with one picked.
func drawScreens() {
    let rowWidth = screenSize.width * 3 + screenGap * 2
    let left = (canvasSize - rowWidth) / 2
    let bottom = (canvasSize - screenSize.height) / 2
    NSColor.black.set()
    for index in 0..<3 {
        let x = left + CGFloat(index) * (screenSize.width + screenGap)
        let frame = NSRect(origin: NSPoint(x: x, y: bottom), size: screenSize)
        if index == 1 {
            NSBezierPath(roundedRect: frame, xRadius: screenCornerRadius, yRadius: screenCornerRadius).fill()
        } else {
            strokeScreenOutline(frame)
        }
    }
}

func strokeScreenOutline(_ frame: NSRect) {
    let lineFrame = frame.insetBy(dx: outlineWidth / 2, dy: outlineWidth / 2)
    let lineRadius = screenCornerRadius - outlineWidth / 2
    let outline = NSBezierPath(roundedRect: lineFrame, xRadius: lineRadius, yRadius: lineRadius)
    outline.lineWidth = outlineWidth
    outline.stroke()
}

func savePng(_ bitmap: NSBitmapImageRep, to path: String) {
    let png = bitmap.representation(using: .png, properties: [:])!
    try! png.write(to: URL(fileURLWithPath: path))
}
