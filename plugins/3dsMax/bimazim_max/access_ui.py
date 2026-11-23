"""'Request a License' and 'BIM-AZIM Access' dialogs for 3ds Max, built with PySide (Qt) so the
Access status card can be colored the way the Revit/AutoCAD WPF windows are. 3ds Max has shipped
PySide2 since the 2018 Python integration and PySide6 in newer releases; both expose the same
API used here. Falls back to a plain rt.messageBox flow if neither is importable (an older or
unusual 3ds Max Python environment), so the feature degrades instead of failing to load.

Called directly from a menu/macroScript click, which already runs on 3ds Max's main thread - no
idle-queue marshaling (see socket_service.py) is needed for this user-initiated, synchronous flow.
"""
from . import license_service as ls

try:
    from PySide6 import QtCore, QtWidgets

    _QT_FLAVOR = "PySide6"
except ImportError:
    try:
        from PySide2 import QtCore, QtWidgets

        _QT_FLAVOR = "PySide2"
    except ImportError:
        QtCore = None
        QtWidgets = None
        _QT_FLAVOR = None


def _max_main_window():
    try:
        import qtmax

        return qtmax.GetQMaxMainWindow()
    except Exception:  # noqa: BLE001
        return None


_STATUS_COLORS = {
    "approved": "#10b981",
    "pending": "#e3792b",
    "rejected": "#ef4444",
    "not_requested": "#373a40",
    "check_failed": "#e3792b",
}

_DIALOG_STYLESHEET = """
QDialog { background-color: #1a1b1e; }
QLabel { color: #c1c2c5; }
QLabel#header { font-size: 18px; font-weight: bold; color: #c1c2c5; }
QLabel#sub { font-size: 11px; color: #909296; }
QLabel#statusTitle { font-size: 13px; font-weight: 600; color: #ffffff; }
QLabel#statusMsg { font-size: 11px; color: #909296; }
QLabel#footer { font-size: 10px; color: #909296; font-family: Consolas; }
QFrame#card { background-color: #25262b; border-left: 4px solid #373a40; }
QLineEdit { background-color: #1f2024; color: #ffffff; border: 1px solid #373a40; padding: 6px; }
QPushButton { color: #ffffff; border: none; padding: 8px 16px; }
QPushButton#primary { background-color: #0d7a73; }
QPushButton#secondary { background-color: #373a40; }
"""


def _card(parent_layout):
    card = QtWidgets.QFrame()
    card.setObjectName("card")
    inner = QtWidgets.QVBoxLayout(card)
    title = QtWidgets.QLabel("Checking…")
    title.setObjectName("statusTitle")
    msg = QtWidgets.QLabel("Looking up this machine's access status.")
    msg.setObjectName("statusMsg")
    msg.setWordWrap(True)
    inner.addWidget(title)
    inner.addWidget(msg)
    parent_layout.addWidget(card)
    return card, title, msg


def show_request_dialog():
    if QtWidgets is None:
        return _fallback_request()

    dialog = QtWidgets.QDialog(_max_main_window())
    dialog.setWindowTitle("Request a BIM-AZIM License")
    dialog.setFixedSize(420, 320)
    dialog.setStyleSheet(_DIALOG_STYLESHEET)

    layout = QtWidgets.QVBoxLayout(dialog)
    header = QtWidgets.QLabel("🔑 Request a License")
    header.setObjectName("header")
    layout.addWidget(header)
    sub = QtWidgets.QLabel(
        "Submit your username and email to request a license. The admin is notified "
        "automatically and will accept or reject your request by email."
    )
    sub.setObjectName("sub")
    sub.setWordWrap(True)
    layout.addWidget(sub)

    layout.addWidget(QtWidgets.QLabel("Username"))
    username_box = QtWidgets.QLineEdit(ls.device_username())
    layout.addWidget(username_box)
    layout.addWidget(QtWidgets.QLabel("Email"))
    email_box = QtWidgets.QLineEdit()
    email_box.setPlaceholderText("you@company.com")
    layout.addWidget(email_box)

    status_label = QtWidgets.QLabel("")
    status_label.setWordWrap(True)
    layout.addWidget(status_label)

    buttons = QtWidgets.QHBoxLayout()
    buttons.addStretch()
    close_btn = QtWidgets.QPushButton("Close")
    close_btn.setObjectName("secondary")
    close_btn.clicked.connect(dialog.close)
    buttons.addWidget(close_btn)
    send_btn = QtWidgets.QPushButton("📧 Send Request")
    send_btn.setObjectName("primary")
    buttons.addWidget(send_btn)
    layout.addLayout(buttons)

    def on_send():
        username = username_box.text().strip()
        email = email_box.text().strip()
        if not username:
            status_label.setText("⚠️ Enter a username.")
            return
        if "@" not in email or "." not in email.split("@")[-1]:
            status_label.setText("⚠️ Enter a valid email address.")
            return
        status_label.setText("Sending request…")
        send_btn.setEnabled(False)
        ok = ls.request_license(username, email)
        status_label.setText(
            "✅ Request sent! The admin will review it and reply by email."
            if ok
            else "❌ Couldn't reach the license request form — check your internet connection and try again."
        )
        send_btn.setEnabled(True)

    send_btn.clicked.connect(on_send)
    dialog.exec_()


