#if BOOTSTRAP
using StrongholdProtocolLauncher.Services;

static class PortableRuntimeChecks
{
    public static async Task Run(string node)
    {
        var root = Directory.CreateTempSubdirectory("sp-portable-").FullName;
        try
        {
            using var client = new HttpClient(new Offline());
            var installer = new BootstrapInstaller(client);
            var executable = Path.Combine(root, "node.exe");
            var npm = Path.Combine(root, "npm.cmd");
            async Task Reject(string reason)
            {
                try { await installer.EnsureRuntimeAsync(destination: root); }
                catch (IOException error) when (error.Message.Contains(root, StringComparison.OrdinalIgnoreCase))
                {
                    Console.WriteLine("PASS portable runtime rejects " + reason);
                    return;
                }
                throw new Exception("Accepted " + reason);
            }

            File.WriteAllBytes(executable, []);
            File.WriteAllText(npm, "@echo off");
            await Reject("empty node.exe");
            if (new FileInfo(executable).Length != 0) throw new Exception("Modified the user's broken runtime.");
            File.Delete(npm);
            File.Copy(node, executable, overwrite: true);
            await Reject("missing npm.cmd");
            File.WriteAllBytes(npm, []);
            await Reject("empty npm.cmd");
            File.WriteAllText(npm, "@echo off");
            if (await installer.EnsureRuntimeAsync(destination: root) != executable)
                throw new Exception("Did not reuse the supported portable runtime.");
            Console.WriteLine("PASS supported portable runtime is reused");
            Console.WriteLine("RESULT portable_runtime=true checks=4");
        }
        finally { Directory.Delete(root, true); }
    }

    private sealed class Offline : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => throw new Exception("Existing portable runtime must be checked before requesting a download.");
    }
}
#endif
