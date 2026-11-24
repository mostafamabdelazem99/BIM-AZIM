using System;

namespace BimAzim.CsiBridge
{
    /// <summary>
    /// Supported CSI products this bridge can target — SAP2000, ETABS, and SAFE all share the
    /// same underlying "OAPI" object model (SapModel, with identical method names for points,
    /// frames, load patterns, analysis, and results), which is why one bridge project drives all
    /// three. Which one a given running instance of this bridge talks to is chosen at startup
    /// (see Program.cs), not at the HTTP layer — one bridge process = one product = one port.
    /// </summary>
    public enum CsiProduct
    {
        Sap2000,
        Etabs,
        Safe,
    }

    /// <summary>
    /// Late-bound (COM IDispatch via `dynamic`, not an early-bound interop reference) connection
    /// to a running SAP2000/ETABS/SAFE session.
    ///
    /// VERIFY: unlike the Tekla bridge, which needs the real Tekla install just to *compile*
    /// (its .csproj references the actual Tekla.Structures*.dll files), late binding means this
    /// project has no compile-time dependency on CSI's API at all — it builds clean without any
    /// CSI product installed. The tradeoff is real uncertainty about the exact COM ProgIDs below:
    /// CSI has shipped at least two API generations across its product line (an older
    /// "CSI.<Product>.API.*" namespace and a newer "<Product>v1.*" one introduced with later
    /// ETABS/SAP2000 releases), and this was written without a live CSI product to query for the
    /// current ProgID on your installed version. Each candidate is tried in order; if none
    /// resolve, check Start → Programs → "<product> OAPI Documentation" (ships with every CSI
    /// product) for the exact Helper/Object ProgID your version actually registers, and add it to
    /// the relevant list below.
    /// </summary>
    public sealed class CsiConnection
    {
        private static readonly (string[] HelperProgIds, string[] ObjectProgIds)[] Candidates =
        {
            // Sap2000
            (new[] { "CSI.SAP2000.API.Helper", "SAP2000v1.Helper" },
             new[] { "CSI.SAP2000.API.SapObject", "SAP2000v1.SapObject" }),
            // Etabs
            (new[] { "CSI.ETABS.API.Helper", "ETABSv1.Helper" },
             new[] { "CSI.ETABS.API.ETABSObject", "ETABSv1.cOAPI" }),
            // Safe
            (new[] { "CSI.SAFE.API.Helper", "SAFEv1.Helper" },
             new[] { "CSI.SAFE.API.SAFEObject", "SAFEv1.SapObject" }),
        };

        private readonly CsiProduct _product;
        private dynamic _sapObject;
        private string _resolvedObjectProgId;

        public CsiConnection(CsiProduct product) => _product = product;

        public string ProductName => _product.ToString();

        public bool IsConnected
        {
            get
            {
                try
                {
                    EnsureConnected();
                    // SapModel.GetModelFilename / similar trivial read confirms the RCW is still alive,
                    // not just that CreateInstance once succeeded.
                    var _ = _sapObject.SapModel.GetModelFilename(false);
                    return true;
                }
                catch
                {
                    return false;
                }
            }
        }

        public dynamic SapModel
        {
            get
            {
                RequireConnected();
                return _sapObject.SapModel;
            }
        }

        public void RequireConnected()
        {
            EnsureConnected();
            if (_sapObject == null)
                throw new ToolException($"Not connected to {_product}. Is {_product} running? (This bridge attaches to a running session — it does not require a plugin inside {_product} itself.)");
        }

        private void EnsureConnected()
        {
            if (_sapObject != null) return;

            var (helperIds, objectIds) = Candidates[(int)_product];
            Exception lastError = null;

            foreach (var helperProgId in helperIds)
            {
                Type helperType;
                try { helperType = Type.GetTypeFromProgID(helperProgId, throwOnError: false); }
                catch { helperType = null; }
                if (helperType == null) continue;

                dynamic helper;
                try { helper = Activator.CreateInstance(helperType); }
                catch (Exception ex) { lastError = ex; continue; }

                foreach (var objectProgId in objectIds)
                {
                    // First try attaching to an already-running instance (GetObject) — never
                    // launch a new one implicitly, since that could surprise a user who has
                    // unsaved work in a different session than the one BIM-AZIM would start.
                    try
                    {
                        var attached = helper.GetObject(objectProgId);
                        if (attached != null)
                        {
                            _sapObject = attached;
                            _resolvedObjectProgId = objectProgId;
                            return;
                        }
                    }
                    catch (Exception ex)
                    {
                        lastError = ex;
                    }
                }
            }

            // No running instance found under any candidate ProgID — leave _sapObject null;
            // RequireConnected() will report this clearly rather than silently launching a new,
            // possibly-unwanted instance of the application.
            _ = lastError;
        }

        public string ResolvedObjectProgId => _resolvedObjectProgId;
    }
}
