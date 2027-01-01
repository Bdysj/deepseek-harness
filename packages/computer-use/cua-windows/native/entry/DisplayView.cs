// Attached displays and the picture of one display that contains only selected windows.
using System.Globalization;
using System.Runtime.InteropServices;
using DeepSeek.Cua.Protocol;

namespace DeepSeek.Cua.Windows;

/// <summary>An attached display in physical pixels of the virtual desktop.</summary>
internal sealed record DisplayInfo(string Id, string Name, bool Main, Win32.Rect Pixels)
{
    internal object Describe() => new { id = Id, name = Name, main = Main,
        bounds = new { x = Pixels.Left, y = Pixels.Top, width = Pixels.Width, height = Pixels.Height } };
}

internal static class Displays
{
    internal static DisplayInfo[] Read()
    {
        var displays = new List<DisplayInfo>();
        Win32.EnumDisplayMonitors(0, 0, (nint monitor, nint _, ref Win32.Rect _, nint _) =>
        {
            var info = new Win32.MonitorInfo { Size = (uint)Marshal.SizeOf<Win32.MonitorInfo>() };
            // A display that disconnects during enumeration is left out.
            if (!Win32.GetMonitorInfo(monitor, ref info)) return true;
            var device = new Win32.DisplayDevice { Size = (uint)Marshal.SizeOf<Win32.DisplayDevice>() };
            var id = info.Device.StartsWith(@"\\.\", StringComparison.Ordinal) ? info.Device[4..] : info.Device;
            var name = Win32.EnumDisplayDevices(info.Device, 0, ref device, 0) && device.Description.Length != 0 ? device.Description : id;
            displays.Add(new(id, name, (info.Flags & 1) != 0, info.Monitor));
            return true;
        }, 0);
        return displays.ToArray();
    }

    /// <summary>Selects by id or by case-insensitive name; omission selects the main display.</summary>
    internal static DisplayInfo Select(string? selector, IReadOnlyCollection<DisplayInfo> displays)
    {
        var matches = displays.Where(display => selector is null ? display.Main
            : string.Equals(display.Id, selector, StringComparison.OrdinalIgnoreCase)
                || string.Equals(display.Name, selector, StringComparison.OrdinalIgnoreCase)).ToArray();
        if (matches.Length == 1) return matches[0];
        var known = string.Join(", ", displays.Select(display => display.Id));
        throw new NativeFailure("DISPLAY_UNAVAILABLE", matches.Length == 0
            ? $"No attached display matches; choose an id from: {known}" : $"Several displays have this name; choose an id from: {known}");
    }
}

/// <summary>An opaque black picture of one display. Windows are painted from the back to the front.</summary>
internal sealed class DisplayCanvas(Win32.Rect display)
{
    internal int Width { get; } = display.Width;
    internal int Height { get; } = display.Height;
    /// <summary>Rows of blue, green, red and alpha bytes without padding.</summary>
    internal byte[] Pixels { get; } = Blank(display);

    private static byte[] Blank(Win32.Rect display)
    {
        var pixels = new byte[checked(display.Width * display.Height * 4)];
        for (var alpha = 3; alpha < pixels.Length; alpha += 4) pixels[alpha] = 255;
        return pixels;
    }

    internal static bool Intersects(Win32.Rect display, Win32.Rect window) => window.Left < display.Right && window.Right > display.Left
        && window.Top < display.Bottom && window.Bottom > display.Top;

    /// <summary>Paints a picture with premultiplied alpha whose top left pixel has the given virtual desktop position.
    /// Parts outside the display are left out.</summary>
    internal void Paint(byte[] source, int width, int height, int left, int top)
    {
        if (source.Length != checked(width * height * 4)) throw new ArgumentException("The picture size disagrees with its pixels", nameof(source));
        int x = left - display.Left, y = top - display.Top;
        int firstColumn = Math.Max(0, -x), lastColumn = Math.Min(width, Width - x);
        for (var row = Math.Max(0, -y); row < Math.Min(height, Height - y); row++)
        {
            for (var column = firstColumn; column < lastColumn; column++)
            {
                int from = (row * width + column) * 4, to = ((row + y) * Width + column + x) * 4;
                var behind = 255 - source[from + 3];
                // Rounded window corners and translucent frames show the window behind them.
                for (var channel = 0; channel < 3; channel++)
                    Pixels[to + channel] = (byte)Math.Min(255, source[from + channel] + (Pixels[to + channel] * behind + 127) / 255);
            }
        }
    }
}
