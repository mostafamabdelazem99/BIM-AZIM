"""Submits "Request a License" (username + email + machine id) to the public BIM-AZIM
license-request Google Form's response endpoint, and reads the same Sheet (published as CSV) to
answer "is this machine approved?" for the BIM-AZIM Access dialog. No API key or backend of our
own needed - see docs/LICENSING.md. Must stay in sync with
plugins/Revit/BimAzimPlugin/Core/LicenseService.cs: same form/sheet, same machine-id algorithm,
so one physical PC resolves to the same row from any BIM-AZIM plugin.
"""
import csv
import getpass
import hashlib
import io
import os
import socket
import urllib.parse
import urllib.request

# TODO(BIM-AZIM setup): replace with the real Google Form response URL, entry IDs, and
# published-CSV URL - see docs/LICENSING.md.
GOOGLE_FORM_RESPONSE_URL = "https://docs.google.com/forms/d/e/REPLACE_WITH_FORM_ID/formResponse"
ENTRY_USERNAME = "entry.REPLACE_WITH_USERNAME_ENTRY_ID"
ENTRY_EMAIL = "entry.REPLACE_WITH_EMAIL_ENTRY_ID"
ENTRY_MACHINE_ID = "entry.REPLACE_WITH_MACHINEID_ENTRY_ID"
GOOGLE_SHEET_CSV_URL = "REPLACE_WITH_PUBLISHED_CSV_URL"


def device_username():
    try:
        return getpass.getuser()
    except Exception:
        return os.environ.get("USERNAME", "unknown")


def machine_name():
    try:
        return socket.gethostname()
    except Exception:
        return os.environ.get("COMPUTERNAME", "unknown")


def machine_id():
    """Same algorithm as the Revit/Navisworks/AutoCAD/SketchUp plugins - must stay identical."""
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Cryptography") as key:
            guid, _ = winreg.QueryValueEx(key, "MachineGuid")
        digest = hashlib.sha256(guid.encode("utf-8")).hexdigest().upper()
        return f"BIM-{digest[0:4]}-{digest[4:8]}-{digest[8:12]}"
    except Exception as e:  # noqa: BLE001
        print(f"BIM-AZIM: failed to read MachineGuid ({e}) - using a name-based fallback")
        fallback = f"{abs(hash(machine_name())):04X}"[:4]
        return f"BIM-{fallback}-0000-0000"


def request_license(username, email):
    """Submits the request; returns True only on an HTTP success status. Never raises."""
    try:
        data = urllib.parse.urlencode(
            {
                ENTRY_USERNAME: username,
                ENTRY_EMAIL: email,
                ENTRY_MACHINE_ID: machine_id(),
            }
        ).encode("utf-8")
        req = urllib.request.Request(GOOGLE_FORM_RESPONSE_URL, data=data, method="POST")
        with urllib.request.urlopen(req, timeout=15) as resp:
            return 200 <= resp.status < 400
    except Exception as e:  # noqa: BLE001
        print(f"BIM-AZIM: license request failed: {e}")
        return False


def check_access():
    """Returns a dict: {"state": "approved"|"pending"|"rejected"|"not_requested"|"check_failed",
    "username": str|None, "detail": str|None}. Never raises.
    """
    try:
        with urllib.request.urlopen(GOOGLE_SHEET_CSV_URL, timeout=15) as resp:
            text = resp.read().decode("utf-8")
        rows = list(csv.reader(io.StringIO(text)))
        if len(rows) < 2:
            return {"state": "not_requested"}

        header = [h.strip().lower() for h in rows[0]]
        if "machine id" not in header:
            return {"state": "check_failed", "detail": "Sheet has no 'Machine ID' column."}
        machine_idx = header.index("machine id")
        status_idx = header.index("status") if "status" in header else -1
        username_idx = header.index("username") if "username" in header else -1

        my_id = machine_id()
        match = None
        for row in rows[1:]:
            if machine_idx < len(row) and row[machine_idx].strip() == my_id:
                match = row  # keep the last (most recent) match

        if match is None:
            return {"state": "not_requested"}

        status = match[status_idx].strip().lower() if 0 <= status_idx < len(match) else ""
        state = {"approved": "approved", "rejected": "rejected"}.get(status, "pending")
        username = match[username_idx] if 0 <= username_idx < len(match) else None
        return {"state": state, "username": username}
    except Exception as e:  # noqa: BLE001
        return {"state": "check_failed", "detail": str(e)}
