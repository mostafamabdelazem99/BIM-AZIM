using Newtonsoft.Json.Linq;

namespace BimAzim.Agi32Bridge.Tools
{
    /// <summary>
    /// VERIFY: every method name below is a plausible guess, not a confirmed AGi32 automation
    /// surface — see the class-level comment in Agi32Connection.cs.
    /// </summary>
    public sealed class CalculationTools
    {
        private readonly Agi32Connection _connection;
        public CalculationTools(Agi32Connection connection) => _connection = connection;

        public object GetModelInfo(JObject args)
        {
            _connection.RequireConnected();
            dynamic app = _connection.Application;

            string fileName = "";
            try { fileName = (string)app.ActiveDocument.FileName; } catch { /* leave blank if unsupported */ }

            return new { connected = true, progId = _connection.ResolvedProgId, fileName };
        }

        public object RunCalculation(JObject args)
        {
            _connection.RequireConnected();
            dynamic app = _connection.Application;

            try
            {
                app.ActiveDocument.Calculate();
            }
            catch (System.Exception ex)
            {
                throw new ToolException($"Calculate failed (unverified against AGi32's real API — see Agi32Connection.cs): {ex.Message}");
            }

            return new { ok = true };
        }
    }
}
