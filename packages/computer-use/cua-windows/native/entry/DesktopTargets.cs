// Opens and finds named local targets and exchanges clipboard text. The Host validates every request first.
using System.Data.OleDb;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using DeepSeek.Cua.Protocol;

namespace DeepSeek.Cua.Windows;

/// <summary>Builds a reply that leaves out the fields that do not apply.</summary>
internal static class TargetReply
{
    internal static Dictionary<string, object> Create(string status, string? path = null, IEnumerable<string>? matches = null)
    {
        var reply = new Dictionary<string, object> { ["status"] = status, ["matches"] = matches?.ToArray() ?? [] };
        if (path is not null) reply["path"] = path;
        return reply;
    }

    internal static Dictionary<string, object> With(this Dictionary<string, object> reply, string name, object value)
    {
        reply[name] = value;
        return reply;
    }
}

internal static class DesktopTargets
{
    /// <summary>Starts one request while the caller holds the desktop slot.</summary>
    /// <returns>The step that waits for the visible outcome. It sends nothing and needs no slot.</returns>
    internal static async Task<Func<Task<object>>> Start(JsonElement parameters, RequestContext context)
    {
        string? Field(string name) => parameters.TryGetProperty(name, out var value) ? value.GetString() : null;
        static Func<Task<object>> Done(object reply) => () => Task.FromResult(reply);
        var action = Field("action")!;
        var delay = parameters.GetProperty("delay").GetInt32();
        var attempts = parameters.GetProperty("attempts").GetInt32();
        switch (action)
        {
            case "read_clipboard":
            case "write_clipboard":
            {
                var limit = parameters.GetProperty("limit").GetInt32();
                for (var attempt = 1; ; attempt++)
                {
                    try
                    {
                        return Done(await context.Sta.Invoke(control => action == "read_clipboard"
                            ? ClipboardText.Read(control, limit) : ClipboardText.Write(control, Field("text")!, limit), context.Cancellation));
                    }
                    // Another application holds the clipboard only for a moment.
                    catch (NativeFailure error) when (error.Code == "CLIPBOARD_BUSY" && attempt < attempts)
                    {
                        await Task.Delay(delay, context.Cancellation);
                    }
                }
            }
            case "resolve_browser":
                return Done(UrlHandler(Field("url")!) is { } handler ? TargetReply.Create("handler", handler) : TargetReply.Create("unavailable"));
            case "open_url":
            {
                var url = Field("url")!;
                if (Field("handler") is { } expected && UrlHandler(url) != expected) return Done(TargetReply.Create("unavailable"));
                var browser = Field("app") switch { "Chrome" => "chrome.exe", "Edge" => "msedge.exe", _ => null };
                return Done(TargetReply.Create(await Open(browser ?? url, browser is null ? null : url, context) ? "dispatched" : "unavailable", url));
            }
        }

        if (Root(Field("location") ?? "desktop") is not { Length: > 0 } root) return Done(TargetReply.Create("unavailable"));
        string? name = Field("name"), requested = Field("path");
        var path = requested is not null ? Path.GetFullPath(requested) : name is null ? root : Path.Combine(root, name);
        bool folder = Directory.Exists(path), file = File.Exists(path);
        if (requested is not null && !folder && !file) return Done(TargetReply.Create("not_found", path));
        if (action == "find" || !folder && !file) return Done(Find(root, name!, action == "find", context));
        if (action == "open_file" && file)
        {
            if (!await Open(path, null, context)) return Done(TargetReply.Create("unavailable", path));
            return async () => await DocumentWindow(path, attempts * 2, delay, context);
        }
        if (!folder || action is not ("open_folder" or "present_folder")) return Done(TargetReply.Create("wrong_kind", path));
        if (action == "open_folder")
        {
            if (!await Open(path, null, context)) return Done(TargetReply.Create("unavailable", path));
            return async () => await ShowFolder(path, name, false, attempts, delay, context);
        }
        // Presenting can click, so it finishes inside the slot.
        return Done(await ShowFolder(path, name, true, attempts, delay, context));
    }

    private static async Task<bool> Open(string target, string? arguments, RequestContext context) =>
        await context.Sta.Invoke(_ => ExplorerShell.Open(target, arguments), context.Cancellation);

    private static string? UrlHandler(string url)
    {
        var length = 2048u;
        var value = new StringBuilder((int)length);
        return AssocQueryString(AssocIsProtocol, AssocExecutable, new Uri(url).Scheme, "open", value, ref length) == 0
            ? Path.GetFileNameWithoutExtension(value.ToString()) : null;
    }

    private static string Root(string location) => location switch
    {
        "documents" => Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
        "home" => Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
        "downloads" => Downloads(),
        _ => Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
    };

    private static string Downloads()
    {
        var folder = new Guid("374DE290-123F-4565-9164-39C4925E467B");
        if (SHGetKnownFolderPath(ref folder, 0, 0, out var pointer) != 0) return "";
        try { return Marshal.PtrToStringUni(pointer) ?? ""; }
        finally { Marshal.FreeCoTaskMem(pointer); }
    }

