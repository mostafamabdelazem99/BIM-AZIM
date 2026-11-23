using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace BimAzimAutoCadPlugin.Core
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
        public string Username { get; set; }
        public string Detail { get; set; }
    }

    /// <summary>
    /// Submits "Request a License" (username + email + machine id) to the public BIM-AZIM
    /// license-request Google Form's response endpoint, and reads the same Sheet (published as
    /// CSV) to answer "is this machine approved?" for the BIM-AZIM Access dialog. No API key or
    /// backend of our own needed — see docs/LICENSING.md. Must stay in sync with
    /// plugins/Revit/BimAzimPlugin/Core/LicenseService.cs: same form/sheet, same machine-id
    /// algorithm, so one physical PC resolves to the same row from any BIM-AZIM plugin.
    /// </summary>
    public static class LicenseService
    {
        // TODO(BIM-AZIM setup): replace with the real Google Form response URL, entry IDs, and
        // published-CSV URL — see docs/LICENSING.md.
        private const string GoogleFormResponseUrl =
            "https://docs.google.com/forms/d/e/REPLACE_WITH_FORM_ID/formResponse";
        private const string EntryUsername = "entry.REPLACE_WITH_USERNAME_ENTRY_ID";
        private const string EntryEmail = "entry.REPLACE_WITH_EMAIL_ENTRY_ID";
        private const string EntryMachineId = "entry.REPLACE_WITH_MACHINEID_ENTRY_ID";
        private const string GoogleSheetCsvUrl = "REPLACE_WITH_PUBLISHED_CSV_URL";

        private static readonly HttpClient _httpClient = new HttpClient();

        static LicenseService()
        {
            _httpClient.DefaultRequestHeaders.Add("User-Agent", "BimAzim-LicenseRequest");
            _httpClient.Timeout = TimeSpan.FromSeconds(15);
        }

        public static string GetDeviceUsername() => Environment.UserName;
        public static string GetMachineName() => Environment.MachineName;

        /// <summary>Same algorithm as the Revit/Navisworks plugins — must stay identical.</summary>
        public static string GetMachineId()
        {
            try
            {
                using (var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Cryptography"))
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
                var fallback = Math.Abs(Environment.MachineName.GetHashCode());
                return $"BIM-{fallback:X4}-0000-0000".Substring(0, 17);
            }
        }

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

        public static async Task<AccessStatus> CheckAccessAsync()
        {
            var result = new AccessStatus();
            try
            {
                var csv = await _httpClient.GetStringAsync(GoogleSheetCsvUrl);
                var rows = ParseCsv(csv);
                if (rows.Count < 2) { result.State = AccessState.NotRequested; return result; }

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
                var match = rows.Skip(1).LastOrDefault(r => machineIdx < r.Count && r[machineIdx].Trim() == machineId);
                if (match == null) { result.State = AccessState.NotRequested; return result; }

                result.Username = usernameIdx >= 0 && usernameIdx < match.Count ? match[usernameIdx] : null;
                var status = statusIdx >= 0 && statusIdx < match.Count ? match[statusIdx].Trim().ToLowerInvariant() : "";
                result.State = status == "approved" ? AccessState.Approved
                    : status == "rejected" ? AccessState.Rejected
                    : AccessState.Pending;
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

        private static List<List<string>> ParseCsv(string text)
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
