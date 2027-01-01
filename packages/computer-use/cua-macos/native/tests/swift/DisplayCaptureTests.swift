import CoreGraphics
import Testing
@testable import CuaNative

@Suite struct DisplayCaptureTests {
    private let displays = [
        DisplayInfo(id: 1, name: "Built-in", bounds: CGRect(x: 0, y: 0, width: 1470, height: 956), main: true),
        DisplayInfo(id: 2, name: "Studio", bounds: CGRect(x: 1470, y: 0, width: 2560, height: 1440), main: false),
        DisplayInfo(id: 3, name: "Studio", bounds: CGRect(x: 4030, y: 0, width: 2560, height: 1440), main: false),
    ]

    @Test func selectsTheMainDisplayByDefaultAndOthersByIdOrName() throws {
        #expect(try DisplayCapture.select(nil, from: displays).id == 1)
        #expect(try DisplayCapture.select("2", from: displays).id == 2)
        #expect(try DisplayCapture.select("built-in", from: displays).id == 1)
    }

    @Test(arguments: ["Studio", "9"]) func refusesAnAmbiguousOrMissingDisplay(_ selector: String) {
        #expect(throws: NativeFailure.self) { try DisplayCapture.select(selector, from: displays) }
    }
}
