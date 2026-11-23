using System;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using BimAzimAutoCadPlugin.Core;

namespace BimAzimAutoCadPlugin.UI
{
    /// <summary>
    /// "BIM-AZIM Access" status dialog for AutoCAD — mirrors the Revit plugin's AccessWindow.
    /// Shows whether this machine is approved, pending, rejected, or hasn't requested access
    /// yet. Does not gate or block anything (see docs/LICENSING.md).
    /// </summary>
    public class AccessWindow : Window
    {
        private static readonly SolidColorBrush Bg = new SolidColorBrush(Color.FromRgb(0x1a, 0x1b, 0x1e));
        private static readonly SolidColorBrush Card = new SolidColorBrush(Color.FromRgb(0x25, 0x26, 0x2b));
        private static readonly SolidColorBrush FgLight = new SolidColorBrush(Color.FromRgb(0xc1, 0xc2, 0xc5));
        private static readonly SolidColorBrush FgDim = new SolidColorBrush(Color.FromRgb(0x90, 0x92, 0x96));
        private static readonly SolidColorBrush Accent = new SolidColorBrush(Color.FromRgb(0x0d, 0x7a, 0x73));
        private static readonly SolidColorBrush Green = new SolidColorBrush(Color.FromRgb(0x10, 0xb9, 0x81));
        private static readonly SolidColorBrush Amber = new SolidColorBrush(Color.FromRgb(0xe3, 0x79, 0x2b));
        private static readonly SolidColorBrush Red = new SolidColorBrush(Color.FromRgb(0xef, 0x44, 0x44));
        private static readonly SolidColorBrush Neutral = new SolidColorBrush(Color.FromRgb(0x37, 0x3a, 0x40));

        private readonly Border _statusCard;
        private readonly TextBlock _statusTitle;
        private readonly TextBlock _statusMessage;
        private readonly Button _requestBtn;
        private readonly Button _checkAgainBtn;
        private readonly DispatcherTimer _hourlyTimer;

        public AccessWindow()
        {
            Title = "BIM-AZIM Access";
            Width = 460;
            Height = 420;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            ResizeMode = ResizeMode.NoResize;
            Background = Bg;
            Foreground = Brushes.White;

            var root = new DockPanel();
            var stack = new StackPanel { Margin = new Thickness(28, 28, 28, 16) };

            stack.Children.Add(new TextBlock { Text = "🔒 BIM-AZIM Access", FontSize = 22, FontWeight = FontWeights.Bold, Foreground = FgLight, Margin = new Thickness(0, 0, 0, 4) });
            stack.Children.Add(new TextBlock
            {
                Text = "BIM-AZIM works only on computers the administrator has approved.",
                FontSize = 12, Foreground = FgDim, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 20),
            });

            _statusTitle = new TextBlock { FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = Brushes.White };
            _statusMessage = new TextBlock { FontSize = 12, Foreground = FgDim, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 4, 0, 0) };
            var statusStack = new StackPanel();
            statusStack.Children.Add(_statusTitle);
            statusStack.Children.Add(_statusMessage);

            _statusCard = new Border { Background = Card, BorderThickness = new Thickness(4, 0, 0, 0), BorderBrush = Neutral, Padding = new Thickness(16, 14, 16, 14), Margin = new Thickness(0, 0, 0, 20), Child = statusStack };
            stack.Children.Add(_statusCard);

            _requestBtn = new Button
            {
                Content = "📧 Request Access", Background = Accent, Foreground = Brushes.White, BorderThickness = new Thickness(0),
                Padding = new Thickness(16, 9, 16, 9), FontSize = 13, HorizontalAlignment = HorizontalAlignment.Left, Visibility = Visibility.Collapsed,
            };
            _requestBtn.Click += (s, e) => { new RequestAccessWindow().ShowDialog(); _ = RefreshAsync(); };
            stack.Children.Add(_requestBtn);

            DockPanel.SetDock(stack, Dock.Top);
            root.Children.Add(stack);

