using Newtonsoft.Json.Linq;

namespace BimAzim.EtapBridge.Tools
{
    /// <summary>
    /// Project info and study-run tools (load flow, short circuit) against ETAP's automation object.
    ///
    /// VERIFY: every method name below (GetActiveProject, RunLoadFlow, RunShortCircuit,
    /// GetBusResult, ...) is a plausible guess at ETAP's Automation Interface shape, not a
    /// confirmed API surface — see the class-level comment in EtapConnection.cs. Treat this file
    /// as a starting skeleton to correct against ETAP's own Automation Interface Reference, not as
    /// a finished, trustworthy integration.
    /// </summary>
    public sealed class StudyTools
    {
        private readonly EtapConnection _connection;
        public StudyTools(EtapConnection connection) => _connection = connection;

        public object GetModelInfo(JObject args)
        {
            _connection.RequireConnected();
            dynamic app = _connection.Application;

            // VERIFY: ActiveProject / ProjectName are guesses at how ETAP's automation object
            // exposes the currently open project.
            string projectName = "";
            try { projectName = (string)app.ActiveProject.Name; } catch { /* leave blank if unsupported */ }

            return new
            {
                connected = true,
                progId = _connection.ResolvedProgId,
                projectName,
            };
        }

        public object RunLoadFlow(JObject args)
        {
            _connection.RequireConnected();
            dynamic app = _connection.Application;

            // VERIFY: RunLoadFlow / RunLF is a guess at the study-run entry point; ETAP's real
            // automation interface may expose this as a method on the project object instead of
            // the application object, and may require a study-case name argument.
            string studyCase = args.Value<string>("studyCase") ?? "";
            try
            {
                app.ActiveProject.RunLoadFlow(studyCase);
            }
            catch (System.Exception ex)
            {
                throw new ToolException($"RunLoadFlow failed (this call is unverified against ETAP's real API — see EtapConnection.cs): {ex.Message}");
            }

            return new { ok = true, studyCase };
        }

        public object RunShortCircuit(JObject args)
        {
            _connection.RequireConnected();
            dynamic app = _connection.Application;

            string studyCase = args.Value<string>("studyCase") ?? "";
            try
            {
                app.ActiveProject.RunShortCircuit(studyCase);
            }
            catch (System.Exception ex)
            {
                throw new ToolException($"RunShortCircuit failed (this call is unverified against ETAP's real API — see EtapConnection.cs): {ex.Message}");
            }

            return new { ok = true, studyCase };
        }

        public object GetBusResult(JObject args)
        {
            _connection.RequireConnected();
            dynamic app = _connection.Application;

            string busId = args.Value<string>("busId");
            // VERIFY: GetBus(id).Voltage / .LoadFlowResult are guesses — ETAP's real result-access
            // shape (likely a results/report export rather than a live property) needs confirming
            // against the Automation Interface Reference.
            dynamic bus = app.ActiveProject.GetBus(busId);
            double voltagePu = 0;
            try { voltagePu = (double)bus.VoltagePU; } catch { /* leave 0 if unsupported */ }

            return new { ok = true, busId, voltagePu };
        }
    }
}
