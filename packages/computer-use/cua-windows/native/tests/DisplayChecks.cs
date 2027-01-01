// Display selection and composition run without an attached display.
using DeepSeek.Cua.Protocol;
using DeepSeek.Cua.Windows;

internal static class DisplayChecks
{
    internal static void Run(Action<bool, string> check)
    {
        static Win32.Rect Rect(int left, int top, int width, int height) => new() { Left = left, Top = top, Right = left + width, Bottom = top + height };
        var main = new DisplayInfo("DISPLAY1", "Generic PnP Monitor", true, Rect(0, 0, 4, 3));
        var left = new DisplayInfo("DISPLAY2", "Generic PnP Monitor", false, Rect(-4, 0, 4, 3));
        void Unavailable(string selector)
        {
            try { Displays.Select(selector, [main, left]); }
            catch (NativeFailure failure)
            {
                check(failure.Code == "DISPLAY_UNAVAILABLE" && failure.Message.Contains("DISPLAY1, DISPLAY2"), "A refused display names the attached ones");
                return;
            }
            throw new Exception("Expected a refused display: " + selector);
        }
        check(Displays.Select(null, [left, main]) == main, "Omission selects the main display");
        check(Displays.Select("display2", [main, left]) == left, "An id selects its display");
        Unavailable("DISPLAY3");
        Unavailable("Generic PnP Monitor");

        static byte[] Filled(int width, int height, byte value, byte alpha) =>
            Enumerable.Range(0, width * height).SelectMany(_ => new[] { value, value, value, alpha }).ToArray();
        var canvas = new DisplayCanvas(left.Pixels);
        string Row(int row) => string.Join(",", Enumerable.Range(0, canvas.Width).Select(column => canvas.Pixels[(row * canvas.Width + column) * 4]));
        canvas.Paint(Filled(3, 2, 100, 255), 3, 2, -5, -1);
        check((Row(0), Row(1)) == ("100,100,0,0", "0,0,0,0"), "A window is cut at the edges of its display");
        canvas.Paint(Filled(9, 1, 200, 255), 9, 1, -3, 0);
        check(Row(0) == "100,200,200,200", "A window in front covers the one behind it");
        canvas.Paint(Filled(1, 1, 50, 128), 1, 1, -4, 0);
        check(Row(0) == "100,200,200,200", "A translucent pixel keeps its share of the window behind it");
        canvas.Paint(Filled(2, 2, 255, 0), 2, 2, 40, 40);
        check(Row(2) == "0,0,0,0", "A window on another display leaves this one unchanged");
        check(Enumerable.Range(0, 12).All(pixel => canvas.Pixels[pixel * 4 + 3] == 255), "The picture is opaque");
        check(DisplayCanvas.Intersects(left.Pixels, Rect(-1, 2, 5, 5)) && !DisplayCanvas.Intersects(left.Pixels, Rect(0, 0, 4, 3)),
            "Windows that only touch a display are not on it");
    }
}
