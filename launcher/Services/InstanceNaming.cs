using System.Text.Json;
using System.Text.RegularExpressions;

namespace StrongholdProtocolLauncher.Services;

public static class InstanceNaming
{
    private const string ProductName = "Stronghold Protocol";
    private const string VersionPattern = @"\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?";
    private static readonly Regex AutomaticName = new(@"\A" + ProductName + @"(?: · v" + VersionPattern + @")?\z");

    public static string DirectoryName(int number)
    {
        if (number < 1) throw new ArgumentOutOfRangeException(nameof(number));
        return "server-" + number.ToString("D2", System.Globalization.CultureInfo.InvariantCulture);
    }

    public static string DefaultName(string root) => FormatName(ReadVersion(root));

    public static string? VersionFromName(string name) => name.Length > ProductName.Length && AutomaticName.IsMatch(name)
        ? name[(ProductName.Length + 3)..] : null;

    public static InstanceProfile RefreshProfile(InstanceProfile profile)
    {
        if (Updating(profile.Root)) return profile;
        var version = ReadVersion(profile.Root);
        return profile with
        {
            Name = FormatSavedName(profile.Name, profile.Root, version),
            InstalledVersion = version ?? profile.InstalledVersion,
        };
    }

    private static string FormatName(string? version) => version is null ? ProductName : ProductName + " · " + version;

    private static string? ReadVersion(string root)
    {
        // Read release metadata as text; importing a directory never executes its JavaScript.
        try
        {
            var file = Path.Combine(root, "server", "release-version.js");
            if (File.Exists(file) && ReadMetadata(file, 8192) is string text)
            {
                var tag = Regex.Match(text, @"(?m)^export\s+const\s+RELEASE_TAG\s*=\s*['""](v" + VersionPattern + @")['""]\s*;?\s*$");
                if (tag.Success) return tag.Groups[1].Value;
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        try
        {
            if (ReadMetadata(Path.Combine(root, "package.json"), 65536) is string text)
            {
                using var json = JsonDocument.Parse(text);
                var app = json.RootElement.GetProperty("version").GetString();
                if (Regex.IsMatch(app ?? "", @"\A" + VersionPattern + @"\z")) return "v" + app;
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or KeyNotFoundException or InvalidOperationException) { }
        return null;
    }

    private static string? ReadMetadata(string file, int limit)
    {
        using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var reader = new StreamReader(stream);
        return stream.Length <= limit ? reader.ReadToEnd() : null;
    }

    public static string RefreshName(string name, string root)
        => Updating(root) ? name : FormatSavedName(name, root, ReadVersion(root));

    private static bool Updating(string root) => File.Exists(Path.Combine(root, "logs", "release-update.lock"));

    private static string FormatSavedName(string name, string root, string? version)
    {
        var leaf = Path.GetFileName(Path.TrimEndingDirectorySeparator(root));
        // Existing profiles store only the label. Recognize the exact generated format and legacy directory labels.
        var legacy = name.Equals(leaf, StringComparison.OrdinalIgnoreCase)
            && (Regex.IsMatch(name, @"^server-\d+$", RegexOptions.IgnoreCase)
                || new[] { "MODIFIED_FILE", "BASELINE", "ROLLBACK_COPY", "PATCH_REPOSITORY", "PATCH_REBUILT", "real-installed" }.Contains(name, StringComparer.OrdinalIgnoreCase));
        if (!legacy && !AutomaticName.IsMatch(name)) return name;
        return version is null && !legacy ? name : FormatName(version);
    }
}
