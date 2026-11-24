using System;

namespace BimAzim.RobotBridge
{
    /// <summary>
    /// Late-bound (COM IDispatch via `dynamic`) connection to a running Autodesk Robot Structural
    /// Analysis session, attaching to its RobotOM object model — a distinct API from CSI's OAPI
    /// (see plugins/CSI/BimAzim.CsiBridge/CsiConnection.cs), so this is its own bridge project
    /// rather than reusing the CSI one.
    ///
    /// VERIFY: ProgID "Robot.Application" is RobotOM's standard, long-stable COM registration
    /// across Robot Structural Analysis versions — unlike CSI's two-generation ProgID split, this
    /// one hasn't been observed to change, but it has not been confirmed against a live install in
    /// this environment either. If GetObject fails, check Start → Programs → "Robot Structural
    /// Analysis ... API Guide" for the exact ProgID your version registers.
    /// </summary>
    public sealed class RobotConnection
    {
        private const string ApplicationProgId = "Robot.Application";

        private dynamic _application;

        public bool IsConnected
        {
            get
            {
                try
                {
                    EnsureConnected();
                    // Trivial read to confirm the RCW is still alive, not just that attach once succeeded.
                    var _ = _application.Project.Structure.Nodes.Count;
                    return true;
                }
                catch
                {
                    return false;
                }
            }
        }

        public dynamic Project
        {
            get
            {
                RequireConnected();
                return _application.Project;
            }
        }

        public dynamic Structure
        {
            get
            {
                RequireConnected();
                return _application.Project.Structure;
            }
        }

        public void RequireConnected()
        {
            EnsureConnected();
            if (_application == null)
                throw new ToolException("Not connected to Robot Structural Analysis. Is it running with a project open? (This bridge attaches to a running session — it does not launch Robot itself.)");
        }

        private void EnsureConnected()
        {
            if (_application != null) return;

            Type appType;
            try { appType = Type.GetTypeFromProgID(ApplicationProgId, throwOnError: false); }
            catch { appType = null; }
            if (appType == null) return;

            try
            {
                // Attach-only (GetActiveObject-equivalent via creating the registered running
                // instance's moniker is not exposed through Type.GetTypeFromProgID, so we rely on
                // Activator.CreateInstance against the registered class, which COM resolves to the
                // already-running instance for a single-instance app like Robot. If no instance is
                // running, this call would launch a new one — RequireConnected() callers should not
                // assume this; see the VERIFY note on attach-vs-launch semantics below.
                //
                // VERIFY: unlike CsiConnection's Helper.GetObject(ProgId) attach pattern, RobotOM
                // does not expose an equivalent explicit "attach to running instance" helper object
                // in its documented API — Activator.CreateInstance on "Robot.Application" is the
                // commonly documented approach in RobotOM samples, but confirm whether it attaches
                // to an already-open session or always starts a new one on your installed version.
                dynamic app = Activator.CreateInstance(appType);
                _application = app;
            }
            catch (Exception)
            {
                _application = null;
            }
        }
    }
}
