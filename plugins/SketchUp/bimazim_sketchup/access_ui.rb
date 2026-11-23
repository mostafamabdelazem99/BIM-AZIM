require 'sketchup.rb'
require_relative 'license_service'

module BimAzim
  module SketchUp
    # "Request a License" and "BIM-AZIM Access" dialogs, built with UI::HtmlDialog (SketchUp's
    # modern dialog API, a small embedded webview) so the Access status card can be styled with
    # real colors the way the Revit/AutoCAD WPF windows and the Navisworks WinForms dialog are —
    # SketchUp's plain UI.messagebox can't do a colored status card at all.
    module AccessUi
      def self.show_request_dialog
        dialog = ::UI::HtmlDialog.new(
          dialog_title: 'Request a BIM-AZIM License',
          width: 460, height: 360, resizable: false
        )
        dialog.set_html(request_html(LicenseService.device_username))
        dialog.add_action_callback('sendRequest') do |_ctx, username, email|
          ok = LicenseService.request_license(username, email)
          dialog.execute_script("bimAzimShowResult(#{ok})")
        end
        dialog.add_action_callback('close') { |_ctx| dialog.close }
        dialog.show
      end

      def self.show_access_dialog
        dialog = ::UI::HtmlDialog.new(
          dialog_title: 'BIM-AZIM Access',
          width: 460, height: 420, resizable: false
        )
        dialog.set_html(access_html)
        dialog.add_action_callback('checkAgain') { |_ctx| refresh_access(dialog) }
        dialog.add_action_callback('requestAccess') { |_ctx| dialog.close; show_request_dialog }
        dialog.add_action_callback('close') { |_ctx| dialog.close }

        timer_id = ::UI.start_timer(3600, true) { refresh_access(dialog) }
        dialog.set_on_closed { ::UI.stop_timer(timer_id) }

        dialog.show
        refresh_access(dialog)
      end

      def self.refresh_access(dialog)
        status = LicenseService.check_access
        dialog.execute_script("bimAzimApplyStatus(#{status.to_json})")
      rescue StandardError => e
        dialog.execute_script("bimAzimApplyStatus(#{{ state: 'check_failed', detail: e.message }.to_json})")
      end

      def self.base_css
        <<~CSS
          body { background:#1a1b1e; color:#c1c2c5; font-family:Segoe UI,Arial,sans-serif; margin:0; padding:24px; }
          h1 { font-size:20px; color:#c1c2c5; margin:0 0 4px; }
          p.sub { font-size:12px; color:#909296; margin:0 0 18px; }
          .card { background:#25262b; border-left:4px solid #373a40; padding:14px 16px; margin-bottom:18px; }
          .card .title { font-size:14px; font-weight:600; color:#ffffff; margin:0 0 4px; }
          .card .msg { font-size:12px; color:#909296; }
          label { display:block; font-size:12px; margin:0 0 4px; }
          input { width:100%; box-sizing:border-box; background:#1f2024; color:#fff; border:1px solid #373a40; padding:7px 8px; font-size:13px; margin-bottom:14px; }
          button { border:none; padding:9px 16px; font-size:13px; cursor:pointer; color:#fff; }
          .btn-primary { background:#0d7a73; }
          .btn-secondary { background:#373a40; }
          .row { display:flex; justify-content:flex-end; gap:8px; margin-top:8px; }
          .status { font-size:11px; color:#909296; margin-top:10px; }
          .footer { font-size:10.5px; color:#909296; font-family:Consolas,monospace; margin-top:18px; }
        CSS
      end

      def self.request_html(default_username)
        <<~HTML
          <html><head><style>#{base_css}</style></head><body>
            <h1>🔑 Request a License</h1>
            <p class="sub">Submit your username and email to request a license. The admin is notified automatically and will accept or reject your request by email.</p>
            <label>Username</label>
            <input id="username" value="#{default_username}" />
            <label>Email</label>
            <input id="email" placeholder="you@company.com" />
            <div id="status" class="status"></div>
            <div class="row">
              <button class="btn-secondary" onclick="sketchup.close()">Close</button>
              <button class="btn-primary" onclick="send()">📧 Send Request</button>
            </div>
            <script>
              function send() {
                var u = document.getElementById('username').value.trim();
                var e = document.getElementById('email').value.trim();
                if (!u) { document.getElementById('status').textContent = '⚠️ Enter a username.'; return; }
                if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(e)) { document.getElementById('status').textContent = '⚠️ Enter a valid email address.'; return; }
                document.getElementById('status').textContent = 'Sending request...';
                sketchup.sendRequest(u, e);
              }
              function bimAzimShowResult(ok) {
                document.getElementById('status').textContent = ok
                  ? '✅ Request sent! The admin will review it and reply by email.'
                  : '❌ Couldn\\'t reach the license request form — check your internet connection and try again.';
              }
            </script>
          </body></html>
        HTML
      end

      def self.access_html
        <<~HTML
          <html><head><style>#{base_css}</style></head><body>
            <h1>🔒 BIM-AZIM Access</h1>
            <p class="sub">BIM-AZIM works only on computers the administrator has approved.</p>
            <div class="card" id="card">
              <div class="title" id="title">Checking…</div>
              <div class="msg" id="msg">Looking up this machine's access status.</div>
            </div>
            <button class="btn-primary" id="requestBtn" style="display:none;" onclick="sketchup.requestAccess()">📧 Request Access</button>
            <div class="row">
              <button class="btn-secondary" onclick="sketchup.close()">Close</button>
              <button class="btn-primary" onclick="sketchup.checkAgain()">🔄 Check again</button>
            </div>
            <div class="footer">Computer: #{LicenseService.machine_name}&nbsp;&nbsp;&nbsp;ID: #{LicenseService.machine_id}</div>
            <script>
              function bimAzimApplyStatus(status) {
                var card = document.getElementById('card');
                var title = document.getElementById('title');
                var msg = document.getElementById('msg');
                var req = document.getElementById('requestBtn');
                req.style.display = 'none';
                var colors = { approved: '#10b981', pending: '#e3792b', rejected: '#ef4444', not_requested: '#373a40', check_failed: '#e3792b' };
                card.style.borderLeftColor = colors[status.state] || '#373a40';
                if (status.state === 'approved') {
                  title.textContent = '✅ Access approved';
                  msg.textContent = 'Approved for ' + (status.username || '') + '. BIM-AZIM checks again every hour.';
                } else if (status.state === 'pending') {
                  title.textContent = '⏳ Access pending';
                  msg.textContent = 'Your request is waiting for admin approval. BIM-AZIM checks again every hour.';
                } else if (status.state === 'rejected') {
                  title.textContent = '❌ Access denied';
                  msg.textContent = 'Contact the admin if you believe this is a mistake.';
                } else if (status.state === 'not_requested') {
                  title.textContent = 'No request on file';
                  msg.textContent = "This computer hasn't requested access yet.";
                  req.style.display = 'inline-block';
                } else {
                  title.textContent = '⚠️ Couldn\\'t check access right now';
                  msg.textContent = status.detail || 'Check your internet connection and try again.';
                }
              }
            </script>
          </body></html>
        HTML
      end
    end
  end
end