    internal static Dictionary<string, object> Find(string root, string name, bool index, RequestContext context)
    {
        var hits = TargetText.Entries(root, name);
        if (hits.Length != 0 || !index) return TargetReply.Create(hits.Length == 0 ? "not_found" : "matches", null, hits);
        try
        {
            using var connection = new OleDbConnection("Provider=Search.CollatorDSO;Extended Properties='Application=Windows'");
            connection.Open();
            using var query = new OleDbCommand(TargetText.IndexQuery(root, name), connection);
            using var reader = query.ExecuteReader();
            var found = new List<string>();
            while (reader.Read())
            {
                context.Check();
                if (reader[0] is string path) found.Add(path);
            }
            return TargetReply.Create(found.Count == 0 ? "not_found" : "matches", null, found);
        }
        catch (Exception error) when (error is OleDbException or InvalidOperationException) { return TargetReply.Create("index_unavailable"); }
    }

    private static async Task<object> DocumentWindow(string path, int attempts, int delay, RequestContext context)
    {
        for (var attempt = 0; attempt < attempts; attempt++)
        {
            await Task.Delay(delay, context.Cancellation);
            (nint Handle, string Title, int Match) best = default;
            Win32.EnumWindows((window, _) =>
            {
                if (!Win32.IsWindowVisible(window)) return true;
                var title = Title(window);
                var match = TargetText.TitleMatch(title, path);
                if (match > best.Match) best = (window, title, match);
                return best.Match < 2;
            }, 0);
            if (best.Handle == 0) continue;
            Win32.GetWindowThreadProcessId(best.Handle, out var processId);
            var found = new Dictionary<string, object> { ["id"] = best.Handle.ToString(CultureInfo.InvariantCulture), ["title"] = best.Title! };
            try
            {
                using var process = Process.GetProcessById((int)processId);
                found["app"] = process.ProcessName;
            }
            catch (Exception error) when (error is ArgumentException or InvalidOperationException) { continue; }
            return TargetReply.Create("opened", path).With("window", found);
        }
        return TargetReply.Create("dispatched", path);
    }

    private static string Title(nint window)
    {
        var title = new StringBuilder(1024);
        Win32.GetWindowText(window, title, title.Capacity);
        return title.ToString();
    }

    private static async Task<object> ShowFolder(string path, string? name, bool present, int attempts, int delay, RequestContext context)
    {
        nint window = 0, tried = 0;
        for (var attempt = 0; attempt < attempts; attempt++)
        {
            window = await context.Sta.Invoke(_ => ExplorerWindow(path, name), context.Cancellation);
            if (window != 0)
            {
                if (tried != window)
                {
                    if (!Windows.Presented(window)) Win32.ShowWindowAsync(window, 9);
                    Win32.SetForegroundWindow(window);
                    if (present && Win32.GetForegroundWindow() != window) Windows.RequestForeground(window);
                    if (present && Win32.GetForegroundWindow() != window) await ClickTitleBar(window, context);
                    tried = window;
                }
                if (Win32.GetForegroundWindow() == window && !Win32.IsIconic(window)) return TargetReply.Create("verified", path).With("focused", true);
            }
            await Task.Delay(delay, context.Cancellation);
        }
        if (window == 0) return TargetReply.Create("unverified", path);
        if (present) FlashWindow(window, true);
        return TargetReply.Create("opened", path).With("focused", false);
    }

