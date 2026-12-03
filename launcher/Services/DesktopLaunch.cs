using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace StrongholdProtocolLauncher.Services;

internal sealed class DesktopLaunch(Process process, SafeFileHandle? job, bool pendingUpdate) : IDisposable
{
    internal Process Process { get; } = process;
    internal bool PendingUpdate { get; } = pendingUpdate;
    internal bool CanCancel => job is { IsInvalid: false, IsClosed: false };

    internal static DesktopLaunch Start(ProcessStartInfo start)
    {
        var script = start.ArgumentList[0];
        var supportsGate = File.ReadAllText(script).Contains("SP_DESKTOP_LAUNCH_GATE", StringComparison.Ordinal);
        if (!supportsGate) return new DesktopLaunch(StartProcess(start), null, false);

        var job = CreateJobObject(IntPtr.Zero, null);
        if (job.IsInvalid)
        {
            var error = new Win32Exception(Marshal.GetLastWin32Error());
            job.Dispose();
            throw error;
        }

        start.RedirectStandardInput = true;
        start.StandardInputEncoding = new UTF8Encoding(false);
        start.Environment["SP_DESKTOP_LAUNCH_GATE"] = "1";
        Process? process = null;
        try
        {
            var pendingUpdate = File.Exists(Path.Combine(start.WorkingDirectory, "UPDATE.json"));
            process = StartProcess(start);
            if (!AssignProcessToJobObject(job, process.Handle)) throw new Win32Exception(Marshal.GetLastWin32Error());
            process.StandardInput.WriteLine("start");
            process.StandardInput.Close();
            return new DesktopLaunch(process, job, pendingUpdate);
        }
        catch
        {
            process?.StandardInput.Close();
            process?.Dispose();
            job.Dispose();
            throw;
        }
    }

    private static Process StartProcess(ProcessStartInfo start) => Process.Start(start) ?? throw new IOException("Could not start the launcher process.");

    internal async Task CancelAsync(CancellationToken token)
    {
        if (!CanCancel || job is null) throw new InvalidOperationException("This startup has no cancellation handle.");
        if (!TerminateJobObject(job, 130)) throw new Win32Exception(Marshal.GetLastWin32Error());
        while (HasProcesses(job)) await Task.Delay(50, token);
        await Process.WaitForExitAsync(token);
    }

    private static bool HasProcesses(SafeFileHandle job)
    {
        if (!QueryInformationJobObject(job, 1, out var info, (uint)Marshal.SizeOf<JobAccounting>(), IntPtr.Zero))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        return info.ActiveProcesses != 0;
    }

    public void Dispose()
    {
        // Closing an unconfigured job handle does not stop the host when the window closes.
        job?.Dispose();
        Process.Dispose();
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct JobAccounting
    {
        public long TotalUserTime, TotalKernelTime, PeriodUserTime, PeriodKernelTime;
        public uint PageFaults, TotalProcesses, ActiveProcesses, TerminatedProcesses;
    }

    [DllImport("kernel32.dll", EntryPoint = "CreateJobObjectW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateJobObject(IntPtr attributes, string? name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(SafeFileHandle job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool TerminateJobObject(SafeFileHandle job, uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool QueryInformationJobObject(SafeFileHandle job, int infoClass, out JobAccounting info, uint bytes, IntPtr returnBytes);
}