def show_access_dialog():
    if QtWidgets is None:
        return _fallback_access()

    dialog = QtWidgets.QDialog(_max_main_window())
    dialog.setWindowTitle("BIM-AZIM Access")
    dialog.setFixedSize(440, 380)
    dialog.setStyleSheet(_DIALOG_STYLESHEET)

    layout = QtWidgets.QVBoxLayout(dialog)
    header = QtWidgets.QLabel("🔒 BIM-AZIM Access")
    header.setObjectName("header")
    layout.addWidget(header)
    sub = QtWidgets.QLabel("BIM-AZIM works only on computers the administrator has approved.")
    sub.setObjectName("sub")
    sub.setWordWrap(True)
    layout.addWidget(sub)

    card, title, msg = _card(layout)

    request_btn = QtWidgets.QPushButton("📧 Request Access")
    request_btn.setObjectName("primary")
    request_btn.setVisible(False)
    layout.addWidget(request_btn, alignment=QtCore.Qt.AlignLeft)

    layout.addStretch()
    footer = QtWidgets.QLabel(f"Computer: {ls.machine_name()}   ID: {ls.machine_id()}")
    footer.setObjectName("footer")
    layout.addWidget(footer)

    buttons = QtWidgets.QHBoxLayout()
    buttons.addStretch()
    close_btn = QtWidgets.QPushButton("Close")
    close_btn.setObjectName("secondary")
    close_btn.clicked.connect(dialog.close)
    buttons.addWidget(close_btn)
    check_btn = QtWidgets.QPushButton("🔄 Check again")
    check_btn.setObjectName("primary")
    buttons.addWidget(check_btn)
    layout.addLayout(buttons)

    def refresh():
        check_btn.setEnabled(False)
        title.setText("Checking…")
        msg.setText("Looking up this machine's access status.")
        request_btn.setVisible(False)
        QtWidgets.QApplication.processEvents()

        status = ls.check_access()
        state = status.get("state", "check_failed")
        card.setStyleSheet(f"QFrame#card {{ background-color: #25262b; border-left: 4px solid {_STATUS_COLORS.get(state, '#373a40')}; }}")

        if state == "approved":
            title.setText("✅ Access approved")
            msg.setText(f"Approved for {status.get('username') or ls.device_username()}. BIM-AZIM checks again every hour.")
        elif state == "pending":
            title.setText("⏳ Access pending")
            msg.setText("Your request is waiting for admin approval. BIM-AZIM checks again every hour.")
        elif state == "rejected":
            title.setText("❌ Access denied")
            msg.setText("Contact the admin if you believe this is a mistake.")
        elif state == "not_requested":
            title.setText("No request on file")
            msg.setText("This computer hasn't requested access yet.")
            request_btn.setVisible(True)
        else:
            title.setText("⚠️ Couldn't check access right now")
            msg.setText(status.get("detail") or "Check your internet connection and try again.")
        check_btn.setEnabled(True)

    def on_request():
        dialog.close()
        show_request_dialog()

    check_btn.clicked.connect(refresh)
    request_btn.clicked.connect(on_request)

    timer = QtCore.QTimer(dialog)
    timer.setInterval(60 * 60 * 1000)
    timer.timeout.connect(refresh)
    timer.start()

    refresh()
    dialog.exec_()


# ── Fallback path when PySide isn't importable (no colored status card, plain text only) ──

def _fallback_request():
    import pymxs

    rt = pymxs.runtime
    username = rt.getKBString("Username:", ls.device_username()) or ls.device_username()
    email = rt.getKBString("Email:", "")
    if not email:
        rt.messageBox("Enter an email address to request a license.")
        return
    ok = ls.request_license(username, email)
    rt.messageBox(
        "Request sent! The admin will review it and reply by email."
        if ok
        else "Couldn't reach the license request form — check your internet connection and try again."
    )


def _fallback_access():
    import pymxs

    rt = pymxs.runtime
    status = ls.check_access()
    state = status.get("state", "check_failed")
    lines = {
        "approved": f"Access approved for {status.get('username') or ls.device_username()}.",
        "pending": "Access pending — waiting for admin approval.",
        "rejected": "Access denied. Contact the admin if you believe this is a mistake.",
        "not_requested": "No request on file. Use Request License to ask for access.",
        "check_failed": f"Couldn't check access: {status.get('detail', 'unknown error')}",
    }
    rt.messageBox(
        f"BIM-AZIM Access\n\n{lines.get(state, 'Unknown status.')}\n\n"
        f"Computer: {ls.machine_name()}   ID: {ls.machine_id()}"
    )
