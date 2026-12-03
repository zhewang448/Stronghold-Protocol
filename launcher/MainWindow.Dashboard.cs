using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using StrongholdProtocolLauncher.Services;

namespace StrongholdProtocolLauncher;

public partial class MainWindow
{
    private static readonly Regex AssetTransfer = new(
        @"^\[(?:files|fonts|spine|spine pages)\] (\d+)/(\d+) ok=\d+ skip=\d+ miss=\d+ err=\d+ ([\d.]+) MB ([\d.]+) MB/s$");
    private readonly DispatcherTimer _feedbackTimer = new() { Interval = TimeSpan.FromSeconds(4) };
    private string _launchStage = "prepare";
    private Match? _assetTransfer;
    private bool? _compact;
    private string? _presentedShareAddress;
    private string? _presentedLaunchStage;
    private int _activeView;
    private int _pageTransition;
    private bool _animatePreview;
    private bool _safeToCancel;
    private bool _sweeping;
    private bool _assetsStageSeen;

    private void InitializeDashboard()
    {
        _feedbackTimer.Tick += (_, _) => ResetDashboardFeedback();
        SizeChanged += (_, _) => { AdaptDashboard(); ResetPageTransition(); };
        TabRail.LayoutUpdated += (_, _) => PositionTabIndicator();
        LaunchActivity.SizeChanged += (_, _) => UpdateLaunchSweep(restart: true);
        StateChanged += (_, _) => UpdateLaunchSweep();
        SystemParameters.StaticPropertyChanged += MotionPreferenceChanged;
        Closed += (_, _) =>
        {
            _feedbackTimer.Stop();
            _timer.Stop();
            SystemParameters.StaticPropertyChanged -= MotionPreferenceChanged;
            _wrapper?.Dispose();
            foreach (var launch in _backgroundLaunches.Values) launch.Dispose();
        };
    }

