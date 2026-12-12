using System.Diagnostics;
using System.Text.RegularExpressions;

namespace StrongholdProtocolLauncher.Services;

public sealed record NodeRuntime(string Executable, string Version, int Major)
{
    public bool IsSupported => Major >= 22;

    public static NodeRuntime? Find()
    {
        var portable = Path.Combine(BootstrapInstaller.RuntimeDirectory, "node.exe");
        var candidates = new List<string> { portable };
        var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        candidates.Add(Path.Combine(programFiles, "nodejs", "node.exe"));
        var programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        candidates.Add(Path.Combine(programFilesX86, "nodejs", "node.exe"));
        candidates.Add(Path.Combine(AppContext.BaseDirectory, "node.exe"));
        foreach (var directory in (Environment.GetEnvironmentVariable("PATH") ?? string.Empty).Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            candidates.Add(Path.Combine(directory.Trim('"'), "node.exe"));

        NodeRuntime? unsupported = null;
        foreach (var candidate in candidates.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            var found = Probe(candidate, candidate.Equals(portable, StringComparison.OrdinalIgnoreCase));
            if (found?.IsSupported == true) return found;
            unsupported ??= found;
        }
        return unsupported;
    }

    internal static NodeRuntime? Probe(string executable, bool portable)
    {
        try
        {
            var file = new FileInfo(executable);
            if (!file.Exists || file.Length == 0) return null;
            if (portable)
            {
                var npm = new FileInfo(Path.Combine(file.DirectoryName!, "npm.cmd"));
                if (!npm.Exists || npm.Length == 0 ||
                    ((file.Attributes | npm.Attributes | file.Directory!.Attributes) & FileAttributes.ReparsePoint) != 0) return null;
            }
            using var process = Process.Start(new ProcessStartInfo(file.FullName, "--version")
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true,
            });
            if (process is null) return null;
            if (!process.WaitForExit(2500)) { process.Kill(); return null; }
            if (process.ExitCode != 0) return null;
            var version = process.StandardOutput.ReadToEnd().Trim();
            var match = Regex.Match(version, @"^v?(\d+)\.(\d+)\.(\d+)(?:-[\w.-]+)?$");
            if (!match.Success || !int.TryParse(match.Groups[1].Value, out var major)) return null;
            return new NodeRuntime(file.FullName, $"v{match.Groups[1].Value}.{match.Groups[2].Value}.{match.Groups[3].Value}", major);
        }
        catch
        {
            // An unreadable or unlaunchable candidate must never stop the search.
            return null;
        }
    }
}
