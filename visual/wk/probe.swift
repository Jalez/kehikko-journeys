// The real engine: a WKWebView in an on-screen window, as the desktop app is, showing visual/wk/host.html (what
// Kehikot's page does to a frame) with the Journeys fixture on another origin inside it. Each sequence is what a
// person's container goes through — veiled while drawn, folded, away at 0×0, a switch with its fade and blur — and
// after it the WINDOW as the window server composited it is captured (`screencapture -l`, not `takeSnapshot`, which
// renders afresh), then a real one-notch wheel is sent to the frame and the window captured again. A frame that is
// one flat colour before the wheel and drawn after it is blank-until-scrolled.
//
//   swiftc -O visual/wk/probe.swift -o probe -framework AppKit -framework WebKit
//   ./probe <host url> <module url> <out dir> [repeats]
//
// CI only (.github/workflows/wkprobe.yml): never run on a person's machine.

import AppKit
import ImageIO
import WebKit

struct Step { let js: String; let ms: Int }
struct Sequence { let name: String; let start: Bool; let steps: [Step] }

func s(_ js: String, _ ms: Int = 0) -> Step { Step(js: js, ms: ms) }

/* The pieces of the host's switch, at TIMING (host/switching.ts): preparing, leaving 90 ms, arriving 110 ms. */
func switchFade(blur: Bool, during: [Step], veil: Bool, nudge: Bool) -> [Step] {
  var out: [Step] = [
    s("probe.look('preparing', \(blur))", 60),
    s("probe.look('leaving', \(blur))", 90),
    s("probe.look('arriving', \(blur))"),
  ]
  if veil { out.append(s("probe.place(380, 600, false)", 20)) }
  out += during
  out.append(s("", 110))
  out.append(s("probe.look('shown')", 30))
  if veil { out.append(s("probe.place(380, 600, true, \(nudge))")) }
  return out
}

let switchContent: [Step] = [
  s("probe.tell({ fixture: 'steps', n: 1 })", 40),
  s("probe.tell({ fixture: 'steps', n: 40 })", 40),
  s("probe.tell({ fixture: 'scroll', top: 2500 })", 20),
]
let scrolledDown: [Step] = [s("probe.tell({ fixture: 'scroll', top: 2500 })", 300)]

let sequences: [Sequence] = [
  Sequence(name: "control-shown", start: true, steps: []),
  Sequence(name: "first-load-veiled-then-shown", start: false, steps: [s("probe.place(380, 600, false)", 800), s("probe.place(380, 600, true)")]),
  Sequence(name: "first-load-veiled-then-shown-no-nudge", start: false, steps: [s("probe.place(380, 600, false)", 800), s("probe.place(380, 600, true, false)")]),
  Sequence(name: "folded-switched-unfolded", start: true, steps: scrolledDown + [s("probe.place(380, 600, false)", 50)] + switchContent + [s("probe.place(380, 600, true)")]),
  Sequence(name: "away-at-zero-switched-back", start: true, steps: scrolledDown + [s("probe.place(0, 0, false)", 50)] + switchContent + [s("probe.place(380, 600, true)")]),
  Sequence(name: "switch-fade-blur-veil", start: true, steps: scrolledDown + switchFade(blur: true, during: switchContent, veil: true, nudge: true)),
  Sequence(name: "switch-fade-blur-veil-no-nudge", start: true, steps: scrolledDown + switchFade(blur: true, during: switchContent, veil: true, nudge: false)),
  Sequence(name: "switch-fade-no-blur-veil", start: true, steps: scrolledDown + switchFade(blur: false, during: switchContent, veil: true, nudge: true)),
  Sequence(name: "switch-fade-blur-no-veil", start: true, steps: scrolledDown + switchFade(blur: true, during: switchContent, veil: false, nudge: true)),
  Sequence(name: "switch-fade-blur-unchanged", start: true, steps: scrolledDown + switchFade(blur: true, during: [], veil: false, nudge: true)),
  Sequence(name: "veiled-under-blur-then-shown", start: true, steps: scrolledDown + [
    s("probe.look('preparing', true)", 40),
    s("probe.place(380, 600, false)", 20),
    s("probe.look('leaving', true)", 90),
  ] + switchContent + [
    s("probe.look('arriving', true)", 40),
    s("probe.place(380, 600, true)", 110),
    s("probe.look('shown')"),
  ]),
  Sequence(name: "kehikko-away-at-zero-back-with-fade", start: true, steps: scrolledDown + [
    s("probe.look('preparing', true)", 60),
    s("probe.look('leaving', true)", 90),
    s("probe.place(0, 0, false)"),
    s("probe.look('arriving', true)", 110),
    s("probe.look('shown')", 200),
  ] + switchContent + [
    s("probe.look('preparing', true)", 60),
    s("probe.look('leaving', true)", 90),
    s("probe.look('arriving', true)"),
    s("probe.place(380, 600, true)", 110),
    s("probe.look('shown')"),
  ]),
]

