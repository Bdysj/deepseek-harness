// Names of local targets in folders, in the Windows index and in window titles.
namespace DeepSeek.Cua.Windows;

internal static class TargetText
{
    internal const int MaximumMatches = 8;

    internal static string[] Entries(string root, string name) => Directory.EnumerateFileSystemEntries(root)
        .Where(entry => Path.GetFileName(entry).IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0).Take(MaximumMatches).ToArray();

    internal static string IndexQuery(string root, string name) =>
        $"SELECT TOP {MaximumMatches} System.ItemPathDisplay FROM SYSTEMINDEX WHERE SCOPE='file:{root.Replace("'", "''").Replace('\\', '/')}'"
        + $" AND System.FileName='{name.Replace("'", "''")}'";

    /// <summary>How well a window title names a document: 2 for its file name, 1 for the name without its type, 0 otherwise.
    /// Editors put a mark for unsaved changes in front.</summary>
    internal static int TitleMatch(string title, string path)
    {
        var shown = title.TrimStart('*', ' ', '\u25cf');
        if (shown.StartsWith(Path.GetFileName(path), StringComparison.OrdinalIgnoreCase)) return 2;
        var stem = Path.GetFileNameWithoutExtension(path);
        return shown.Equals(stem, StringComparison.OrdinalIgnoreCase) || shown.StartsWith(stem + " ", StringComparison.OrdinalIgnoreCase) ? 1 : 0;
    }
}
