using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace BimAzimPlugin.Core
{
    /// <summary>Status of this machine's access, as last read from the Sheet.</summary>
    public enum AccessState
    {
        Unknown,
        NotRequested,
        Pending,
        Approved,
        Rejected,
        CheckFailed,
    }

    public class AccessStatus
    {
        public AccessState State { get; set; } = AccessState.Unknown;
        public string? Username { get; set; }
        public DateTime CheckedAtUtc { get; set; }
        public string? Detail { get; set; }
    }

    /// <summary>
    /// Sends a "Request a License" submission (username + email + machine id) straight to the
    /// public BIM-AZIM license-request Google Form's response endpoint — the same mechanism a
    /// browser uses when it submits the form, no API key needed. The Form auto-emails the admin
    /// on every submission; approval/rejection happens by hand (see docs/LICENSING.md).
    ///
    /// Also reads the same request Sheet (published as CSV) to answer "is this machine
    /// approved?" for the BIM-AZIM Access dialog. This does not gate or block any tool — see
    /// "Why this doesn't block anything" in docs/LICENSING.md.
    /// </summary>
    public static class LicenseService
    {
        // ── Configuration ────────────────────────────────────
        // TODO(BIM-AZIM setup): these placeholders must be replaced with the real Google Form's
        // response URL, field entry IDs, and the Sheet's published-CSV URL once the form exists
        // — see docs/LICENSING.md for exactly how to find them (or ask BIM-AZIM's own Claude
        // session, which can extract them from the live form automatically). Must match
        // NavisLicenseService.cs and the AutoCAD/SketchUp/3ds Max equivalents exactly — all five
        // submit into, and read from, the same sheet.
        private const string GoogleFormResponseUrl =
            "https://docs.google.com/forms/d/e/REPLACE_WITH_FORM_ID/formResponse";
        private const string EntryUsername = "entry.REPLACE_WITH_USERNAME_ENTRY_ID";
        private const string EntryEmail = "entry.REPLACE_WITH_EMAIL_ENTRY_ID";
        private const string EntryMachineId = "entry.REPLACE_WITH_MACHINEID_ENTRY_ID";
        private const string GoogleSheetCsvUrl = "REPLACE_WITH_PUBLISHED_CSV_URL";

        // ── HTTP client (shared, long-lived) ─────────────────

        private static readonly HttpClient _httpClient = new HttpClient();

        static LicenseService()
        {
            _httpClient.DefaultRequestHeaders.Add("User-Agent", "BimAzim-LicenseRequest");
            _httpClient.Timeout = TimeSpan.FromSeconds(15);
        }

        // ════════════════════════════════════════════════════
        // Machine Identification
        // ════════════════════════════════════════════════════

        /// <summary>
        /// Returns a stable, unique machine identifier derived from the
        /// Windows MachineGuid registry key, formatted as BIM-XXXX-XXXX-XXXX.
        /// </summary>
        public static string GetMachineId()
        {
            try
            {
                using (var key = Registry.LocalMachine.OpenSubKey(
                    @"SOFTWARE\Microsoft\Cryptography"))
                {
                    var guid = key?.GetValue("MachineGuid")?.ToString() ?? "";

                    using (var sha = SHA256.Create())
                    {
                        var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(guid));
                        var hex = BitConverter.ToString(hash).Replace("-", "").ToUpperInvariant();
                        return $"BIM-{hex.Substring(0, 4)}-{hex.Substring(4, 4)}-{hex.Substring(8, 4)}";
                    }
                }
            }
            catch (Exception ex)
            {
                Logger.LogError("Failed to read MachineGuid from registry", ex);
                // Fallback: derive from machine name
                var fallback = Math.Abs(Environment.MachineName.GetHashCode());
                return $"BIM-{fallback:X4}-0000-0000".Substring(0, 17);
            }
        }

        /// <summary>Returns the current Windows user account name.</summary>
        public static string GetDeviceUsername() => Environment.UserName;

        /// <summary>Returns the Windows machine (computer) name.</summary>
        public static string GetMachineName() => Environment.MachineName;

        // ════════════════════════════════════════════════════
        // License Request
        // ════════════════════════════════════════════════════

        /// <summary>
        /// Submits a license request directly to the Google Form's public response endpoint —
        /// the same POST a browser makes when it submits the form, so no API key or backend of
        /// our own is needed. The form's own "email the owner on every response" setting is
        /// what actually notifies the admin; this call just gets the data there.
        /// </summary>
        public static async Task<bool> RequestLicenseAsync(string username, string email)
        {
            try
            {
                var fields = new Dictionary<string, string>
                {
                    [EntryUsername] = username,
                    [EntryEmail] = email,
                    [EntryMachineId] = GetMachineId(),
                };

                using (var content = new FormUrlEncodedContent(fields))
                {
                    var response = await _httpClient.PostAsync(GoogleFormResponseUrl, content);
                    Logger.Log($"License request submitted: status={(int)response.StatusCode}");
                    return response.IsSuccessStatusCode;
                }
            }
            catch (Exception ex)
            {
                Logger.LogError("License request submission failed", ex);
                return false;
            }
        }

        // ════════════════════════════════════════════════════
        // Access Check
        // ════════════════════════════════════════════════════

        /// <summary>
        /// Checks this machine's access status against the published request Sheet. Never
        /// throws — a fetch/parse failure comes back as AccessState.CheckFailed with the reason
        /// in Detail, so the Access window can show a clear message instead of crashing.
        /// </summary>
        public static async Task<AccessStatus> CheckAccessAsync()
        {
            var result = new AccessStatus { CheckedAtUtc = DateTime.UtcNow };
            try
            {
                var csv = await _httpClient.GetStringAsync(GoogleSheetCsvUrl);
                var rows = CsvUtil.Parse(csv);
                if (rows.Count < 2)
                {
                    result.State = AccessState.NotRequested;
                    return result;
                }

                var header = rows[0].Select(h => h.Trim().ToLowerInvariant()).ToList();
                var machineIdx = header.IndexOf("machine id");
                var statusIdx = header.IndexOf("status");
                var usernameIdx = header.IndexOf("username");
                if (machineIdx < 0)
                {
                    result.State = AccessState.CheckFailed;
                    result.Detail = "Sheet has no 'Machine ID' column.";
                    return result;
                }

                var machineId = GetMachineId();
                // Forms append chronologically — the LAST matching row is the most recent request.
                var match = rows.Skip(1).LastOrDefault(r => machineIdx < r.Count && r[machineIdx].Trim() == machineId);
                if (match == null)
                {
                    result.State = AccessState.NotRequested;
                    return result;
                }

                result.Username = usernameIdx >= 0 && usernameIdx < match.Count ? match[usernameIdx] : null;
                var status = statusIdx >= 0 && statusIdx < match.Count ? match[statusIdx].Trim().ToLowerInvariant() : "";
                result.State = status switch
                {
                    "approved" => AccessState.Approved,
                    "rejected" => AccessState.Rejected,
                    _ => AccessState.Pending,
                };
                return result;
            }
            catch (Exception ex)
            {
                Logger.LogError("Access check failed", ex);
                result.State = AccessState.CheckFailed;
                result.Detail = ex.Message;
                return result;
            }
        }
    }

    /// <summary>Minimal RFC4180-ish CSV parser — handles quoted fields with embedded commas/quotes.</summary>
    internal static class CsvUtil
    {
        public static List<List<string>> Parse(string text)
        {
            var rows = new List<List<string>>();
            var row = new List<string>();
            var field = new StringBuilder();
            bool inQuotes = false;

            for (int i = 0; i < text.Length; i++)
            {
                char c = text[i];
                if (inQuotes)
                {
                    if (c == '"')
                    {
                        if (i + 1 < text.Length && text[i + 1] == '"') { field.Append('"'); i++; }
                        else inQuotes = false;
                    }
                    else field.Append(c);
                }
                else if (c == '"') inQuotes = true;
                else if (c == ',') { row.Add(field.ToString()); field.Clear(); }
                else if (c == '\n') { row.Add(field.ToString()); field.Clear(); rows.Add(row); row = new List<string>(); }
                else if (c != '\r') field.Append(c);
            }
            if (field.Length > 0 || row.Count > 0) { row.Add(field.ToString()); rows.Add(row); }
            return rows;
        }
    }
}
