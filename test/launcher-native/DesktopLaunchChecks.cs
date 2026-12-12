#if DESKTOP_LAUNCH
using System.Diagnostics;
using System.Globalization;
using StrongholdProtocolLauncher.Services;

static class DesktopLaunchChecks
{
    internal static async Task Run(string node)
    {
        var root = Path.Combine(Path.GetTempPath(), "sp-launch-cancel-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        var wrapper = Path.Combine(root, "wrapper.cjs");
        var child = Path.Combine(root, "child.cjs");
        var portFile = Path.Combine(root, "port");
        File.WriteAllText(wrapper, """
            const { spawn } = require('node:child_process');
            const { createInterface } = require('node:readline');
            const gate = createInterface({ input: process.stdin });
            gate.once('line', line => {
              gate.close();
              if (process.env.SP_DESKTOP_LAUNCH_GATE !== '1' || line !== 'start') return;
              spawn(process.execPath, ['child.cjs'], { stdio: 'ignore', windowsHide: true });
            });
            """);
        File.WriteAllText(child, """
            const fs = require('node:fs');
            const server = require('node:net').createServer();
            server.listen(Number(process.env.FIXTURE_PORT) || 0, '127.0.0.1', () => {
              fs.writeFileSync('completed-asset', 'complete');
              fs.writeFileSync('port.tmp', String(server.address().port));
              fs.renameSync('port.tmp', 'port');
            });
            """);
        try
        {
            var port = await CancelRun(0);
            if (await CancelRun(port) != port) throw new Exception("The next launch must reuse the released port.");
        }
        finally
        {
            // Windows can hold the child's working directory briefly after the job reaches zero processes.
            // Only retry the sharing violation during cleanup. Port reuse and cancellation are checked immediately.
            for (var attempt = 0; ; attempt++)
            {
                try { Directory.Delete(root, recursive: true); break; }
                catch (IOException error) when ((error.HResult & 0xffff) == 32 && attempt < 20)
                {
                    await Task.Delay(50);
                }
            }
        }
        Console.WriteLine("PASS Windows startup cancellation stops descendants, preserves completed files and allows restart on the same port");
        Console.WriteLine("RESULT launch_cancellation=true checks=1");

        async Task<int> CancelRun(int port)
        {
            File.Delete(portFile);
            var start = new ProcessStartInfo(node) { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true };
            start.ArgumentList.Add(wrapper);
            start.Environment["FIXTURE_PORT"] = port.ToString(CultureInfo.InvariantCulture);
            using var launch = DesktopLaunch.Start(start);
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            try
            {
                while (!File.Exists(portFile)) await Task.Delay(50, timeout.Token);
                return int.Parse(File.ReadAllText(portFile), CultureInfo.InvariantCulture);
            }
            finally
            {
                using var stopTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
                await launch.CancelAsync(stopTimeout.Token);
                if (launch.Process.ExitCode != 130 || File.ReadAllText(Path.Combine(root, "completed-asset")) != "complete")
                    throw new Exception("Launch did not confirm cancellation or its completed file disappeared.");
            }
        }
    }
}
#endif
