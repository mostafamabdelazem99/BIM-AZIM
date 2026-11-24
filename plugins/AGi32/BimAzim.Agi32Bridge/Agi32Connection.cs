using System;

namespace BimAzim.Agi32Bridge
{
    /// <summary>
    /// Late-bound (COM IDispatch via `dynamic`) connection to a running AGi32 (Lighting Analysts)
    /// session.
    ///
    /// VERIFY: like ETAP, this is a low-confidence bridge. AGi32 does ship a documented scripting/
    /// automation capability (its own scripting guide covers batch/macro automation), and it is
    /// COM-based, which is why this follows the CSI/Robot/ETAP late-bound pattern. But the exact
    /// ProgID and method surface below are a best guess, not a confirmed API — correct them against
    /// AGi32's own scripting/automation documentation (Help menu, or Lighting Analysts' support
    /// site) before trusting this bridge.
    /// </summary>
    public sealed class Agi32Connection
    {
        // VERIFY: candidate ProgIDs — unconfirmed guesses.
        private static readonly string[] ProgIdCandidates =
        {
            "AGi32.Application",
            "Agi32.Document",
        };

        private dynamic _application;
        private string _resolvedProgId;

        public string ResolvedProgId => _resolvedProgId;

        public bool IsConnected
        {
            get
            {
                try { EnsureConnected(); return _application != null; }
                catch { return false; }
            }
        }

        public dynamic Application
        {
            get { RequireConnected(); return _application; }
        }

        public void RequireConnected()
        {
            EnsureConnected();
            if (_application == null)
                throw new ToolException("Not connected to AGi32. Is AGi32 running with a project open? (This bridge attaches to a running session via COM automation.)");
        }

        private void EnsureConnected()
        {
            if (_application != null) return;

            foreach (var progId in ProgIdCandidates)
            {
                Type type;
                try { type = Type.GetTypeFromProgID(progId, throwOnError: false); }
                catch { type = null; }
                if (type == null) continue;

                try
                {
                    dynamic app = Activator.CreateInstance(type);
                    if (app != null)
                    {
                        _application = app;
                        _resolvedProgId = progId;
                        return;
                    }
                }
                catch
                {
                    // try the next candidate
                }
            }
        }
    }
}
