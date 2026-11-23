using System;
using System.Drawing;
using System.Windows.Forms;
using BimAzimNavisPlugin.Core;

namespace BimAzimNavisPlugin.UI
{
    /// <summary>
    /// "BIM-AZIM Access" status dialog for the Navisworks ribbon button — mirrors the Revit
    /// plugin's AccessWindow. Shows whether this machine is approved, pending, rejected, or
    /// hasn't requested access yet; does not gate or block anything (see docs/LICENSING.md).
    /// </summary>
    public class AccessForm : Form
    {
        private readonly Panel _statusCard = new Panel { Width = 380, Height = 70, BorderStyle = BorderStyle.None };
        private readonly Panel _statusStripe = new Panel { Width = 5, Dock = DockStyle.Left };
        private readonly Label _statusTitle = new Label { AutoSize = true, Font = new Font(Control.DefaultFont, FontStyle.Bold) };
        private readonly Label _statusMessage = new Label { AutoSize = false, Width = 340, Height = 40 };
        private readonly Button _requestBtn = new Button { Text = "Request Access", Width = 130, Visible = false };
        private readonly Button _checkAgainBtn = new Button { Text = "Check again", Width = 100 };
        private readonly Button _closeBtn = new Button { Text = "Close", Width = 90 };
        private readonly System.Windows.Forms.Timer _hourlyTimer = new System.Windows.Forms.Timer { Interval = 60 * 60 * 1000 };

        public AccessForm()
        {
            Text = "BIM-AZIM Access";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            AutoSize = true;
            AutoSizeMode = AutoSizeMode.GrowAndShrink;
            Padding = new Padding(16);

            var root = new TableLayoutPanel { ColumnCount = 1, AutoSize = true };

            var header = new Label { AutoSize = true, Text = "BIM-AZIM Access", Font = new Font(Control.DefaultFont.FontFamily, 14, FontStyle.Bold) };
            var subtitle = new Label { AutoSize = false, Width = 380, Height = 34, Text = "BIM-AZIM works only on computers the administrator has approved." };

            var statusInner = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, Dock = DockStyle.Fill, Padding = new Padding(10) };
            statusInner.Controls.Add(_statusTitle);
            statusInner.Controls.Add(_statusMessage);
            _statusCard.Controls.Add(statusInner);
            _statusCard.Controls.Add(_statusStripe);

            _requestBtn.Click += (s, e) =>
            {
                using (var form = new LicenseRequestForm()) form.ShowDialog();
                _ = RefreshAsync();
            };

            var buttons = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.RightToLeft };
            buttons.Controls.Add(_closeBtn);
            buttons.Controls.Add(_checkAgainBtn);
            _closeBtn.Click += (s, e) => Close();
            _checkAgainBtn.Click += async (s, e) => await RefreshAsync();

            var footer = new Label
            {
                AutoSize = true,
                ForeColor = SystemColors.GrayText,
                Text = $"Computer: {NavisLicenseService.GetMachineName()}   ID: {NavisLicenseService.GetMachineId()}",
            };

            root.Controls.Add(header);
            root.Controls.Add(subtitle);
            root.Controls.Add(_statusCard);
            root.Controls.Add(_requestBtn);
            root.Controls.Add(buttons);
            root.Controls.Add(footer);
            Controls.Add(root);

            SetChecking();
            Shown += async (s, e) => await RefreshAsync();

            _hourlyTimer.Tick += async (s, e) => await RefreshAsync();
            _hourlyTimer.Start();
            FormClosed += (s, e) => _hourlyTimer.Stop();
        }

        private void SetChecking()
        {
            _statusStripe.BackColor = SystemColors.ControlDark;
            _statusTitle.Text = "Checking...";
            _statusMessage.Text = "Looking up this machine's access status.";
            _requestBtn.Visible = false;
        }

        private async System.Threading.Tasks.Task RefreshAsync()
        {
            _checkAgainBtn.Enabled = false;
            SetChecking();

            AccessStatus status;
            try { status = await NavisLicenseService.CheckAccessAsync(); }
            catch (Exception ex) { status = new AccessStatus { State = AccessState.CheckFailed, Detail = ex.Message }; }

            Apply(status);
            _checkAgainBtn.Enabled = true;
        }

        private void Apply(AccessStatus status)
        {
            switch (status.State)
            {
                case AccessState.Approved:
                    _statusStripe.BackColor = Color.SeaGreen;
                    _statusTitle.Text = "Access approved";
                    _statusMessage.Text = $"Approved for {status.Username ?? NavisLicenseService.GetDeviceUsername()}. BIM-AZIM checks again every hour.";
                    _requestBtn.Visible = false;
                    break;
                case AccessState.Pending:
                    _statusStripe.BackColor = Color.DarkOrange;
                    _statusTitle.Text = "Access pending";
                    _statusMessage.Text = "Your request is waiting for admin approval. BIM-AZIM checks again every hour.";
                    _requestBtn.Visible = false;
                    break;
                case AccessState.Rejected:
                    _statusStripe.BackColor = Color.Firebrick;
                    _statusTitle.Text = "Access denied";
                    _statusMessage.Text = "Contact the admin if you believe this is a mistake.";
                    _requestBtn.Visible = false;
                    break;
                case AccessState.NotRequested:
                    _statusStripe.BackColor = SystemColors.ControlDark;
                    _statusTitle.Text = "No request on file";
                    _statusMessage.Text = "This computer hasn't requested access yet.";
                    _requestBtn.Visible = true;
                    break;
                default:
                    _statusStripe.BackColor = Color.DarkOrange;
                    _statusTitle.Text = "Couldn't check access right now";
                    _statusMessage.Text = string.IsNullOrEmpty(status.Detail) ? "Check your internet connection and try again." : status.Detail;
                    _requestBtn.Visible = false;
                    break;
            }
        }
    }
}