            var footer = new TextBlock
            {
                FontSize = 10.5, Foreground = FgDim, FontFamily = new FontFamily("Consolas"),
                Margin = new Thickness(28, 0, 28, 12),
                Text = $"Computer: {LicenseService.GetMachineName()}   ID: {LicenseService.GetMachineId()}",
            };
            DockPanel.SetDock(footer, Dock.Bottom);
            root.Children.Add(footer);

            var btnPanel = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(28, 0, 28, 16) };
            var closeBtn = new Button { Content = "Close", Background = Neutral, Foreground = Brushes.White, BorderThickness = new Thickness(0), Padding = new Thickness(16, 9, 16, 9), FontSize = 13 };
            closeBtn.Click += (s, e) => Close();
            btnPanel.Children.Add(closeBtn);

            _checkAgainBtn = new Button { Content = "🔄 Check again", Background = Accent, Foreground = Brushes.White, BorderThickness = new Thickness(0), Padding = new Thickness(16, 9, 16, 9), FontSize = 13, Margin = new Thickness(10, 0, 0, 0) };
            _checkAgainBtn.Click += async (s, e) => await RefreshAsync();
            btnPanel.Children.Add(_checkAgainBtn);

            DockPanel.SetDock(btnPanel, Dock.Bottom);
            root.Children.Add(btnPanel);
            Content = root;

            SetChecking();
            Loaded += async (s, e) => await RefreshAsync();

            _hourlyTimer = new DispatcherTimer { Interval = TimeSpan.FromHours(1) };
            _hourlyTimer.Tick += async (s, e) => await RefreshAsync();
            _hourlyTimer.Start();
            Closed += (s, e) => _hourlyTimer.Stop();
        }

        private void SetChecking()
        {
            _statusCard.BorderBrush = Neutral;
            _statusTitle.Text = "Checking…";
            _statusMessage.Text = "Looking up this machine's access status.";
            _requestBtn.Visibility = Visibility.Collapsed;
        }

        private async Task RefreshAsync()
        {
            _checkAgainBtn.IsEnabled = false;
            SetChecking();

            AccessStatus status;
            try { status = await LicenseService.CheckAccessAsync(); }
            catch (Exception ex) { status = new AccessStatus { State = AccessState.CheckFailed, Detail = ex.Message }; }

            Apply(status);
            _checkAgainBtn.IsEnabled = true;
        }

        private void Apply(AccessStatus status)
        {
            switch (status.State)
            {
                case AccessState.Approved:
                    _statusCard.BorderBrush = Green;
                    _statusTitle.Text = "✅ Access approved";
                    _statusMessage.Text = $"Approved for {status.Username ?? LicenseService.GetDeviceUsername()}. BIM-AZIM checks again every hour.";
                    _requestBtn.Visibility = Visibility.Collapsed;
                    break;
                case AccessState.Pending:
                    _statusCard.BorderBrush = Amber;
                    _statusTitle.Text = "⏳ Access pending";
                    _statusMessage.Text = "Your request is waiting for admin approval. BIM-AZIM checks again every hour.";
                    _requestBtn.Visibility = Visibility.Collapsed;
                    break;
                case AccessState.Rejected:
                    _statusCard.BorderBrush = Red;
                    _statusTitle.Text = "❌ Access denied";
                    _statusMessage.Text = "Contact the admin if you believe this is a mistake.";
                    _requestBtn.Visibility = Visibility.Collapsed;
                    break;
                case AccessState.NotRequested:
                    _statusCard.BorderBrush = Neutral;
                    _statusTitle.Text = "No request on file";
                    _statusMessage.Text = "This computer hasn't requested access yet.";
                    _requestBtn.Visibility = Visibility.Visible;
                    break;
                default:
                    _statusCard.BorderBrush = Amber;
                    _statusTitle.Text = "⚠️ Couldn't check access right now";
                    _statusMessage.Text = string.IsNullOrEmpty(status.Detail) ? "Check your internet connection and try again." : status.Detail;
                    _requestBtn.Visibility = Visibility.Collapsed;
                    break;
            }
        }
    }
}
