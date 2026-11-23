using System;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using BimAzimPlugin.Core;
using BimAzimPlugin.UI.Themes;

namespace BimAzimPlugin.UI
{
    /// <summary>
    /// "BIM-AZIM Access" status dialog — shows whether this machine is approved, pending,
    /// rejected, or hasn't requested access yet, per the request Sheet behind
    /// LicenseService.CheckAccessAsync(). Re-checks on open and on "Check again"; does not gate
    /// or block anything itself — see "Why this doesn't block anything" in docs/LICENSING.md.
    /// </summary>
    public class AccessWindow : Window
    {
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
            DarkTheme.Apply(this);

            var root = new DockPanel();

            var stack = new StackPanel { Margin = new Thickness(28, 28, 28, 16) };

            stack.Children.Add(new TextBlock
            {
                Text = "🔒 BIM-AZIM Access",
                FontSize = 22,
                FontWeight = FontWeights.Bold,
                Foreground = DarkTheme.FgLight,
                Margin = new Thickness(0, 0, 0, 4)
            });

            stack.Children.Add(new TextBlock
            {
                Text = "BIM-AZIM works only on computers the administrator has approved.",
                FontSize = 12,
                Foreground = DarkTheme.FgDim,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 0, 20)
            });

            _statusTitle = new TextBlock { FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = DarkTheme.FgWhite };
            _statusMessage = new TextBlock
            {
                FontSize = 12, Foreground = DarkTheme.FgDim, TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 4, 0, 0),
            };
            var statusStack = new StackPanel();
            statusStack.Children.Add(_statusTitle);
            statusStack.Children.Add(_statusMessage);

            _statusCard = new Border
            {
                Background = DarkTheme.BgCard,
                BorderThickness = new Thickness(4, 0, 0, 0),
                BorderBrush = DarkTheme.BorderDim,
                Padding = new Thickness(16, 14, 16, 14),
                Margin = new Thickness(0, 0, 0, 20),
                Child = statusStack,
            };
            stack.Children.Add(_statusCard);

            _requestBtn = DarkTheme.MakePrimaryButton("📧 Request Access");
            _requestBtn.HorizontalAlignment = HorizontalAlignment.Left;
            _requestBtn.Visibility = Visibility.Collapsed;
            _requestBtn.Click += (s, e) =>
            {
                var window = new ActivationWindow();
                window.ShowDialog();
                _ = RefreshAsync();
            };
            stack.Children.Add(_requestBtn);

            DockPanel.SetDock(stack, Dock.Top);
            root.Children.Add(stack);

            var footer = new TextBlock
            {
                FontSize = 10.5,
                Foreground = DarkTheme.FgDim,
                FontFamily = new FontFamily("Consolas"),
                Margin = new Thickness(28, 0, 28, 12),
                Text = $"Computer: {LicenseService.GetMachineName()}   ID: {LicenseService.GetMachineId()}",
            };
            DockPanel.SetDock(footer, Dock.Bottom);
            root.Children.Add(footer);

            var btnPanel = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Right,
                Margin = new Thickness(28, 0, 28, 16),
            };
            var closeBtn = DarkTheme.MakeCancelButton();
            closeBtn.Content = "Close";
            closeBtn.Click += (s, e) => Close();
            btnPanel.Children.Add(closeBtn);

            _checkAgainBtn = DarkTheme.MakePrimaryButton("🔄 Check again");
            _checkAgainBtn.Margin = new Thickness(10, 0, 0, 0);
            _checkAgainBtn.Click += async (s, e) => await RefreshAsync();
            btnPanel.Children.Add(_checkAgainBtn);

            DockPanel.SetDock(btnPanel, Dock.Bottom);
            root.Children.Add(btnPanel);

            Content = root;

            SetChecking();
            Loaded += async (s, e) => await RefreshAsync();

            // Re-check automatically while the dialog stays open, matching its own copy
            // ("checks again every hour") — a self-contained timer, not an app-wide service.
            _hourlyTimer = new DispatcherTimer { Interval = TimeSpan.FromHours(1) };
            _hourlyTimer.Tick += async (s, e) => await RefreshAsync();
            _hourlyTimer.Start();
            Closed += (s, e) => _hourlyTimer.Stop();
        }

        private void SetChecking()
        {
            _statusCard.BorderBrush = DarkTheme.BorderDim;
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
            catch (Exception ex)
            {
                status = new AccessStatus { State = AccessState.CheckFailed, Detail = ex.Message };
            }

            ApplyStatus(status);
            _checkAgainBtn.IsEnabled = true;
        }

        private void ApplyStatus(AccessStatus status)
        {
            switch (status.State)
            {
                case AccessState.Approved:
                    _statusCard.BorderBrush = new SolidColorBrush(DarkTheme.BrandGreen);
                    _statusTitle.Text = "✅ Access approved";
                    _statusMessage.Text = $"Approved for {status.Username ?? LicenseService.GetDeviceUsername()}. BIM-AZIM checks again every hour.";
                    _requestBtn.Visibility = Visibility.Collapsed;
                    break;
                case AccessState.Pending:
                    _statusCard.BorderBrush = new SolidColorBrush(DarkTheme.BrandAmber);
                    _statusTitle.Text = "⏳ Access pending";
                    _statusMessage.Text = "Your request is waiting for admin approval. BIM-AZIM checks again every hour.";
                    _requestBtn.Visibility = Visibility.Collapsed;
                    break;
                case AccessState.Rejected:
                    _statusCard.BorderBrush = new SolidColorBrush(DarkTheme.BrandRed);
                    _statusTitle.Text = "❌ Access denied";
                    _statusMessage.Text = "Contact the admin if you believe this is a mistake.";
                    _requestBtn.Visibility = Visibility.Collapsed;
                    break;
                case AccessState.NotRequested:
                    _statusCard.BorderBrush = DarkTheme.BorderDim;
                    _statusTitle.Text = "No request on file";
                    _statusMessage.Text = "This computer hasn't requested access yet.";
                    _requestBtn.Visibility = Visibility.Visible;
                    break;
                case AccessState.CheckFailed:
                default:
                    _statusCard.BorderBrush = new SolidColorBrush(DarkTheme.BrandAmber);
                    _statusTitle.Text = "⚠️ Couldn't check access right now";
                    _statusMessage.Text = string.IsNullOrEmpty(status.Detail)
                        ? "Check your internet connection and try again."
                        : status.Detail;
                    _requestBtn.Visibility = Visibility.Collapsed;
                    break;
            }
        }
    }
}
