// Explorer opens what the user asked to see. This service ends with the last Host and takes the processes that it
// started along, so a document must not become its child.
using System.Runtime.InteropServices;

namespace DeepSeek.Cua.Windows;

internal static class ExplorerShell
{
    /// <summary>Asks the desktop's Explorer to open a target with its registered application. Runs on an STA thread.</summary>
    /// <param name="target">Application, document, folder or address.</param>
    /// <param name="arguments">Command line of an application.</param>
    /// <returns>False without a running Explorer desktop. Explorer itself reports a target that it cannot open to the user.</returns>
    internal static bool Open(string target, string? arguments)
    {
        try
        {
            var windows = (IShellWindows)Activator.CreateInstance(Type.GetTypeFromCLSID(new("9BA05972-F6A8-11CF-A442-00A0C90A8F39"), throwOnError: true)!)!;
            object? location = 0, empty = null;
            if (windows.FindWindowSW(ref location, ref empty, DesktopWindow, out _, NeedDispatch) is not IServiceProvider services) return false;
            Guid service = new("4C96BE40-915C-11CF-99D3-00AA004AE837"), browserId = typeof(IShellBrowser).GUID;
            var browser = (IShellBrowser)services.QueryService(ref service, ref browserId);
            var dispatch = new Guid("00020400-0000-0000-C000-000000000046");
            dynamic view = browser.QueryActiveShellView().GetItemObject(0, ref dispatch);
            // Explorer has no foreground rights of its own after a request from another process.
            AllowSetForegroundWindow(uint.MaxValue);
            view.Application.ShellExecute(target, arguments ?? "", "", "open", 1);
            return true;
        }
        catch (Exception error) when (error is COMException or InvalidCastException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException) { _ = error; return false; }
    }

    private const int DesktopWindow = 8;
    private const int NeedDispatch = 1;

    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool AllowSetForegroundWindow(uint processId);

    [ComImport, Guid("85CB6900-4D95-11CF-960C-0080C7F4EE85"), InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
    private interface IShellWindows
    {
        [DispId(0x60020008)] [return: MarshalAs(UnmanagedType.IDispatch)]
        object? FindWindowSW([MarshalAs(UnmanagedType.Struct)] ref object? location, [MarshalAs(UnmanagedType.Struct)] ref object? root, int kind, out int window, int options);
    }

    [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IServiceProvider
    {
        [return: MarshalAs(UnmanagedType.Interface)] object QueryService(ref Guid service, ref Guid id);
    }

    // The unused members keep the position of the used ones.
    [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellBrowser
    {
        void GetWindow(); void ContextSensitiveHelp(); void InsertMenusSB(); void SetMenuSB(); void RemoveMenusSB(); void SetStatusTextSB();
        void EnableModelessSB(); void TranslateAcceleratorSB(); void BrowseObject(); void GetViewStateStream(); void GetControlWindow();
        void SendControlMsg();
        [return: MarshalAs(UnmanagedType.Interface)] IShellView QueryActiveShellView();
    }

    [ComImport, Guid("000214E3-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellView
    {
        void GetWindow(); void ContextSensitiveHelp(); void TranslateAccelerator(); void EnableModeless(); void UIActivate(); void Refresh();
        void CreateViewWindow(); void DestroyViewWindow(); void GetCurrentInfo(); void AddPropertySheetPages(); void SaveViewState(); void SelectItem();
        [return: MarshalAs(UnmanagedType.IDispatch)] object GetItemObject(uint item, ref Guid id);
    }
}
