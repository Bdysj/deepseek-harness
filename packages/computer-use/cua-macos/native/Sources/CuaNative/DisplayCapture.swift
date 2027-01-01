// Capture of one display that contains only the windows of the applications selected on this connection.
import AppKit
import CoreGraphics
import Foundation
import ScreenCaptureKit

/// An attached display in the order that AppKit lists it.
struct DisplayInfo: Sendable {
    let id: CGDirectDisplayID
    let name: String
    let bounds: CGRect
    let main: Bool

    var json: JSONValue {
        .object(["id": .string(String(id)), "name": .string(name), "main": .bool(main), "bounds": .object([
            "x": .number(bounds.origin.x), "y": .number(bounds.origin.y),
            "width": .number(bounds.width), "height": .number(bounds.height),
        ])])
    }
}

enum DisplayCapture {
    @MainActor static func displays() -> [DisplayInfo] {
        NSScreen.screens.compactMap { screen in
            guard let id = (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value else { return nil }
            return DisplayInfo(id: id, name: screen.localizedName, bounds: CGDisplayBounds(id), main: CGDisplayIsMain(id) != 0)
        }
    }

    /// Select by id or by case-insensitive name; omission selects the main display.
    static func select(_ selector: String?, from displays: [DisplayInfo]) throws -> DisplayInfo {
        let matches = displays.filter { display in
            guard let selector else { return display.main }
            return String(display.id) == selector || display.name.caseInsensitiveCompare(selector) == .orderedSame
        }
        guard matches.count == 1, let display = matches.first else {
            throw NativeFailure(code: "DISPLAY_UNAVAILABLE", message: matches.isEmpty
                ? "No attached display matches; choose an id from the returned displays" : "Several displays have this name; choose by id")
        }
        return display
    }

    /// Windows of every other application, the desktop and the menu bar are left out by the capture filter.
    static func capture(_ display: DisplayInfo, processes: Set<pid_t>, cancellation: CancellationLatch) async throws -> CapturedPNG {
        do {
            let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
            try cancellation.check()
            guard let target = content.displays.first(where: { $0.displayID == display.id }) else {
                throw NativeFailure(code: "DISPLAY_UNAVAILABLE", message: "The display was disconnected")
            }
            let filter = SCContentFilter(display: target, including: content.applications.filter { processes.contains($0.processID) },
                                         exceptingWindows: [])
            let configuration = SCStreamConfiguration()
            let scale = Double(filter.pointPixelScale)
            configuration.width = Int((filter.contentRect.width * scale).rounded(.up))
            configuration.height = Int((filter.contentRect.height * scale).rounded(.up))
            configuration.showsCursor = false
            let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
            try cancellation.check()
            return try WindowCapture.encode(image)
        } catch let failure as NativeFailure { throw failure }
        catch { throw WindowCapture.captureFailure(error) }
    }
}