/* The frame inside the window's content, in points: the wrapper's place in host.html. */
let frameRect = CGRect(x: 40, y: 60, width: 380, height: 600)

@MainActor
final class Probe: NSObject, NSApplicationDelegate, WKNavigationDelegate {
  let host: String
  let module: String
  let out: URL
  let repeats: Int
  var window: NSWindow!
  var web: WKWebView!
  var loaded: CheckedContinuation<Void, Never>?
  var lines: [String] = []

  init(host: String, module: String, out: URL, repeats: Int) {
    self.host = host
    self.module = module
    self.out = out
    self.repeats = repeats
  }

  func applicationDidFinishLaunching(_ note: Notification) {
    window = NSWindow(contentRect: NSRect(x: 120, y: 120, width: 520, height: 760), styleMask: [.titled], backing: .buffered, defer: false)
    window.title = "probe"
    web = WKWebView(frame: window.contentView!.bounds, configuration: WKWebViewConfiguration())
    web.autoresizingMask = [.width, .height]
    web.navigationDelegate = self
    window.contentView!.addSubview(web)
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    Task { await self.runAll() }
  }

  nonisolated func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    Task { @MainActor in
      self.loaded?.resume()
      self.loaded = nil
    }
  }

  func pause(_ ms: Int) async { if ms > 0 { try? await Task.sleep(nanoseconds: UInt64(ms) * 1_000_000) } }

  func js(_ code: String) async -> Any? {
    if code.isEmpty { return nil }
    return await withCheckedContinuation { done in
      web.evaluateJavaScript(code) { value, _ in done.resume(returning: value) }
    }
  }

  func load() async {
    var parts = URLComponents(string: host)!
    parts.queryItems = [URLQueryItem(name: "module", value: module)]
    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
      loaded = done
      web.load(URLRequest(url: parts.url!))
    }
    for _ in 0..<100 {
      if (await js("window.probeReady === true")) as? Bool == true { return }
      await pause(100)
    }
    say("the fixture never answered")
  }

  /* What the window server has for the window now: `screencapture -l`, no shadow, no sound. */
  func capture(_ name: String) async -> CGImage? {
    let file = out.appendingPathComponent("\(name).png")
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    task.arguments = ["-x", "-o", "-l\(window.windowNumber)", file.path]
    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
      task.terminationHandler = { _ in done.resume() }
      do { try task.run() } catch { done.resume() }
    }
    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(source, 0, nil)
  }

  /* A fresh render, for comparison only: what the page WOULD look like. */
  func snapshot() async -> CGImage? {
    await withCheckedContinuation { done in
      web.takeSnapshot(with: nil) { image, _ in
        done.resume(returning: image?.cgImage(forProposedRect: nil, context: nil, hints: nil))
      }
    }
  }

  /* One real wheel notch over the frame, through the app's own event queue: the person's scroll. */
  func wheel() {
    let content = window.contentLayoutRect
    let screenHeight = NSScreen.screens[0].frame.height
    let topOfContent = window.frame.minY + content.maxY
    let point = CGPoint(x: window.frame.minX + frameRect.midX, y: screenHeight - topOfContent + frameRect.midY)
    if let move = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left) {
      move.postToPid(getpid())
    }
    if let event = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: -1, wheel2: 0, wheel3: 0) {
      event.location = point
      event.postToPid(getpid())
    }
  }

  /* The share of the frame's pixels that are not its commonest colour. `inWindow`: the image is of the window, title bar included. */
  func ink(_ image: CGImage?, inWindow: Bool) -> Double {
    guard let image else { return -1 }
    let pointsWide = inWindow ? window.frame.width : web.bounds.width
    let scale = CGFloat(image.width) / pointsWide
    let top = inWindow ? (window.frame.height - window.contentLayoutRect.height) : 0
    let inset: CGFloat = 12
    let crop = CGRect(x: (frameRect.minX + inset) * scale, y: (top + frameRect.minY + inset) * scale, width: (frameRect.width - 2 * inset) * scale, height: (frameRect.height - 2 * inset) * scale).integral
    guard let part = image.cropping(to: crop) else { return -1 }
    let w = part.width, h = part.height
    var data = [UInt8](repeating: 0, count: w * h * 4)
    guard let g = CGContext(data: &data, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return -1 }
    g.draw(part, in: CGRect(x: 0, y: 0, width: w, height: h))
    var counts: [UInt32: Int] = [:]
    var i = 0
    while i < data.count {
      let key = (UInt32(data[i]) << 16) | (UInt32(data[i + 1]) << 8) | UInt32(data[i + 2])
      counts[key, default: 0] += 1
      i += 4
    }
    let most = counts.values.max() ?? 0
    return 1 - Double(most) / Double(w * h)
  }

  func at() async -> String {
    _ = await js("window.at = null; probe.tell({ fixture: 'where' })")
    for _ in 0..<20 {
      await pause(50)
      if let top = await js("window.at && window.at.top") as? NSNumber { return "\(top)" }
    }
    return "?"
  }

  func say(_ line: String) {
    print(line)
    fflush(stdout)
    lines.append(line)
  }

  func runAll() async {
    try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
    var blank: [String] = []
    var controlInked = false
    for round in 1...repeats {
      for one in sequences {
        await load()
        if one.start {
          _ = await js("probe.place(380, 600, true)")
          await pause(600)
        }
        for step in one.steps {
          _ = await js(step.js)
          await pause(step.ms)
        }
        await pause(400)
        let name = "\(one.name)-\(round)"
        let before = ink(await capture("\(name)-before"), inWindow: true)
        let rendered = ink(await snapshot(), inWindow: false)
        let topBefore = await at()
        wheel()
        await pause(400)
        let after = ink(await capture("\(name)-after"), inWindow: true)
        let topAfter = await at()
        let verdict = before >= 0 && before < 0.005 && after >= 0.02 ? "BLANK-UNTIL-SCROLL" : before >= 0 && before < 0.005 ? "BLANK" : "drawn"
        if one.name == "control-shown" && before > 0.02 { controlInked = true }
        if verdict != "drawn" { blank.append("\(name): \(verdict)") }
        say(String(format: "%@ round %d: window %.2f%% inked before the wheel, %.2f%% after; a fresh render %.2f%%; scrollTop %@ -> %@: %@", one.name, round, before * 100, after * 100, rendered * 100, topBefore, topAfter, verdict))
      }
    }
    if !controlInked { say("CAPTURE NOT WORKING: the control frame was not drawn in the window capture") }
    say(blank.isEmpty ? "No sequence was blank before the wheel." : "Blank before the wheel:\n  " + blank.joined(separator: "\n  "))
    try? lines.joined(separator: "\n").write(to: out.appendingPathComponent("results.txt"), atomically: true, encoding: .utf8)
    exit(controlInked ? 0 : 2)
  }
}

let args = CommandLine.arguments
guard args.count >= 4 else {
  print("usage: probe <host url> <module url> <out dir> [repeats]")
  exit(64)
}
MainActor.assumeIsolated {
  let app = NSApplication.shared
  app.setActivationPolicy(.regular)
  let probe = Probe(host: args[1], module: args[2], out: URL(fileURLWithPath: args[3]), repeats: args.count > 4 ? Int(args[4]) ?? 3 : 3)
  app.delegate = probe
  app.run()
}
