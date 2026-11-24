using System;

namespace BimAzim.EtapBridge
{
    /// <summary>
    /// Late-bound (COM IDispatch via `dynamic`) connection to a running ETAP session.
    ///
    /// VERIFY: this is the least certain bridge in BIM-AZIM. ETAP does ship a documented
    /// "Automation Interface" (ETAP's own Help -> Automation Interface Reference covers it), and
    /// it is COM-based, which is why this follows the same late-bound pattern as
    /// plugins/CSI/BimAzim.CsiBridge and plugins/Robot/BimAzim.RobotBridge. But unlike those two,
    /// I do not have strong confidence in the exact ProgID or method names below — they are my
    /// best general recollection of how ETAP's automation object is typically structured (an
    /// "Application"-style root object exposing an open project, bus/load/device data access, and
    /// study-run methods), not something confirmed against ETAP's actual SDK documentation or a
    /// live install. Before relying on this bridge: open ETAP's own Automation Interface Reference
    /// (Help menu) and correct the ProgID candidates and method names in EnsureConnected()/the
    /// Tools/ classes to match what it actually documents.
    /// </summary>
    public sealed class EtapConnection
    {
        // VERIFY: candidate ProgIDs — none of these are confirmed. ETAP's automation server has
        // historically been reached through an "ETAP.Application"-style ProgID in similar
        // engineering-automation products, but this is a guess, not a lookup.
        private static readonly string[] ProgIdCandidates =
        {
            "ETAP.Application",
            "ETap.Application",
            "ETAPAppSvr.Application",
        };

        private dynamic _application;
        private string _resolvedProgId;

        public string ResolvedProgId => _resolvedProgId;

        public bool IsConnected
        {
            get
            {
                try
                {
                    EnsureConnected();
                    return _application != null;
                }
                catch
                {
                    return false;
                }
            }
        }

        public dynamic Application
        {
            get
            {
                RequireConnected();
                return _application;
            }
        }

        public void RequireConnected()
        {
            EnsureConnected();
            if (_application == null)
                throw new ToolException("Not connected to ETAP. Is ETAP running with a project open? (This bridge attaches to a running session via COM automation.)");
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