    private static nint ExplorerWindow(string path, string? name)
    {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application", throwOnError: true)!)!;
        try
        {
            foreach (var window in shell.Windows())
            {
                try
                {
                    if (!((string)window.FullName).EndsWith(@"\explorer.exe", StringComparison.OrdinalIgnoreCase)
                        || !string.Equals(((string)window.Document.Folder.Self.Path).TrimEnd('\\'), path.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) continue;
                    var handle = (nint)Convert.ToInt64(window.HWND, CultureInfo.InvariantCulture);
                    if (name is null || Title(handle).IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0) return handle;
                }
                // A window that closes or still navigates has no readable folder.
                catch (Exception error) when (error is COMException or InvalidCastException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException) { _ = error; }
            }
            return 0;
        }
        finally { Marshal.FinalReleaseComObject(shell); }
    }

    /// <summary>Clicks an empty part of the title bar, which Windows accepts as the user's choice of a window. It gives up
    /// when the user moves the pointer or holds a button, and puts the pointer back.</summary>
    private static async Task ClickTitleBar(nint window, RequestContext context)
    {
        if (!Win32.GetWindowRect(window, out var bounds) || !Win32.GetCursorPos(out var original)) return;
        bool PointerAt(Win32.Point point) => Win32.GetCursorPos(out var now) && now.X == point.X && now.Y == point.Y;
        if (!SetWindowPos(window, -1, 0, 0, 0, 0, KeepBounds)) return;
        try
        {
            await Task.Delay(TitleBarSettleMs, context.Cancellation);
            for (var x = bounds.Right - 205; x > bounds.Left + 100; x -= 36)
            {
                var point = new Win32.Point { X = x, Y = bounds.Top + 25 };
                var target = Win32.WindowFromPoint(point);
                var position = unchecked((nint)((point.Y << 16) | (point.X & 0xFFFF)));
                if (Win32.GetAncestor(target, 2) != window
                    || SendMessageTimeout(target, HitTest, 0, position, 2, TitleBarSettleMs, out var area) == 0 || area != TitleBar) continue;
                if (!PointerAt(original) || GetAsyncKeyState(1) < 0 || GetAsyncKeyState(2) < 0 || !SetCursorPos(point.X, point.Y)) return;
                try
                {
                    if (!PointerAt(point) || Win32.WindowFromPoint(point) != target) return;
                    Input.ClickPointer();
                    await Task.Delay(TitleBarSettleMs, context.Cancellation);
                    return;
                }
                finally { if (PointerAt(point)) SetCursorPos(original.X, original.Y); }
            }
        }
        finally { SetWindowPos(window, -2, 0, 0, 0, 0, KeepBounds); }
    }

    private const uint AssocIsProtocol = 0x1000;
    private const int AssocExecutable = 2;
    private const uint KeepBounds = 0x0013;
    private const uint HitTest = 0x0084;
    private const nint TitleBar = 2;
    private const int TitleBarSettleMs = 80;

    [DllImport("shlwapi.dll", EntryPoint = "AssocQueryStringW", CharSet = CharSet.Unicode)]
    private static extern int AssocQueryString(uint flags, int kind, string association, string verb, StringBuilder value, ref uint length);
    [DllImport("shell32.dll", ExactSpelling = true)]
    private static extern int SHGetKnownFolderPath(ref Guid folder, uint flags, nint token, out nint path);
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool FlashWindow(nint window, [MarshalAs(UnmanagedType.Bool)] bool invert);
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetWindowPos(nint window, nint order, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")] private static extern nint SendMessageTimeout(nint window, uint message, nint wParam, nint lParam, uint flags, int timeoutMs, out nint result);
}

/// <summary>Clipboard text on the STA thread. Each call opens the clipboard once.</summary>
internal static class ClipboardText
{
    private const uint UnicodeText = 13;

    internal static object Read(ServiceControl control, int limit)
    {
        if (!Win32.OpenClipboard(control.Handle)) throw new NativeFailure("CLIPBOARD_BUSY", "Another application is using the clipboard");
        try
        {
            if (Concealed()) return TargetReply.Create("concealed");
            if (Win32.EnumClipboardFormats(0) == 0) return TargetReply.Create("empty");
            if (!IsClipboardFormatAvailable(UnicodeText)) return TargetReply.Create("not_text");
            var text = Text() ?? throw new NativeFailure("CLIPBOARD_UNAVAILABLE", "Windows could not read the clipboard text");
            return TargetReply.Create("read").With("characters", text.Length).With("text", text[..Math.Min(text.Length, limit)]);
        }
        finally { Win32.CloseClipboard(); }
    }

    internal static object Write(ServiceControl control, string text, int limit)
    {
        ClipboardPaste.SetClipboard(control, text, "text", checked(limit * 2 + 2));
        if (!Win32.OpenClipboard(control.Handle)) return TargetReply.Create("unverified");
        try { return TargetReply.Create(Text() == text ? "verified" : "unverified"); }
        finally { Win32.CloseClipboard(); }
    }

    // Password managers use one of these formats to keep a copy out of clipboard tools. The history format carries zero for that.
    private static bool Concealed() => Available("ExcludeClipboardContentFromMonitorProcessing") || Available("Clipboard Viewer Ignore")
        || Copy(Win32.RegisterClipboardFormat("CanIncludeInClipboardHistory"), (pointer, size) => size >= 4 && Marshal.ReadInt32(pointer) == 0);

    private static bool Available(string format) => IsClipboardFormatAvailable(Win32.RegisterClipboardFormat(format));

    private static string? Text() => Copy(UnicodeText, (pointer, size) =>
    {
        var text = Marshal.PtrToStringUni(pointer, checked((int)(size / 2)));
        var end = text.IndexOf('\0');
        return end < 0 ? text : text[..end];
    });

    private static T? Copy<T>(uint format, Func<nint, ulong, T> read)
    {
        if (!IsClipboardFormatAvailable(format)) return default;
        var memory = Win32.GetClipboardData(format);
        var pointer = memory == 0 ? 0 : Win32.GlobalLock(memory);
        if (pointer == 0) return default;
        try { return read(pointer, Win32.GlobalSize(memory)); }
        finally { Win32.GlobalUnlock(memory); }
    }

    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool IsClipboardFormatAvailable(uint format);
}
