using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Microsoft.Win32;
using StrongholdProtocolLauncher.Services;

namespace StrongholdProtocolLauncher;

public partial class MainWindow : Window
{
    private static readonly Regex Ansi = new("\\x1B\\[[0-?]*[ -/]*[@-~]", RegexOptions.Compiled);
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromMilliseconds(1600) };
    private readonly List<string> _visibleLog = [];
    private DesktopStatus? _service;
    private InstallStatus? _install;
    private bool _operating;
    private bool _failed;
    private TextCatalog _text = new(null);
    private string? _root;
    private NodeRuntime? _node;
    private DesktopLaunch? _wrapper;
    private readonly Dictionary<string, DesktopLaunch> _backgroundLaunches = [];
    private bool _cancellingLaunch;
    private int _launchRevision;
    private HostMode _mode = HostMode.Lan;
    private long _logPosition;
    private bool _ready;
    private bool _refreshing;
    private bool _starting;
    private bool _serverOnline;
    private bool _portBusy;
    private bool _adminBusy;
    private bool _portValid;
    private readonly List<InstanceProfile> _profiles = [];
    private string? _selectedId;
    private bool _selecting;
    private CancellationTokenSource? _installCancellation;

    public MainWindow()
    {
        InitializeComponent();
        InitializeDashboard();
        SourceInitialized += (_, _) => SetDarkTitleBar();
        _timer.Tick += Timer_Tick;
    }

    private string t(string source, params (string Name, string Value)[] values)
        => _text.t($"【启动器】{source}", values);

    private async void Window_Loaded(object sender, RoutedEventArgs e)
    {
        if (App.PreviewDirectory is not null)
        {
            await RenderPreviewAsync(App.PreviewDirectory);
            return;
        }
        var preferences = PreferencesStore.Load();
        _root = InstallationLocator.FindRoot(AppContext.BaseDirectory, preferences.Root, Environment.CurrentDirectory);
        _mode = preferences.Mode switch
        {
            "local" => HostMode.Local,
            "tunnel" => HostMode.Tunnel,
            _ => HostMode.Lan,
        };
        var savedInstances = InstanceProfiles.Load();
        _profiles.AddRange(savedInstances.Instances);
        var selected = _profiles.FirstOrDefault(p => p.Id == savedInstances.SelectedId);
        if (selected is null && _root is not null && !File.Exists(InstanceProfiles.DefaultPath))
        {
            selected = new InstanceProfile(Guid.NewGuid().ToString("N"), InstanceNaming.DefaultName(_root), _root, preferences.Port, preferences.Mode);
            _profiles.Add(selected);
        }
        if (selected is not null)
        {
            _selectedId = selected.Id;
            _root = selected.Root;
            preferences = preferences with { Root = _root, Port = selected.Port, Mode = selected.Mode };
            _mode = ParseMode(selected.Mode);
        }
        else _root = null;
        _text = new TextCatalog(_root);
        LoadDownloadProxy(preferences);
        ApplyText();
        PortBox.Text = preferences.Port.ToString(CultureInfo.InvariantCulture);
        LocalMode.IsChecked = _mode == HostMode.Local;
        LanMode.IsChecked = _mode == HostMode.Lan;
        TunnelMode.IsChecked = _mode == HostMode.Tunnel;
        _ready = true;
        RootPathText.Text = _root ?? t("尚未选择服务器目录");
        RootPathText.ToolTip = _root;
        LogPathText.Text = _root is null ? string.Empty : HostLauncher.LogPath(_root, preferences.Port);
        LoadLog();
        RefreshInstanceList();
        PlayEntrance();
        await RefreshNodeAsync();
        await RefreshServiceAsync();
        RefreshChecks();
        RefreshInstanceList();
        InstallPanel.Visibility = _profiles.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
        InstallPathBox.Text = DefaultInstallPath();
        SavePreferences();
        await RefreshIndexedInstancesAsync(includeLive: true);
        WatchInstanceIndex();
        _timer.Start();
        _ = CheckSelfUpdateAsync(false);
    }

    private void ApplyText()
    {
        Title = $"{t("卫戍协议：盟约")} - {t("服主启动器")}";
        ProductTitle.Text = t("卫戍协议：盟约");
        BuildVersionText.Text = "v" + (typeof(App).Assembly.GetName().Version?.ToString(3) ?? "1.0.0");
        SelfUpdateButton.Content = t("启动器更新");
        ApplyDownloadProxyText();
        SelfUpdateInstall.Content = t("下载并重启启动器");
        SelfUpdateCancel.Content = t("取消 / 收起");
        BrowseTopButton.Content = t("导入已有实例");
        InstancesLabel.Text = t("服务器实例");
        NewInstanceButton.Content = t("新建实例");
        RemoveInstanceButton.Content = t("移出列表");
        DeleteInstanceButton.Content = t("删除实例");
        DiscoverInstancesButton.Content = t("发现本机实例");
        ImportDiscoveredButton.Content = t("导入所选实例");
        CancelDiscoveryButton.Content = t("收起");
        InstallHint.Text = t("选择空目录，自动下载游戏、所选素材和所需运行环境。已有服务可继续运行。");
        InstallDynamicCheck.Content = t("下载动态立绘（可选）");
        InstallDynamicHint.Text = t("默认不下载，静态图片照常使用。以后可在控制台的版本更新中勾选动态立绘，修复当前版本以补装。");
        InstallFolderButton.Content = t("选择位置");
        InstallButton.Content = t("下载并安装");
        CancelInstallButton.Content = t("取消安装");
        ModeHeading.Text = t("开服方式");
        LocalModeTitle.Text = t("仅本机");
        LocalModeDetail.Text = t("只允许这台电脑访问");
        LanModeTitle.Text = t("局域网");
        LanModeDetail.Text = t("同一网络的玩家可加入");
        TunnelModeTitle.Text = t("公网隧道");
        TunnelModeDetail.Text = t("临时公网地址 · cloudflared");
        PortLabel.Text = t("服务器端口");
        StartButton.Content = t("启动服务器");
        CancelLaunchButton.Content = t("取消启动");
        PrepareStepText.Text = t("准备环境");
        AssetsStepText.Text = t("补全素材");
        ServerStepText.Text = t("启动服务");
        StopButton.Content = t("停止服务器");
        CopyPrimaryButton.Content = t("复制地址");
        AddressHeading.Text = t("可分享地址");
        OpenConsoleButton.Content = t("管理控制台");
        OverviewTab.Content = t("开服概览");
        SettingsTab.Content = t("设置");
        DiagnosticsTab.Content = t("诊断");
        InstanceManagementHeading.Text = t("管理当前实例");
        SuggestPortButton.Content = t("建议可用端口");
        RefreshAssetIndexButton.Content = t("刷新素材索引并启动");
        AssetReportButton.Content = t("打开素材报告");
        ChecksHeading.Text = t("启动前检查");
        ProjectCheckLabel.Text = t("项目文件");
        NodeCheckLabel.Text = t("Node.js 运行时");
        PortCheckLabel.Text = t("服务端口");
        AssetsCheckLabel.Text = t("游戏素材");
        TunnelCheckLabel.Text = t("公网隧道");
        InstallTunnelButton.Content = t("安装 cloudflared");
        InstallNodeButton.Content = t("安装 Node.js LTS");
        LogHeading.Text = t("启动日志");
        DepsCheckLabel.Text = t("依赖与前端库");
        RestartButton.Content = t("重启服务");
        RefreshButton.Content = t("重新检查");
        CopyLogButton.Content = t("复制诊断");
        OpenLogButton.Content = t("日志目录");
        UpdateModeHint();
        UpdateStatus();
    }

    private async Task RefreshNodeAsync()
    {
        NodeCheckValue.Text = t("正在检测");
        InstallNodeButton.Visibility = Visibility.Collapsed;
        var root = _root;
        var selectedId = _selectedId;
        var found = await Task.Run(NodeRuntime.Find);
        if (root != _root || selectedId != _selectedId) return;
        _node = found;
        if (_node is null)
        {
            NodeCheckValue.Text = t("未找到");
            InstallNodeButton.Visibility = Visibility.Visible;
        }
        else if (!_node.IsSupported)
        {
            NodeCheckValue.Text = _node.Version;
            InstallNodeButton.Visibility = Visibility.Visible;
        }
        else
        {
            NodeCheckValue.Text = _node.Version;
        }
        _install = null;
        if (_root is not null && _node?.IsSupported == true)
        {
            try
            {
                var installation = await HostLauncher.InspectAsync(_root, _node);
                if (root != _root || selectedId != _selectedId) return;
                _install = installation;
            }
            catch (Exception error) { AppendVisibleLog(error.Message); }
        }
        RefreshChecks();
    }

    private void RefreshChecks()
    {
        var rootValid = InstallationLocator.IsProjectRoot(_root) && _install?.DataOk != false;
        ProjectCheckValue.Text = rootValid ? t("已找到") : t("未设置");
        ProjectCheckValue.Foreground = rootValid ? Brush("#4ED8AF") : Brush("#F6A329");
        NodeCheckValue.Foreground = _node?.IsSupported == true ? Brush("#4ED8AF") : Brush("#F6A329");

        var port = CurrentPort();
        _portValid = port.HasValue;
        if (port is null)
        {
            PortCheckValue.Text = t("端口无效");
            PortCheckValue.Foreground = Brush("#FF5454");
        }
        else
        {
            _portBusy = HostLauncher.PortHasListener(port.Value);
            _adminBusy = !_serverOnline && !_starting && HostLauncher.PortHasListener(port.Value + 100);
            PortCheckValue.Text = _serverOnline ? t("服务已运行") : _portBusy ? t("端口已被占用") : t("可用");
            if (_adminBusy && !_portBusy) PortCheckValue.Text = t("管理端口 {port} 已被占用", ("port", (port.Value + 100).ToString()));
            PortCheckValue.Foreground = _serverOnline ? Brush("#4ED8AF") : _portBusy ? Brush("#F6A329") : Brush("#4ED8AF");
            if (_adminBusy) PortCheckValue.Foreground = Brush("#F6A329");
        }

        var assetsReady = _install?.AssetsOk == true;
        var missingAssets = _install?.MissingAssets ?? 0;
        var staleModels = _install?.StaleModelCount ?? 0;
        AssetsCheckValue.Text = missingAssets > 0 ? t("缺少 {count} 个文件", ("count", missingAssets.ToString(CultureInfo.InvariantCulture)))
            : assetsReady ? t("已找到") : t("启动时自动准备");
        AssetsCheckValue.Foreground = assetsReady ? Brush("#4ED8AF") : Brush("#9FD4FF");
        AssetDiagnosisText.Text = staleModels > 0
            ? t("本机模型索引缺少 {count} 个条目，刷新索引后重新补全。", ("count", staleModels.ToString(CultureInfo.InvariantCulture))) : "";
        AssetDiagnosisText.Visibility = staleModels > 0 ? Visibility.Visible : Visibility.Collapsed;
        RefreshAssetIndexButton.Visibility = staleModels > 0 ? Visibility.Visible : Visibility.Collapsed;
        AssetReportButton.Visibility = AssetReportPath is { } report && File.Exists(report) ? Visibility.Visible : Visibility.Collapsed;
        DepsCheckValue.Text = _install?.DepsOk == true ? t("已就绪") : t("启动时自动准备");
        DepsCheckValue.Foreground = Brush(_install?.DepsOk == true ? "#4ED8AF" : "#9FD4FF");
        var tunnelReady = HostLauncher.HasCloudflared();
        TunnelCheckValue.Text = tunnelReady ? t("已找到") : t("按需安装");
        TunnelCheckValue.Foreground = tunnelReady ? Brush("#4ED8AF") : Brush(_mode == HostMode.Tunnel ? "#F6A329" : "#8A948F");
        InstallTunnelButton.Visibility = _mode == HostMode.Tunnel && !tunnelReady ? Visibility.Visible : Visibility.Collapsed;
        InstallNodeButton.Visibility = _node?.IsSupported == true ? Visibility.Collapsed : Visibility.Visible;

        var profileConflict = HasPortConflict();
        var canStart = _proxyValid && rootValid && _node?.IsSupported == true && _portValid && !_portBusy && !_adminBusy && !profileConflict && !_serverOnline && !_starting && !_operating
            && (_mode != HostMode.Tunnel || tunnelReady);
        StartButton.IsEnabled = (canStart || _serverOnline) && !_operating;
        StartButton.Visibility = _starting && !_serverOnline ? Visibility.Collapsed : Visibility.Visible;
        CancelLaunchButton.Visibility = _starting && !_serverOnline && (_wrapper?.CanCancel == true || App.PreviewDirectory is not null)
            ? Visibility.Visible : Visibility.Collapsed;
        CancelLaunchButton.IsEnabled = !_cancellingLaunch && (_wrapper?.PendingUpdate != true || _safeToCancel);
        RefreshAssetIndexButton.IsEnabled = canStart;
        SuggestPortButton.Visibility = !_serverOnline && !_starting && (_portBusy || _adminBusy || profileConflict)
            ? Visibility.Visible : Visibility.Collapsed;
        SuggestPortButton.IsEnabled = !_operating;
        StartButton.Content = _serverOnline ? t("打开游戏") : t("启动服务器");
        PortBox.IsEnabled = !_serverOnline && !_starting && !_operating;
        LocalMode.IsEnabled = !_serverOnline && !_starting && !_operating;
        LanMode.IsEnabled = !_serverOnline && !_starting && !_operating;
        TunnelMode.IsEnabled = !_serverOnline && !_starting && !_operating;
        DownloadProxyPanel.IsEnabled = !_operating && !_starting && !_checkingSelfUpdate;
        BrowseTopButton.IsEnabled = !_operating && !_cancellingLaunch;
        InstanceList.IsEnabled = InstanceBox.IsEnabled = !_operating && !_cancellingLaunch;
        NewInstanceButton.IsEnabled = !_operating && !_cancellingLaunch;
        RemoveInstanceButton.IsEnabled = !_operating && !_cancellingLaunch && _selectedId is not null;
        DeleteInstanceButton.IsEnabled = !_operating && !_serverOnline && !_starting && _selectedId is not null;
        DiscoverInstancesButton.IsEnabled = !_operating && !_cancellingLaunch;
        ImportDiscoveredButton.IsEnabled = !_cancellingLaunch && DiscoveryList.Items.Count > 0;
        InstallButton.IsEnabled = !_operating && !_cancellingLaunch && _proxyValid;
        InstallPathBox.IsEnabled = !_operating;
        InstallDynamicCheck.IsEnabled = !_operating;
        InstallFolderButton.IsEnabled = !_operating;
        StopButton.IsEnabled = !_operating && _service?.CanShutdown == true;
        RestartButton.IsEnabled = !_operating && _service?.CanRestart == true;
        OpenConsoleButton.Visibility = _serverOnline ? Visibility.Visible : Visibility.Collapsed;
        OpenConsoleButton.IsEnabled = _service?.AdminUrl is not null;
        StopButton.Visibility = _serverOnline ? Visibility.Visible : Visibility.Collapsed;
        CopyPrimaryButton.Visibility = _serverOnline ? Visibility.Visible : Visibility.Collapsed;
        AddressSection.Visibility = _serverOnline ? Visibility.Visible : Visibility.Collapsed;
        UpdateModeHint();
        UpdateLaunchProgress();
    }

    private async Task RefreshServiceAsync()
    {
        if (_refreshing || _cancellingLaunch) return;
        _refreshing = true;
        var requestedRoot = _root;
        var requestedPort = CurrentPort();
        var revision = _launchRevision;
        try
        {
            var port = CurrentPort();
            if (port is null || !InstallationLocator.IsProjectRoot(_root) || _node?.IsSupported != true)
            {
                _serverOnline = false;
                _portBusy = false;
                UpdateStatus();
                return;
            }

            var root = _root!;
            var status = await HostLauncher.StatusAsync(root, _node, port.Value);
            if (root != _root || port != CurrentPort() || revision != _launchRevision) return;
            var wasStarting = _starting;
            _service = status;
            _serverOnline = status.State == "online";
            _portBusy = status.State == "busy";
            _starting = status.State == "starting" || status.Managed && !_serverOnline;
            if (_wrapper is { } launch)
            {
                try
                {
                    if (_serverOnline || launch.Process.HasExited)
                    {
                        _failed = !_serverOnline && launch.Process.ExitCode is not (0 or 130);
                        launch.Dispose();
                        _wrapper = null;
                    }
                    else if (status.State == "stopped") _starting = true;
                }
                catch (InvalidOperationException) { launch.Dispose(); _wrapper = null; }
            }
            UpdateStatus();
            if (wasStarting && !_starting && _node is { } node)
            {
                RefreshChecks();
                HighlightShareAddress();
                try
                {
                    var installation = await HostLauncher.InspectAsync(root, node);
                    if (root == _root && port == CurrentPort() && revision == _launchRevision) _install = installation;
                }
                catch (Exception error) { AppendVisibleLog(error.Message); }
            }
        }
        catch (Exception error)
        {
            if (requestedRoot != _root || requestedPort != CurrentPort() || revision != _launchRevision) return;
            _service = null;
            _serverOnline = false;
            _portBusy = CurrentPort() is int port && HostLauncher.PortHasListener(port);
            StatusTitle.Text = t("无法确认服务状态");
            StatusDetail.Text = t("请查看日志，或点击重新检查。");
            StatusDot.Fill = Brush("#F6A329");
            StatusTitle.Foreground = StatusDot.Fill;
            if (!_visibleLog.Contains(error.Message)) AppendVisibleLog(error.Message);
        }
        finally
        {
            _refreshing = false;
            RefreshChecks();
            UpdateAddresses();
            HighlightShareAddress();
        }
    }

    private void UpdateStatus()
    {
        if (_operating) return;
        StatusDetail.Visibility = _root is null ? Visibility.Collapsed : Visibility.Visible;
        StatusDot.Visibility = StatusDetail.Visibility;
        StatusPill.Visibility = StatusDetail.Visibility;
        if (_root is null)
        {
            StatusTitle.Text = "";
            return;
        }
        if (_serverOnline)
        {
            StatusTitle.Text = t("服务器运行中");
            StatusDetail.Text = _mode == HostMode.Tunnel && _service?.Addresses.All(address => !address.Url.Contains(".trycloudflare.com", StringComparison.Ordinal)) == true
                ? t("本机服务已就绪，公网隧道尚未就绪，请查看日志。")
                : t("服务可访问，可将地址发给玩家。");
            StatusDot.Fill = Brush("#4ED8AF");
        }
        else if (_starting)
        {
            StatusTitle.Text = _cancellingLaunch ? t("正在取消启动") : t("正在启动服务器");
            StatusDetail.Visibility = Visibility.Collapsed;
            StatusDot.Fill = Brush("#F6A329");
        }
        else if (_portBusy)
        {
            StatusTitle.Text = t("端口已被占用");
            StatusDetail.Text = t("端口 {port} 已被其他程序占用；没有结束任何进程。", ("port", PortBox.Text));
            StatusDot.Fill = Brush("#F6A329");
        }
        else if (_adminBusy)
        {
            StatusTitle.Text = t("管理端口 {port} 已被占用", ("port", ((CurrentPort() ?? 3000) + 100).ToString()));
            StatusDetail.Text = t("请更换游戏端口，管理端口使用游戏端口加 100。");
            StatusDot.Fill = Brush("#F6A329");
        }
        else if (HasPortConflict())
        {
            StatusTitle.Text = t("端口配置冲突");
            StatusDetail.Text = t("游戏端口或管理端口与其他实例配置冲突，请更换端口。");
            StatusDot.Fill = Brush("#F6A329");
        }
        else if (_failed)
        {
            StatusTitle.Text = t("启动失败");
            StatusDetail.Text = t("打开「诊断」查看启动日志，修复后可重新启动。");
            StatusDot.Fill = Brush("#FF5454");
        }
        else
        {
            StatusTitle.Text = t("服务器已停止");
            StatusDetail.Text = t("选择开服方式并启动服务器。");
            StatusDot.Fill = Brush("#A2B3A9");
        }
        StatusTitle.Foreground = StatusDot.Fill;
    }

    private void UpdateAddresses()
    {
        var port = CurrentPort();
        if (port is null || _root is null)
        {
            AddressList.ItemsSource = null;
            return;
        }
        AddressList.ItemsSource = _service?.Addresses ?? [];
    }

    private void UpdateModeHint()
    {
        ModeHint.Text = _mode switch
        {
            HostMode.Local => t("本机模式只监听本机地址，适合测试。"),
            HostMode.Lan => t("局域网模式会显示同一网络可访问的地址。"),
            HostMode.Tunnel => t("公网隧道需要安装 cloudflared，并生成临时公网地址。"),
            _ => string.Empty,
        };
    }

    private async void Timer_Tick(object? sender, EventArgs e)
    {
        RefreshLogTail();
        await Task.WhenAll(RefreshServiceAsync(), RefreshInstanceNamesAsync());
    }

    private void LoadLog()
    {
        _visibleLog.Clear();
        _logPosition = 0;
        ResetLaunchProgress();
        if (_root is null) return;
        var path = HostLauncher.LogPath(_root, CurrentPort() ?? 3000);
        LogPathText.Text = path;
        try
        {
            if (!File.Exists(path)) { RenderLog(); return; }
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var reader = new StreamReader(stream, Encoding.UTF8);
            var text = reader.ReadToEnd();
            _logPosition = new FileInfo(path).Length;
            var lines = text.Split(["\r\n", "\n"], StringSplitOptions.RemoveEmptyEntries);
            var marker = Array.FindLastIndex(lines, line => line.StartsWith("[launcher] ", StringComparison.Ordinal) && line.Contains(" starting on port ", StringComparison.Ordinal));
            foreach (var line in lines.Skip(Math.Max(0, marker))) AddLogLine(line);
            RenderLog();
        }
        catch (IOException) { }
    }

    private void RefreshLogTail()
    {
        if (_root is null) return;
        var path = HostLauncher.LogPath(_root, CurrentPort() ?? 3000);
        LogPathText.Text = path;
        try
        {
            if (!File.Exists(path)) return;
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            if (stream.Length < _logPosition) _logPosition = 0;
            stream.Position = _logPosition;
            using var reader = new StreamReader(stream, Encoding.UTF8, true, 1024, leaveOpen: true);
            var added = reader.ReadToEnd();
            _logPosition = stream.Length;
            if (added.Length == 0) return;
            foreach (var line in added.Split(["\r\n", "\n"], StringSplitOptions.RemoveEmptyEntries)) AddLogLine(line);
            RenderLog();
        }
        catch (IOException) { }
    }

    private void AddLogLine(string raw)
    {
        var line = Ansi.Replace(raw, string.Empty);
        if (ReadLaunchProgress(line)) return;
        _visibleLog.Add(line);
        if (_visibleLog.Count > 240) _visibleLog.RemoveRange(0, _visibleLog.Count - 200);
    }

    private void RenderLog()
    {
        LogBox.Text = string.Join(Environment.NewLine, _visibleLog);
        LogBox.ScrollToEnd();
        UpdateAddresses();
        UpdateLaunchProgress();
    }

    private async void StartButton_Click(object sender, RoutedEventArgs e) => await StartSelectedAsync();

    private async Task StartSelectedAsync(bool refreshAssetIndex = false)
    {
        if (_starting || _operating || _cancellingLaunch) return;
        if (_serverOnline) { if (CurrentPort() is int onlinePort) OpenUrl($"http://localhost:{onlinePort}"); return; }
        if (!InstallationLocator.IsProjectRoot(_root))
        {
            ShowMessage(t("项目目录无效，请选择包含 server/index.js 的项目根目录。"));
            return;
        }
        if (_node?.IsSupported != true)
        {
            ShowMessage(t("需要 Node.js 22 或更高版本"));
            return;
        }
        var port = CurrentPort();
        if (port is null)
        {
            ShowMessage(t("端口必须是 1024–65435 之间的整数。"));
            return;
        }
        if (HostLauncher.PortHasListener(port.Value))
        {
            _portBusy = true;
            await RefreshServiceAsync();
            if (!_serverOnline) ShowMessage(t("端口 {port} 已被其他程序占用；没有结束任何进程。", ("port", port.Value.ToString())));
            return;
        }
        if (HostLauncher.PortHasListener(port.Value + 100))
        {
            RefreshChecks(); UpdateStatus();
            return;
        }

        var candidate = _profiles.FirstOrDefault(p => p.Id == _selectedId);
        if (candidate is not null && InstanceProfiles.Conflicts(candidate with { Port = port.Value }, _profiles))
        {
            ShowMessage(t("游戏端口或管理端口与其他实例配置冲突，请更换端口。"));
            return;
        }
        SavePreferences();
        _failed = false;
        _launchRevision++;
        _starting = true;
        ResetLaunchProgress();
        UpdateStatus();
        RefreshChecks();
        try
        {
            _logPosition = File.Exists(HostLauncher.LogPath(_root!, port.Value)) ? new FileInfo(HostLauncher.LogPath(_root!, port.Value)).Length : 0;
            _wrapper?.Dispose();
            _wrapper = HostLauncher.Start(_root!, _node, port.Value, _mode, CurrentDownloadProxy(), refreshAssetIndex);
            RefreshChecks();
            AppendVisibleLog($"[{DateTime.Now:HH:mm:ss}] {t("正在启动服务器")}");
            _timer.Start();
        }
        catch (Exception ex)
        {
            _starting = false;
            _failed = true;
            UpdateStatus();
            AppendVisibleLog($"[{DateTime.Now:HH:mm:ss}] {ex.Message}");
            ShowMessage(t("启动失败，请检查 Node.js 和项目文件。"));
            RefreshChecks();
        }
        await Task.Delay(150);
        RefreshLogTail();
    }

    private async void CancelLaunchButton_Click(object sender, RoutedEventArgs e)
    {
        if (!_starting || _serverOnline || _cancellingLaunch || !CancelLaunchButton.IsEnabled
            || _wrapper is not { CanCancel: true } launch) return;
        _cancellingLaunch = true;
        _launchRevision++;
        UpdateStatus();
        RefreshChecks();
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            await launch.CancelAsync(timeout.Token);
            _wrapper = null;
            launch.Dispose();
            _starting = _failed = false;
            _service = null;
            ResetLaunchProgress();
            var message = t("启动已取消，可以重新启动。");
            AppendVisibleLog($"[{DateTime.Now:HH:mm:ss}] {message}");
            ShowDashboardFeedback(message);
        }
        catch (Exception error) when (error is System.ComponentModel.Win32Exception or OperationCanceledException or InvalidOperationException)
        {
            AppendVisibleLog(error.Message);
            ShowDashboardFeedback(t("暂时无法确认启动已取消，请查看诊断。"));
        }
        finally
        {
            _cancellingLaunch = false;
            RefreshChecks();
            UpdateStatus();
            await RefreshServiceAsync();
        }
    }

    private async void StopButton_Click(object sender, RoutedEventArgs e)
    {
        if (_node?.IsSupported != true || _root is null || CurrentPort() is not int port) return;
        var answer = MessageBox.Show(this,
            t("确定停止服务器？当前玩家会断开，本局可能结束。"),
            t("停止服务器"), MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No);
        if (answer != MessageBoxResult.Yes) return;

        _operating = true;
        RefreshChecks();
        StatusTitle.Text = t("正在停止服务器");
        StatusDot.Fill = Brush("#F6A329");
        AppendVisibleLog($"[{DateTime.Now:HH:mm:ss}] {t("正在停止服务器")}");
        try
        {
            var result = await HostLauncher.StopAsync(_root, _node, port);
            foreach (var line in result.Output.Split(["\r\n", "\n"], StringSplitOptions.RemoveEmptyEntries)) AppendVisibleLog(line);
            if (result.ExitCode != 0)
                ShowMessage(t("停止失败。没有强制结束未知进程，请查看日志和管理控制台。"));
        }
        catch (Exception ex)
        {
            AppendVisibleLog(ex.Message);
            ShowMessage(t("停止失败。没有强制结束未知进程，请查看日志和管理控制台。"));
        }
        finally
        {
            _operating = false;
            await RefreshServiceAsync();
        }
    }

    private async void BrowseButton_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFolderDialog { Title = t("选择实例根目录（包含 package.json、server、scripts）"), InitialDirectory = _root ?? Environment.GetFolderPath(Environment.SpecialFolder.Desktop) };
        if (dialog.ShowDialog(this) != true) return;
        if (!InstanceDiscovery.IsInstallation(dialog.FolderName))
        {
            ShowMessage(t("项目目录无效，请选择包含 server/index.js 的项目根目录。"));
            return;
        }
        var importedRoot = Path.GetFullPath(dialog.FolderName);
        var existing = _profiles.FirstOrDefault(p => p.Root.Equals(importedRoot, StringComparison.OrdinalIgnoreCase));
        if (existing is null)
        {
            existing = new InstanceProfile(Guid.NewGuid().ToString("N"), InstanceNaming.DefaultName(importedRoot), importedRoot,
                await ImportedPortAsync(importedRoot), "local");
            _profiles.Add(existing);
        }
        try { await SelectInstanceAsync(existing); }
        catch (Exception error) { ShowMessage(error.Message); }

    }

    private async void InstallNodeButton_Click(object sender, RoutedEventArgs e)
    {
        if (!CommandExists("winget.exe"))
        {
            try { HostLauncher.Open("https://nodejs.org/zh-cn/download"); }
            catch { ShowMessage(t("未找到 winget，请从官网安装 Node.js 22 或更高版本。")); }
            return;
        }
        var answer = MessageBox.Show(this, t("将通过 winget 安装 Node.js LTS。安装程序可能显示系统权限提示。"),
            t("安装 Node.js LTS"), MessageBoxButton.YesNo, MessageBoxImage.Information, MessageBoxResult.No);
        if (answer != MessageBoxResult.Yes) return;

        InstallNodeButton.IsEnabled = false;
        AppendVisibleLog($"[{DateTime.Now:HH:mm:ss}] winget install OpenJS.NodeJS.LTS");
        try
        {
            var start = new ProcessStartInfo("winget.exe")
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            };
            foreach (var arg in new[] { "install", "--id", "OpenJS.NodeJS.LTS", "-e", "--accept-source-agreements", "--accept-package-agreements" }) start.ArgumentList.Add(arg);
            using var process = Process.Start(start) ?? throw new InvalidOperationException("Could not start winget.");
            process.OutputDataReceived += (_, args) => { if (args.Data is not null) Dispatcher.BeginInvoke(() => AppendVisibleLog(args.Data)); };
            process.ErrorDataReceived += (_, args) => { if (args.Data is not null) Dispatcher.BeginInvoke(() => AppendVisibleLog(args.Data)); };
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            await process.WaitForExitAsync();
            if (process.ExitCode != 0) AppendVisibleLog(t("Node.js 安装未完成，退出代码 {code}。", ("code", process.ExitCode.ToString())));
        }
        catch (Exception ex)
        {
            AppendVisibleLog(ex.Message);
        }
        finally
        {
            await RefreshNodeAsync();
            await RefreshServiceAsync();
            InstallNodeButton.IsEnabled = true;
        }
    }

    private void Mode_Checked(object sender, RoutedEventArgs e)
    {
        if (!_ready || sender is not RadioButton radio) return;
        _mode = radio.Tag?.ToString() switch
        {
            "local" => HostMode.Local,
            "tunnel" => HostMode.Tunnel,
            _ => HostMode.Lan,
        };
        UpdateModeHint();
        RefreshChecks();
        SavePreferences();
    }

    private void InstallTunnelButton_Click(object sender, RoutedEventArgs e)
    {
        OpenUrl("https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/");
    }

    private void PortBox_PreviewTextInput(object sender, TextCompositionEventArgs e) => e.Handled = e.Text.Any(character => !char.IsDigit(character));

    private void PortBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        if (!_ready) return;
        _service = null;
        _serverOnline = false;
        _failed = false;
        LoadLog();
        RefreshChecks();
        var port = CurrentPort() ?? 3000;
        LogPathText.Text = _root is null ? string.Empty : HostLauncher.LogPath(_root, port);
        SavePreferences();
    }

    private void OpenConsoleButton_Click(object sender, RoutedEventArgs e)
    {
        if (_service?.AdminUrl is string url) OpenUrl(url);
    }

    private void OpenAddress_Click(object sender, RoutedEventArgs e)
    {
        if ((sender as Button)?.Tag is string url) OpenUrl(url);
    }

    private void CopyPrimaryButton_Click(object sender, RoutedEventArgs e)
    {
        if (AddressList.ItemsSource is not IEnumerable<HostAddress> addresses) return;
        var address = addresses.FirstOrDefault(item => !item.Url.Contains("localhost", StringComparison.OrdinalIgnoreCase))?.Url
            ?? addresses.FirstOrDefault()?.Url;
        if (address is null) return;
        try { Clipboard.SetText(address); ShowDashboardFeedback(t("地址已复制到剪贴板。")); }
        catch { ShowMessage(t("无法访问剪贴板。")); }
    }

    private void PortBox_PreviewKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Enter && StartButton.IsEnabled) StartButton_Click(StartButton, new RoutedEventArgs());
    }

    private void Window_Closing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (App.PreviewDirectory is not null) return;
        if (_selfUpdateRestart) return;
        if (_cancellingLaunch) { e.Cancel = true; return; }
        _selfUpdateCancellation?.Cancel();
        if (_installCancellation is not null)
        {
            _installCancellation.Cancel();
            e.Cancel = true;
            return;
        }
        if (_profiles.Count == 0 && !_serverOnline && !_starting) return;
        var answer = MessageBox.Show(this, t("关闭启动器后，服务器会继续在后台运行。"),
            t("退出启动器"), MessageBoxButton.YesNo, MessageBoxImage.Information, MessageBoxResult.No);
        if (answer != MessageBoxResult.Yes) e.Cancel = true;
    }

    private async void RefreshButton_Click(object sender, RoutedEventArgs e)
    {
        RefreshButton.IsEnabled = false;
        try { await RefreshNodeAsync(); await Task.WhenAll(RefreshServiceAsync(), RefreshInstanceNamesAsync()); }
        finally { RefreshButton.IsEnabled = true; }
    }

    private async void RestartButton_Click(object sender, RoutedEventArgs e)
    {
        if (_root is null || _node is null || CurrentPort() is not int port) return;
        if (MessageBox.Show(this, t("确定重启服务？玩家会暂时断开，按现有恢复设置处理对局。"),
            t("重启服务"), MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No) != MessageBoxResult.Yes) return;
        _operating = true;
        RefreshChecks();
        StatusTitle.Text = t("正在重启服务");
        try
        {
            await HostLauncher.RestartAsync(_root, _node, port);
            AppendVisibleLog(t("重启请求已发送，正在等待服务恢复。"));
            await Task.Delay(1800);
        }
        catch (Exception error) { AppendVisibleLog(error.Message); ShowMessage(error.Message); }
        finally { _operating = false; await RefreshServiceAsync(); }
    }

    private void CopyLogButton_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            Clipboard.SetText(RedactDiagnostic($"Node: {_node?.Version ?? "missing"}; port: {CurrentPort()}; mode: {_mode}; state: {_service?.State}\n" + LogBox.Text));
            ShowDashboardFeedback(t("诊断信息已复制。分享前请确认未包含个人信息。"));
        }
        catch { ShowMessage(t("无法访问剪贴板。")); }
    }

    private void OpenLogButton_Click(object sender, RoutedEventArgs e)
    {
        if (_root is null) return;
        try { var directory = Path.Combine(_root, "logs"); Directory.CreateDirectory(directory); HostLauncher.Open(directory); }
        catch (Exception error) { ShowMessage(error.Message); }
    }

    private int? CurrentPort()
        => int.TryParse(PortBox.Text, NumberStyles.None, CultureInfo.InvariantCulture, out var port) && port is >= 1024 and <= 65435 ? port : null;

    private void SavePreferences()
    {
        if (!_ready || App.PreviewDirectory is not null) return;
        if (_selectedId is not null)
        {
            var index = _profiles.FindIndex(p => p.Id == _selectedId);
            if (index >= 0 && _root is not null && CurrentPort() is int port)
            {
                var updated = _profiles[index] with { Root = _root, Port = port, Mode = ModeName(_mode) };
                if (updated != _profiles[index]) { _profiles[index] = updated; RefreshInstanceList(); }
            }
        }
        try { InstanceProfiles.Save(new InstanceSettings(_selectedId, _profiles)); }
        catch (Exception error) { AppendVisibleLog(t("保存实例列表失败：{error}", ("error", error.Message))); }
        if (_root is not null)
            try { LauncherLocation.Register(_root); }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException) { /* Console still updates the root-directory EXE. */ }
        PreferencesStore.Save(new LauncherPreferences(_root, CurrentPort() ?? 3000, _mode switch
        {
            HostMode.Local => "local",
            HostMode.Tunnel => "tunnel",
            _ => "lan",
        }, CurrentDownloadProxy().Mode, ProxyAddressBox.Text.Trim()));
    }

    private void AppendVisibleLog(string line)
    {
        AddLogLine(line);
        RenderLog();
    }

    private void ShowMessage(string message) => MessageBox.Show(this, message, t("服主启动器"), MessageBoxButton.OK, MessageBoxImage.Information);

    private void OpenUrl(string url)
    {
        try { HostLauncher.Open(url); }
        catch { ShowMessage(t("无法打开默认浏览器。")); }
    }

    private static bool CommandExists(string command)
    {
        try
        {
            var path = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
            return path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
                .Select(directory => Path.Combine(directory.Trim('"'), command)).Any(File.Exists);
        }
        catch { return false; }
    }

    private static Brush Brush(string color) => new SolidColorBrush((Color)ColorConverter.ConvertFromString(color));

    // Review-only rendering: no processes are launched and no server/user preferences are changed.
    private async Task RenderPreviewAsync(string directory)
    {
        try
        {
            Directory.CreateDirectory(directory);
            var projectRoot = InstallationLocator.FindRoot(Environment.CurrentDirectory, AppContext.BaseDirectory);
            _text = new TextCatalog(projectRoot);
            ApplyText();
            _node = await Task.Run(NodeRuntime.Find);
            _install = new InstallStatus(true, true, true, 0);
            NodeCheckValue.Text = _node?.Version ?? t("未找到");
            InstallPathBox.Text = @"C:\Games\StrongholdProtocol\server-01";
            InstallPanel.Visibility = Visibility.Visible;
            RefreshInstanceList();
            RefreshChecks();
            await CapturePreviewAsync(directory, "first-install-demo");
            Width = 760; Height = 520;
            await CapturePreviewAsync(directory, "first-install-compact-demo");
            InstallPanel.Visibility = Visibility.Collapsed;
            Width = 1120; Height = 790;

            _root = projectRoot;
            _mode = HostMode.Lan;
            _profiles.Add(new("preview-one", "Stronghold Protocol · v0.4.1-extended.1", _root!, 19388, "lan"));
            _profiles.Add(new InstanceProfile("preview-two", t("朋友联机（演示）"), _root!, 19389, "local") { InstalledVersion = "v0.4.0-extended.4" });
            _selectedId = "preview-one";
            RootPathText.Text = @"C:\Games\StrongholdProtocol\server-01";
            LogPathText.Text = "logs/host-launcher-19388.log";
            PortBox.Text = "19388";
            RefreshInstanceList();
            RefreshChecks();
            UpdateStatus();
            await CapturePreviewAsync(directory, "offline");

            _starting = true;
            UpdateStatus();
            RefreshChecks();
            await CapturePreviewAsync(directory, "launch-waiting-demo");
            if (Environment.GetEnvironmentVariable("SP_LAUNCHER_PREVIEW_MOTION") == "1")
                await CaptureLaunchMotionAsync(directory);
            AddLogLine("[launch-stage] assets");
            AddLogLine("[files] 42/58 ok=40 skip=2 miss=0 err=0 28.4 MB 2.80 MB/s");
            UpdateStatus();
            RefreshChecks();
            await CapturePreviewAsync(directory, "launch-progress-demo");
            _cancellingLaunch = true;
            UpdateStatus();
            RefreshChecks();
            await CapturePreviewAsync(directory, "launch-cancelling-demo");
            _cancellingLaunch = false;
            _starting = false;

            _service = new DesktopStatus("online", true, "http://127.0.0.1:19488", true, true, true, 0,
                [new(t("局域网"), "http://192.0.2.1:19388"), new(t("仅本机"), "http://localhost:19388")]);
            _serverOnline = true;
            AppendVisibleLog("[preview] Synthetic server status and sample addresses.");
            UpdateStatus();
            RefreshChecks();
            HighlightShareAddress();
            await CapturePreviewAsync(directory, "online-demo");
            await CapturePreviewAsync(directory, "multi-instance-demo");
            Width = 760; Height = 520;
            await CapturePreviewAsync(directory, "compact-demo");

            _serverOnline = false; _service = null;
            HighlightShareAddress();
            RefreshChecks();
            _portBusy = true;
            SuggestPortButton.Visibility = Visibility.Visible;
            StartButton.IsEnabled = false;
            UpdateStatus();
            await CapturePreviewAsync(directory, "port-busy-demo");

            Width = 1120; Height = 790;
            _install = new InstallStatus(true, true, false, 51, 17);
            _failed = true;
            RefreshChecks();
            UpdateStatus();
            DiagnosticsTab.IsChecked = true;
            LogDrawer.IsExpanded = true;
            AppendVisibleLog("[assets] missing 51 files; manifest kept");
            await CapturePreviewAsync(directory, "diagnostics-demo");

            OverviewTab.IsChecked = true;
            SelfUpdatePanel.Visibility = Visibility.Visible;
            SelfUpdateStatus.Text = t("GitHub 更新查询已达限额，可在 {time} 后重试。", ("time", "22:08"));
            Width = 760; Height = 520;
            await CapturePreviewAsync(directory, "self-update-compact-demo");
            Width = 1120; Height = 790;
            await CapturePreviewAsync(directory, "self-update-demo");
            SelfUpdatePanel.Visibility = Visibility.Collapsed;

            if (Environment.GetEnvironmentVariable("SP_LAUNCHER_PREVIEW_MOTION") == "1")
            {
                _animatePreview = true;
                await CaptureTabMotionAsync(directory);
                _animatePreview = false;
            }

            SettingsTab.IsChecked = true;
            ProxyManual.IsChecked = true;
            ProxyAddressBox.Text = "http://127.0.0.1:7890";
            RefreshDownloadProxy();
            await CapturePreviewAsync(directory, "proxy-manual");
            Width = 620; Height = 460;
            ProxyAddressBox.Text = "invalid proxy";
            RefreshDownloadProxy();
            await CapturePreviewAsync(directory, "proxy-invalid-compact");
            ProxyDirect.IsChecked = true;
            RefreshDownloadProxy();
            await CapturePreviewAsync(directory, "proxy-direct-compact");
            File.WriteAllText(Path.Combine(directory, "preview-result.txt"), "Synthetic instances, update state, progress and addresses. No downloads or servers were started.");
        }
        catch (Exception error)
        {
            File.WriteAllText(Path.Combine(directory, "preview-error.txt"), error.ToString());
            Environment.ExitCode = 1;
        }
        finally { _serverOnline = false; _starting = false; Close(); }
    }

    private async Task CapturePreviewAsync(string directory, string name)
    {
        UpdateLayout();
        await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Render);
        await Task.Delay(150);
        UpdateLayout();
        SavePreviewFrame(directory, name, RenderPreviewFrame());
    }

    private async Task CaptureTabMotionAsync(string directory)
    {
        OverviewTab.IsChecked = true;
        await Task.Delay(320);
        var frames = new List<BitmapSource> { RenderPreviewFrame() };
        SettingsTab.IsChecked = true;
        if (OutgoingPage.Source is null || OutgoingPage.Visibility != Visibility.Visible)
            throw new InvalidOperationException("The outgoing page must stay visible while the new page enters.");
        for (var frame = 1; frame <= 10; frame++)
        {
            await Task.Delay(25);
            frames.Add(RenderPreviewFrame());
        }
        await Task.Delay(70);
        if (OutgoingPage.Source is not null || SettingsContent.Visibility != Visibility.Visible)
            throw new InvalidOperationException("The transition must release the outgoing page.");
        if (TabIndicatorOffset.HasAnimatedProperties &&
            Math.Abs(TabIndicatorOffset.X - SettingsTab.TranslatePoint(new Point(0, 0), TabRail).X) > 0.1)
            throw new InvalidOperationException("The indicator must settle under the active tab.");
        frames.Add(RenderPreviewFrame());
        DiagnosticsTab.IsChecked = true;
        OverviewTab.IsChecked = true;
        DiagnosticsTab.IsChecked = true;
        await Task.Delay(325);
        if (OutgoingPage.Source is not null || DiagnosticsContent.Visibility != Visibility.Visible
            || OverviewContent.Visibility == Visibility.Visible)
            throw new InvalidOperationException("Rapid tab changes must settle on the latest selection.");
        _animatePreview = false;
        OverviewTab.IsChecked = true;
        if (OutgoingPage.Source is not null || OverviewContent.Visibility != Visibility.Visible)
            throw new InvalidOperationException("The static path must switch immediately.");
        for (var frame = 0; frame < frames.Count; frame++)
            SavePreviewFrame(directory, $"motion-{frame:D2}", frames[frame]);
    }

    private async Task CaptureLaunchMotionAsync(string directory)
    {
        _animatePreview = true;
        UpdateLaunchSweep(restart: true);
        await Task.Delay(160);
        if (!_sweeping || LaunchActivity.Visibility != Visibility.Visible)
            throw new InvalidOperationException("Unknown startup progress must show activity while waiting.");
        var frames = new List<BitmapSource>();
        for (var frame = 0; frame < 8; frame++)
        {
            frames.Add(RenderPreviewFrame());
            await Task.Delay(100);
        }
        _cancellingLaunch = true;
        UpdateStatus();
        RefreshChecks();
        if (_sweeping || CancelLaunchButton.IsEnabled)
            throw new InvalidOperationException("Cancellation must stop the activity animation and disable duplicate input.");
        UpdateLayout();
        frames.Add(RenderPreviewFrame());
        _cancellingLaunch = false;
        _animatePreview = false;
        UpdateStatus();
        RefreshChecks();
        for (var frame = 0; frame < frames.Count; frame++)
            SavePreviewFrame(directory, $"startup-motion-{frame:D2}", frames[frame]);
    }

    private BitmapSource RenderPreviewFrame()
    {
        var surface = (FrameworkElement)Content;
        var dpi = VisualTreeHelper.GetDpi(this);
        var bitmap = new RenderTargetBitmap((int)Math.Ceiling(surface.ActualWidth * dpi.DpiScaleX),
            (int)Math.Ceiling(surface.ActualHeight * dpi.DpiScaleY), dpi.PixelsPerInchX, dpi.PixelsPerInchY, PixelFormats.Pbgra32);
        bitmap.Render(surface);
        bitmap.Freeze();
        return bitmap;
    }

    private static void SavePreviewFrame(string directory, string name, BitmapSource bitmap)
    {
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(bitmap));
        using var file = File.Create(Path.Combine(directory, name + ".png"));
        encoder.Save(file);
    }

    private static void SetDarkTitleBar()
    {
        try
        {
            var handle = new System.Windows.Interop.WindowInteropHelper(Application.Current.MainWindow).Handle;
            var value = 1;
            _ = DwmSetWindowAttribute(handle, 20, ref value, sizeof(int));
        }
        catch { }
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int valueSize);
}
