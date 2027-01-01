// Title matching, folder listing and the index query run without opening anything.
using DeepSeek.Cua.Windows;

internal static class DesktopTargetChecks
{
    internal static void Run(Action<bool, string> check)
    {
        foreach (var (title, match) in new[]
        {
            ("notes.txt - Notepad", 2), ("*NOTES.txt", 2), ("\u25cf notes.txt", 2), ("notes - Word", 1), ("notes", 1),
            ("notes2.txt", 0), ("my notes.txt", 0), ("", 0),
        })
            check(TargetText.TitleMatch(title, Path.Combine("folder", "notes.txt")) == match, "A window title names the opened document: " + title);

        var root = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), Path.GetRandomFileName())).FullName;
        try
        {
            File.WriteAllText(Path.Combine(root, "Report A.txt"), "");
            Directory.CreateDirectory(Path.Combine(root, "old reports"));
            File.WriteAllText(Path.Combine(root, "other.txt"), "");
            check(TargetText.Entries(root, "REPORT").Length == 2, "A partial name finds files and folders and ignores case");
            for (var index = 0; index < 9; index++) File.WriteAllText(Path.Combine(root, $"many{index}"), "");
            check(TargetText.Entries(root, "many").Length == TargetText.MaximumMatches, "The list of matches is bounded");
        }
        finally { Directory.Delete(root, recursive: true); }

        var query = TargetText.IndexQuery(@"C:\Users\O'Hara", "a' OR 'b");
        check(query.Contains("SCOPE='file:C:/Users/O''Hara'") && query.EndsWith("System.FileName='a'' OR ''b'"), "Quotes in names stay inside the query text");
    }
}
