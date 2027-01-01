// A disposable chat window that the test minimizes the way a user does. Standard input carries commands; standard output reports state.
import AppKit

final class MinimizedFixture: NSObject, NSApplicationDelegate {
    private var window: NSWindow!
    private let message = NSTextField(string: "")
    private let log = NSTextField(labelWithString: "Log: 0")
    private var sent = 0
    private var typed = 0

    func applicationDidFinishLaunching(_ notification: Notification) {
        window = NSWindow(contentRect: NSRect(x: 240, y: 260, width: 420, height: 220),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Minimized fixture"
        window.isReleasedWhenClosed = false
        let content = window.contentView!
        message.frame = NSRect(x: 20, y: 150, width: 380, height: 28)
        message.setAccessibilityLabel("Message")
        let send = NSButton(title: "Send", target: self, action: #selector(submit))
        send.frame = NSRect(x: 20, y: 100, width: 90, height: 32)
        log.frame = NSRect(x: 20, y: 50, width: 380, height: 24)
        for view in [message, send, log] { content.addSubview(view) }
        window.orderFrontRegardless()
        NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in self.typed += 1; return event }
        report()
        DispatchQueue.global().async {
            while let line = readLine() { DispatchQueue.main.async { self.receive(line) } }
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
    }

    @objc private func submit() {
        sent += 1
        log.stringValue = "Log: \(sent) \(message.stringValue)"
        message.stringValue = ""
    }

    private func receive(_ command: String) {
        if command == "minimize" { window.miniaturize(nil) }
        report()
    }

    private func report() {
        let state: [String: Any] = ["windowId": String(window.windowNumber), "minimized": window.isMiniaturized, "sent": sent,
                                    "text": message.stringValue, "log": log.stringValue, "keys": typed, "active": NSApp.isActive]
        FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: state) + Data([10]))
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = MinimizedFixture()
app.delegate = delegate
app.run()
