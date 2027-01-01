import CoreGraphics
import ScreenCaptureKit

struct SelectedWindow {
    let window: SCWindow
    let filter: SCContentFilter
    let pid: Int32

    /// Whether WindowServer lists the window under the process that owned it when capture started. A minimized window is not listed.
    var available: Bool {
        guard let rows = CGWindowListCopyWindowInfo(.optionIncludingWindow, window.windowID) as? [[String: Any]] else { return false }
        return rows.first?[kCGWindowOwnerPID as String] as? Int32 == pid
    }

    /// Whether the window is in the Dock, and otherwise whether it closed.
    /// - Parameters:
    ///   - axTimeoutMs: Longest wait for one accessibility message.
    ///   - wasMinimized: Last known state, kept while the application does not answer.
    func state(axTimeoutMs: UInt32, wasMinimized: Bool) -> (minimized: Bool, closed: Bool) {
        let listed = available
        let minimized = windowMinimized(window.windowID, pid: pid, axTimeoutMs: axTimeoutMs, previous: wasMinimized)
        // The window can return from the Dock between the two reads.
        return (minimized, !listed && !minimized && !available)
    }
}

func resolveWindow(_ windowId: String) async throws -> SelectedWindow {
    guard CGPreflightScreenCaptureAccess() else { throw HelperFailure.permission }
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false)
    guard let id = UInt32(windowId), let window = content.windows.first(where: { $0.windowID == id }),
          window.frame.width.isFinite, window.frame.height.isFinite, window.frame.width > 0, window.frame.height > 0,
          let pid = window.owningApplication?.processID else {
        throw HelperFailure(code: "window-not-found", message: "The selected window is no longer available.")
    }
    return SelectedWindow(window: window, filter: SCContentFilter(desktopIndependentWindow: window), pid: pid)
}
