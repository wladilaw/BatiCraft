import AppKit

// Icône vectorielle du paquet, coordonnées exprimées sur une grille de 1024.
func draw(_ size: Int) throws {
    guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size,
          bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
          colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
          let ctx = NSGraphicsContext(bitmapImageRep: rep) else { fatalError("Contexte graphique") }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = ctx
    ctx.cgContext.scaleBy(x: CGFloat(size) / 1024, y: CGFloat(size) / 1024)
    let square = NSBezierPath(roundedRect: NSRect(x: 76, y: 76, width: 872, height: 872),
                              xRadius: 196, yRadius: 196)
    let dark = NSColor(srgbRed: 0.045, green: 0.18, blue: 0.19, alpha: 1)
    let light = NSColor(srgbRed: 0.04, green: 0.39, blue: 0.34, alpha: 1)
    NSGradient(starting: dark, ending: light)?.draw(in: square, angle: 62)
    func polygon(_ points: [(CGFloat,CGFloat)], _ color: NSColor) {
        let path = NSBezierPath()
        for (i,p) in points.enumerated() {
            let at = NSPoint(x:p.0,y:p.1)
            if i == 0 { path.move(to:at) } else { path.line(to:at) }
        }
        path.close()
        color.setFill()
        path.fill()
    }
    let mint = NSColor(srgbRed: 0.53, green: 0.94, blue: 0.75, alpha: 1)
    polygon([(212,563),(512,810),(812,563),(812,439),(512,679),(212,439)], .white)
    polygon([(281,444),(464,587),(464,459),(390,403),(390,319),(464,319),(464,218),(281,218)], mint)
    polygon([(554,587),(744,438),(744,218),(554,218),(554,319),(635,319),(635,403),(554,463)], .white)
    NSGraphicsContext.restoreGraphicsState()
    guard let png = rep.representation(using: .png, properties: [:]) else { fatalError("Format PNG") }
    let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory:true)
    for n in [16,32,128,256,512] {
        let stem = "icon_\(n)x\(n)"
        if size == n { try png.write(to: folder.appendingPathComponent(stem + ".png")) }
        if size == 2*n { try png.write(to: folder.appendingPathComponent(stem + "@2x.png")) }
    }
}

for size in [16,32,64,128,256,512,1024] { try draw(size) }
