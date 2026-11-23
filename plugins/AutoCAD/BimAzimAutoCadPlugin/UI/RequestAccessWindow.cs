using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using BimAzimAutoCadPlugin.Core;

namespace BimAzimAutoCadPlugin.UI
{
    /// <summary>
    /// "Request a License" dialog for the AutoCAD ribbon — same shape as the Revit/Navisworks
    /// request dialogs, inline-styled since the AutoCAD plugin has no shared theme class yet.
    /// </summary>
    public class RequestAccessWindow : Window
    {
        private static readonly SolidColorBrush Bg = new SolidColorBrush(Color.FromRgb(0x1a, 0x1b, 0x1e));
        private static readonly SolidColorBrush FgLight = new SolidColorBrush(Color.FromRgb(0xc1, 0xc2, 0xc5));
        private static readonly SolidColorBrush FgDim = new SolidColorBrush(Color.FromRgb(0x90, 0x92, 0x96));
        private static readonly SolidColorBrush Accent = new SolidColorBrush(Color.FromRgb(0x0d, 0x7a, 0x73));

        private readonly TextBox _usernameBox;
        private readonly TextBox _emailBox;
        private readonly TextBlock _statusLabel;
        private readonly Button _sendBtn;

        public RequestAccessWindow()
        {
            Title = "Request a BIM-AZIM License";
            Width = 460;
            Height = 380;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            ResizeMode = ResizeMode.NoResize;
            Background = Bg;
            Foreground = Brushes.White;

            var stack = new StackPanel { Margin = new Thickness(28) };
            stack.Children.Add(new TextBlock { Text = "🔑 Request a License", FontSize = 22, FontWeight = FontWeights.Bold, Foreground = FgLight, Margin = new Thickness(0, 0, 0, 16) });
            stack.Children.Add(new TextBlock
            {
                Text = "Submit your username and email to request a license. The admin is notified automatically and will accept or reject your request by email.",
                FontSize = 12, Foreground = FgDim, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 20)
            });

            stack.Children.Add(new TextBlock { Text = "Username", FontSize = 12, Foreground = FgLight, Margin = new Thickness(0, 0, 0, 4) });
            _usernameBox = MakeBox(LicenseService.GetDeviceUsername());
            stack.Children.Add(_usernameBox);

            stack.Children.Add(new TextBlock { Text = "Email", FontSize = 12, Foreground = FgLight, Margin = new Thickness(0, 12, 0, 4) });
            _emailBox = MakeBox("");
            _emailBox.KeyDown += (s, e) => { if (e.Key == Key.Enter) OnSend(s, e); };
            stack.Children.Add(_emailBox);

            _statusLabel = new TextBlock { FontSize = 11, Foreground = FgDim, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 12, 0, 16) };
            stack.Children.Add(_statusLabel);

            var btnPanel = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            var closeBtn = MakeButton("Close", new SolidColorBrush(Color.FromRgb(0x37, 0x3a, 0x40)));
            closeBtn.Click += (s, e) => Close();
            btnPanel.Children.Add(closeBtn);

            _sendBtn = MakeButton("📧 Send Request", Accent);
            _sendBtn.Margin = new Thickness(10, 0, 0, 0);
            _sendBtn.Click += OnSend;
            btnPanel.Children.Add(_sendBtn);

            stack.Children.Add(btnPanel);
            Content = stack;
        }

        private static TextBox MakeBox(string text) => new TextBox
        {
            Text = text,
            Background = new SolidColorBrush(Color.FromRgb(0x1f, 0x20, 0x24)),
            Foreground = Brushes.White,
            BorderBrush = new SolidColorBrush(Color.FromRgb(0x37, 0x3a, 0x40)),
            BorderThickness = new Thickness(1),
            Padding = new Thickness(8, 6, 8, 6),
            FontSize = 13,
        };

        private static Button MakeButton(string text, Brush background) => new Button
        {
            Content = text,
            Background = background,
            Foreground = Brushes.White,
            BorderThickness = new Thickness(0),
            Padding = new Thickness(16, 9, 16, 9),
            FontSize = 13,
            Cursor = Cursors.Hand,
        };

        private static bool IsPlausibleEmail(string value)
        {
            if (string.IsNullOrWhiteSpace(value)) return false;
            if (value.IndexOf(' ') >= 0) return false;
            var at = value.IndexOf('@');
            if (at <= 0 || at != value.LastIndexOf('@') || at == value.Length - 1) return false;
            var domain = value.Substring(at + 1);
            return domain.Contains(".") && !domain.StartsWith(".") && !domain.EndsWith(".");
        }

        private async void OnSend(object sender, RoutedEventArgs e)
        {
            var username = _usernameBox.Text?.Trim() ?? "";
            var email = _emailBox.Text?.Trim() ?? "";

            if (string.IsNullOrEmpty(username))
            {
                _statusLabel.Text = "⚠️ Enter a username.";
                _usernameBox.Focus();
                return;
            }
            if (!IsPlausibleEmail(email))
            {
                _statusLabel.Text = "⚠️ Enter a valid email address.";
                _emailBox.Focus();
                return;
            }

            _statusLabel.Text = "Sending request...";
            _sendBtn.IsEnabled = false;
            try
            {
                var ok = await LicenseService.RequestLicenseAsync(username, email);
                _statusLabel.Text = ok
                    ? "✅ Request sent! The admin will review it and reply by email."
                    : "❌ Couldn't reach the license request form — check your internet connection and try again.";
            }
            catch (Exception ex)
            {
                _statusLabel.Text = $"❌ Failed to send request: {ex.Message}";
            }
            finally
            {
                _sendBtn.IsEnabled = true;
            }
        }
    }
}