    private void MotionPreferenceChanged(object? sender, System.ComponentModel.PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(SystemParameters.ClientAreaAnimation))
            Dispatcher.InvokeAsync(() => UpdateLaunchSweep());
    }

    private void AdaptDashboard()
    {
        var compact = ActualWidth < 960 || _profiles.Count == 0;
        InstanceBox.Visibility = compact && _profiles.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        if (_compact == compact) return;
        _compact = compact;
        RailColumn.Width = new GridLength(compact ? 0 : 218);
        Grid.SetColumnSpan(InstanceRail, compact ? 2 : 1);
        Grid.SetRowSpan(InstanceRail, compact ? 1 : 2);
        Grid.SetColumn(WorkArea, compact ? 0 : 1);
        Grid.SetColumnSpan(WorkArea, compact ? 2 : 1);
        Grid.SetRow(WorkArea, compact ? 1 : 0);
        Grid.SetRowSpan(WorkArea, compact ? 1 : 2);
        InstanceRail.Margin = compact ? new Thickness(0, 0, 0, 10) : new Thickness(0, 0, 14, 0);
        InstanceList.Visibility = compact ? Visibility.Collapsed : Visibility.Visible;
        InstancesLabel.Visibility = compact ? Visibility.Collapsed : Visibility.Visible;
        InstanceCommands.Margin = compact ? new Thickness(0, 4, 0, -5) : new Thickness(0, 10, 0, -5);
        InstanceRail.Padding = compact ? new Thickness(9, 7, 9, 7) : new Thickness(12);
        InstanceHero.Padding = compact ? new Thickness(13, 9, 13, 9) : new Thickness(18, 14, 18, 14);
    }

    private void LauncherView_Changed(object sender, RoutedEventArgs e)
    {
        if (OverviewContent is null || SettingsContent is null || DiagnosticsContent is null) return;
        var next = sender == SettingsTab ? 1 : sender == DiagnosticsTab ? 2 : 0;
        var direction = Math.Sign(next - _activeView);
        ResetPageTransition();
        var previous = direction != 0 && AnimateDashboard ? CapturePage() : null;
        _activeView = next;
        OverviewContent.Visibility = next == 0 ? Visibility.Visible : Visibility.Collapsed;
        SettingsContent.Visibility = next == 1 ? Visibility.Visible : Visibility.Collapsed;
        DiagnosticsContent.Visibility = next == 2 ? Visibility.Visible : Visibility.Collapsed;
        WorkScroll.ScrollToTop();
        PositionTabIndicator();
        if (previous is null) return;

        var revision = _pageTransition;
        var distance = Math.Clamp(WorkScroll.ActualWidth * 0.10, 20, 76) * direction;
        OutgoingPage.Source = previous;
        OutgoingPage.Visibility = Visibility.Visible;
        WorkScroll.RenderTransform = new TranslateTransform();
        OutgoingPage.RenderTransform = new TranslateTransform();
        Move(WorkScroll, distance, 0, 285);
        WorkScroll.BeginAnimation(OpacityProperty, Ease(0.28, 1, 285));
        ((TranslateTransform)OutgoingPage.RenderTransform).BeginAnimation(TranslateTransform.XProperty, Ease(0, -distance, 240));
        var fade = Ease(1, 0, 240);
        fade.Completed += (_, _) =>
        {
            if (revision != _pageTransition) return;
            OutgoingPage.Visibility = Visibility.Collapsed;
            OutgoingPage.Source = null;
        };
        OutgoingPage.BeginAnimation(OpacityProperty, fade);
    }

    private RenderTargetBitmap? CapturePage()
    {
        var width = WorkScroll.ActualWidth;
        var height = WorkScroll.ActualHeight;
        if (width < 1 || height < 1) return null;
        var dpi = VisualTreeHelper.GetDpi(WorkScroll);
        var bitmap = new RenderTargetBitmap((int)Math.Ceiling(width * dpi.DpiScaleX),
            (int)Math.Ceiling(height * dpi.DpiScaleY), dpi.PixelsPerInchX, dpi.PixelsPerInchY, PixelFormats.Pbgra32);
        bitmap.Render(WorkScroll);
        bitmap.Freeze();
        return bitmap;
    }

    private void ResetPageTransition()
    {
        if (OutgoingPage is null) return;
        _pageTransition++;
        OutgoingPage.Visibility = Visibility.Collapsed;
        OutgoingPage.Source = null;
        OutgoingPage.BeginAnimation(OpacityProperty, null);
        WorkScroll.BeginAnimation(OpacityProperty, null);
        WorkScroll.RenderTransform = Transform.Identity;
    }

    private void PositionTabIndicator()
    {
        var tab = _activeView == 1 ? SettingsTab : _activeView == 2 ? DiagnosticsTab : OverviewTab;
        if (tab.ActualWidth <= 0 || !tab.IsArrangeValid) return;
        var x = tab.TranslatePoint(new Point(0, 0), TabRail).X;
        var width = tab.ActualWidth;
        var target = (double)TabIndicatorOffset.GetAnimationBaseValue(TranslateTransform.XProperty);
        if (Math.Abs(target - x) < 0.1 && Math.Abs(TabIndicator.Width - width) < 0.1) return;
        var previousX = TabIndicatorOffset.X;
        var previousWidth = TabIndicator.Width * TabIndicatorScale.ScaleX;
        TabIndicatorOffset.BeginAnimation(TranslateTransform.XProperty, null);
        TabIndicatorScale.BeginAnimation(ScaleTransform.ScaleXProperty, null);
        TabIndicatorOffset.X = x;
        TabIndicator.Width = width;
        TabIndicatorScale.ScaleX = 1;
        if (!AnimateDashboard || previousWidth < 1) return;
        TabIndicatorOffset.BeginAnimation(TranslateTransform.XProperty, Ease(previousX, x, 245));
        TabIndicatorScale.BeginAnimation(ScaleTransform.ScaleXProperty, Ease(previousWidth / width, 1, 245));
    }

    private static void Move(FrameworkElement element, double x, double y, int milliseconds, int delay = 0)
    {
        if (element.RenderTransform is not TranslateTransform transform)
        {
            transform = new TranslateTransform();
            element.RenderTransform = transform;
        }
        var horizontal = Ease(x, 0, milliseconds);
        var vertical = Ease(y, 0, milliseconds);
        horizontal.BeginTime = vertical.BeginTime = TimeSpan.FromMilliseconds(delay);
        transform.BeginAnimation(TranslateTransform.XProperty, horizontal);
        transform.BeginAnimation(TranslateTransform.YProperty, vertical);
    }

    private void PlayEntrance()
    {
        if (!AnimateDashboard) return;
        Appear(LauncherHeader, 0, 10, 285);
        Appear(InstanceRail, -16, 0, 390, 45);
        Appear(InstanceHero, 0, 21, 455, 80);
        Appear(TabRail, 0, 10, 365, 130);
        Appear(WorkScroll, 0, 20, 475, 140);
    }

    private void AnimateInstanceChange(int direction)
    {
        if (!AnimateDashboard) return;
        Appear(InstanceIdentity, 12 * direction, 0, 255);
        Appear(InstanceDetails, 8 * direction, 0, 265);
        Appear(InstanceActions, 0, 6, 225, 35);
    }

    private static void Appear(FrameworkElement element, double x, double y, int milliseconds, int delay = 0)
    {
        var animation = Ease(0.48, 1, milliseconds);
        animation.BeginTime = TimeSpan.FromMilliseconds(delay);
        element.BeginAnimation(OpacityProperty, animation);
        Move(element, x, y, milliseconds, delay);
    }

    private void Reveal(FrameworkElement element, bool scrollTo = false)
    {
        if (scrollTo) Dispatcher.BeginInvoke(() => element.BringIntoView(), DispatcherPriority.Loaded);
        if (AnimateDashboard) Appear(element, 0, 6, 225);
    }

    private bool AnimateDashboard => WindowState != WindowState.Minimized &&
        (_animatePreview || App.PreviewDirectory is null && SystemParameters.ClientAreaAnimation);

    private static DoubleAnimation Ease(double from, double to, int milliseconds)
        => new(from, to, TimeSpan.FromMilliseconds(milliseconds))
        {
            EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            FillBehavior = FillBehavior.Stop,
        };

    private void LogDrawer_Expanded(object sender, RoutedEventArgs e) => Reveal(LogBox, scrollTo: true);

    private void ShowDashboardFeedback(string message)
    {
        DashboardFeedback.Text = message;
        DashboardFeedback.Visibility = Visibility.Visible;
        Reveal(DashboardFeedback);
        _feedbackTimer.Stop();
        _feedbackTimer.Start();
    }

    private void ResetDashboardFeedback()
    {
        _feedbackTimer.Stop();
        DashboardFeedback.Visibility = Visibility.Collapsed;
    }

    private bool HasPortConflict()
    {
        if (CurrentPort() is not int port || _profiles.FirstOrDefault(profile => profile.Id == _selectedId) is not { } selected) return false;
        return InstanceProfiles.Conflicts(selected with { Port = port }, _profiles);
    }

    private void SuggestPortButton_Click(object sender, RoutedEventArgs e)
    {
        if (_serverOnline || _starting || _operating) return;
        try
        {
            var suggested = InstanceProfiles.AvailablePort(_profiles, HostLauncher.PortHasListener);
            PortBox.Text = suggested.ToString(CultureInfo.InvariantCulture);
            ShowDashboardFeedback(t("已选择端口 {port}，管理端口为 {admin}。",
                ("port", PortBox.Text), ("admin", (suggested + 100).ToString(CultureInfo.InvariantCulture))));
            OverviewTab.IsChecked = true;
            UpdateStatus();
        }
        catch (IOException error) { ShowMessage(error.Message); }
    }

    private string? AssetReportPath => _root is null ? null : Path.Combine(_root, ".cache", "assets-report.json");

    private void AssetReportButton_Click(object sender, RoutedEventArgs e)
    {
        if (AssetReportPath is { } path && File.Exists(path)) OpenUrl(path);
    }

    private async void RefreshAssetIndexButton_Click(object sender, RoutedEventArgs e)
    {
        if (!StartButton.IsEnabled || _serverOnline || (_install?.StaleModelCount ?? 0) == 0) return;
        OverviewTab.IsChecked = true;
        await StartSelectedAsync(refreshAssetIndex: true);
    }

    private void ResetLaunchProgress()
    {
        _launchStage = "prepare";
        _safeToCancel = false;
        _assetsStageSeen = false;
        _assetTransfer = null;
        _presentedShareAddress = null;
        _presentedLaunchStage = null;
        ReadySignal.BeginAnimation(OpacityProperty, null);
        ReadySignalScale.BeginAnimation(ScaleTransform.ScaleXProperty, null);
        ReadySignal.Opacity = 0;
        UpdateLaunchProgress();
    }

    private bool ReadLaunchProgress(string line)
    {
        const string marker = "[launch-stage] ";
        if (line.StartsWith(marker, StringComparison.Ordinal))
        {
            _launchStage = line[marker.Length..];
            if (_launchStage is "setup" or "deps" or "assets" or "local" or "server") _safeToCancel = true;
            if (_launchStage == "assets") _assetsStageSeen = true;
            _assetTransfer = null;
            return true;
        }
        if (_launchStage == "assets" && AssetTransfer.Match(line) is { Success: true } transfer)
            _assetTransfer = transfer;
        return false;
    }

    private void UpdateLaunchProgress()
    {
        LaunchProgressPanel.Visibility = _starting && !_serverOnline ? Visibility.Visible : Visibility.Collapsed;
        if (LaunchProgressPanel.Visibility != Visibility.Visible)
        {
            UpdateLaunchSweep();
            return;
        }
        CancelLaunchButton.IsEnabled = !_cancellingLaunch && (_wrapper?.PendingUpdate != true || _safeToCancel);
        var step = _launchStage == "server" ? 2 : _assetsStageSeen ? 1 : 0;
        SetLaunchStep(PrepareStep, PrepareStepText, 0, step);
        SetLaunchStep(AssetsStep, AssetsStepText, 1, step);
        SetLaunchStep(ServerStep, ServerStepText, 2, step);
        LaunchPhaseTrack.Text = _cancellingLaunch ? t("正在结束本次启动进程…")
            : _wrapper?.PendingUpdate == true && !_safeToCancel ? t("正在校验已解压的更新包，校验后可取消启动。")
            : _launchStage switch
        {
            "deps" => t("正在准备依赖和前端库"),
            "assets" => t("正在补全美术与音频素材"),
            "local" => t("正在检查配置和本地素材"),
            "server" => t("正在等待服务器就绪"),
            _ => t("正在检查启动环境"),
        };
        var changed = _presentedLaunchStage != _launchStage;
        if (changed)
        {
            Reveal(LaunchPhaseTrack);
            Reveal(step == 0 ? PrepareStep : step == 1 ? AssetsStep : ServerStep);
        }
        _presentedLaunchStage = _launchStage;
        var match = _assetTransfer;
        if (match is null || !int.TryParse(match.Groups[2].Value, out var maximum) || maximum <= 0
            || !int.TryParse(match.Groups[1].Value, out var next) || next < 0 || next > maximum)
        {
            LaunchProgress.Visibility = LaunchTransferText.Visibility = Visibility.Collapsed;
            LaunchActivity.Visibility = Visibility.Visible;
            UpdateLaunchSweep();
            return;
        }
        LaunchActivity.Visibility = Visibility.Collapsed;
        UpdateLaunchSweep();
        LaunchProgress.Visibility = LaunchTransferText.Visibility = Visibility.Visible;
        if (LaunchProgress.Maximum != maximum || (double)LaunchProgress.GetAnimationBaseValue(ProgressBar.ValueProperty) != next)
        {
            var previous = changed || LaunchProgress.Maximum != maximum ? next : LaunchProgress.Value;
            LaunchProgress.BeginAnimation(ProgressBar.ValueProperty, null);
            LaunchProgress.Maximum = maximum;
            LaunchProgress.Value = next;
            if (AnimateDashboard && next > previous) LaunchProgress.BeginAnimation(ProgressBar.ValueProperty, Ease(previous, next, 175));
        }
        LaunchTransferText.Text = t("已处理 {done}/{total} 项 · 本批下载 {size} MB · {speed} MB/s",
            ("done", match.Groups[1].Value), ("total", match.Groups[2].Value), ("size", match.Groups[3].Value), ("speed", match.Groups[4].Value));
    }

    private void SetLaunchStep(Border frame, TextBlock label, int index, int active)
    {
        var current = index == active && !_cancellingLaunch;
        frame.Background = Brush(current ? "#21453A" : "#1B2823");
        label.Foreground = current ? Brush("#BCFFE9") : (Brush)FindResource("TextLo");
        label.FontWeight = current ? FontWeights.SemiBold : FontWeights.Normal;
    }

    private void UpdateLaunchSweep(bool restart = false)
    {
        var animate = _starting && !_serverOnline && !_cancellingLaunch && LaunchActivity.Visibility == Visibility.Visible
            && LaunchActivity.ActualWidth > 1 && AnimateDashboard;
        if (_sweeping == animate && !restart) return;
        _sweeping = animate;
        LaunchSweepOffset.BeginAnimation(TranslateTransform.XProperty, null);
        LaunchSweep.Visibility = animate ? Visibility.Visible : Visibility.Hidden;
        if (!animate) return;
        LaunchSweepOffset.BeginAnimation(TranslateTransform.XProperty,
            new DoubleAnimation(-LaunchSweep.Width, LaunchActivity.ActualWidth, TimeSpan.FromMilliseconds(1180))
            { RepeatBehavior = RepeatBehavior.Forever });
    }

    private void HighlightShareAddress()
    {
        if (!_serverOnline)
        {
            _presentedShareAddress = null;
            return;
        }
        var address = _service?.Addresses.FirstOrDefault(item => item.Label == "公网隧道")?.Url
            ?? _service?.Addresses.FirstOrDefault(item => item.Label != "本机")?.Url
            ?? _service?.Addresses.FirstOrDefault()?.Url;
        if (address == _presentedShareAddress) return;
        _presentedShareAddress = address;
        if (address is null || !AnimateDashboard) return;
        ReadySignalScale.BeginAnimation(ScaleTransform.ScaleXProperty, Ease(0.12, 1, 420));
        var signal = new DoubleAnimationUsingKeyFrames { FillBehavior = FillBehavior.Stop };
        signal.KeyFrames.Add(new LinearDoubleKeyFrame(0, TimeSpan.Zero));
        signal.KeyFrames.Add(new LinearDoubleKeyFrame(1, TimeSpan.FromMilliseconds(100)));
        signal.KeyFrames.Add(new EasingDoubleKeyFrame(0, TimeSpan.FromMilliseconds(690), new CubicEase { EasingMode = EasingMode.EaseIn }));
        ReadySignal.BeginAnimation(OpacityProperty, signal);
        Reveal(CopyPrimaryButton);
    }

    private static string RedactDiagnostic(string log)
    {
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (!string.IsNullOrEmpty(home)) log = log.Replace(home, "%USERPROFILE%", StringComparison.OrdinalIgnoreCase);
        log = Regex.Replace(log, @"([?&](?:key|token|secret|room|access_token|password)=)[^\s&#)]+", "$1[redacted]", RegexOptions.IgnoreCase);
        log = Regex.Replace(log, @"(?im)(\b(?:authorization|x-admin-token)\s*[:=]\s*)[^\r\n]+", "$1[redacted]");
        return Regex.Replace(log, @"(?i)(https?://)[^/\s@]+@", "$1[redacted]@");
    }
}
