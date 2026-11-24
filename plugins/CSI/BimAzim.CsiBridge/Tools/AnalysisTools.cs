using Newtonsoft.Json.Linq;

namespace BimAzim.CsiBridge.Tools
{
    /// <summary>Run analysis and pull joint/frame results from SapModel.Analyze/SapModel.Results.</summary>
    public sealed class AnalysisTools
    {
        private readonly CsiConnection _connection;
        public AnalysisTools(CsiConnection connection) => _connection = connection;

        public object RunAnalysis(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            // VERIFY: Analyze.RunAnalysis() saves the model first if it has unsaved changes on
            // some versions; it returns 0 on success either way per the OAPI docs.
            int ret = sapModel.Analyze.RunAnalysis();
            if (ret != 0) throw new ToolException($"Analyze.RunAnalysis returned error code {ret}.");

            return new { ok = true };
        }

        public object GetJointDisplacements(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string pointName = args.Value<string>("pointName");
            SelectLoadCase(sapModel, args.Value<string>("loadCase"));

            // VERIFY: Results.JointDispl(Name, ItemTypeElm, ref NumberResults, ref Obj[], ref Elm[],
            // ref LoadCase[], ref StepType[], ref StepNum[], ref U1..U3[], ref R1..R3[]) — a large
            // ref-array-out-parameter signature. This is the highest-risk call in the whole bridge:
            // passing `ref` array parameters through C#'s `dynamic` COM late-binding has not been
            // confirmed against a real CSI installation. If this throws a RuntimeBinderException or
            // returns garbage, the likely fix is switching this one call to early-bound interop
            // (reference the real CSiOAPI/ETABSv1 interop assembly just for this method) rather than
            // trying to force it through `dynamic`.
            int numberResults = 0;
            string[] obj = null, elm = null, loadCaseArr = null, stepType = null;
            double[] stepNum = null, u1 = null, u2 = null, u3 = null, r1 = null, r2 = null, r3 = null;

            int ret = sapModel.Results.JointDispl(
                pointName, 0 /* eItemTypeElm.ObjectElm */,
                ref numberResults, ref obj, ref elm, ref loadCaseArr, ref stepType, ref stepNum,
                ref u1, ref u2, ref u3, ref r1, ref r2, ref r3);
            if (ret != 0) throw new ToolException($"Results.JointDispl returned error code {ret}.");

            var results = new JArray();
            for (int i = 0; i < numberResults; i++)
            {
                results.Add(new JObject
                {
                    ["loadCase"] = loadCaseArr?[i],
                    ["u1"] = u1?[i] ?? 0, ["u2"] = u2?[i] ?? 0, ["u3"] = u3?[i] ?? 0,
                    ["r1"] = r1?[i] ?? 0, ["r2"] = r2?[i] ?? 0, ["r3"] = r3?[i] ?? 0,
                });
            }
            return new { ok = true, pointName, results };
        }

        public object GetFrameForces(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string frameName = args.Value<string>("frameName");
            SelectLoadCase(sapModel, args.Value<string>("loadCase"));

            // VERIFY: Results.FrameForce(...) — same ref-array-out-parameter shape/risk as
            // JointDispl above; see the note there.
            int numberResults = 0;
            string[] obj = null, elm = null, loadCaseArr = null, stepType = null;
            double[] stepNum = null, objSta = null, elmSta = null,
                p = null, v2 = null, v3 = null, t = null, m2 = null, m3 = null;

            int ret = sapModel.Results.FrameForce(
                frameName, 0 /* eItemTypeElm.ObjectElm */,
                ref numberResults, ref obj, ref objSta, ref elm, ref elmSta,
                ref loadCaseArr, ref stepType, ref stepNum,
                ref p, ref v2, ref v3, ref t, ref m2, ref m3);
            if (ret != 0) throw new ToolException($"Results.FrameForce returned error code {ret}.");

            var results = new JArray();
            for (int i = 0; i < numberResults; i++)
            {
                results.Add(new JObject
                {
                    ["loadCase"] = loadCaseArr?[i],
                    ["station"] = objSta?[i] ?? 0,
                    ["p"] = p?[i] ?? 0, ["v2"] = v2?[i] ?? 0, ["v3"] = v3?[i] ?? 0,
                    ["t"] = t?[i] ?? 0, ["m2"] = m2?[i] ?? 0, ["m3"] = m3?[i] ?? 0,
                });
            }
            return new { ok = true, frameName, results };
        }

        public object GetBaseReactions(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            SelectLoadCase(sapModel, args.Value<string>("loadCase"));

            // VERIFY: Results.BaseReact(ref NumberResults, ref LoadCase[], ref StepType[],
            // ref StepNum[], ref Fx[], ref Fy[], ref Fz[], ref Mx[], ref My[], ref Mz[], ...) —
            // same ref-array risk noted above; CSI's signature also carries a few trailing
            // "GX/GY/GZ global origin" ref-double params on some versions that are omitted here.
            int numberResults = 0;
            string[] loadCaseArr = null, stepType = null;
            double[] stepNum = null, fx = null, fy = null, fz = null, mx = null, my = null, mz = null;

            int ret = sapModel.Results.BaseReact(
                ref numberResults, ref loadCaseArr, ref stepType, ref stepNum,
                ref fx, ref fy, ref fz, ref mx, ref my, ref mz);
            if (ret != 0) throw new ToolException($"Results.BaseReact returned error code {ret}.");

            var results = new JArray();
            for (int i = 0; i < numberResults; i++)
            {
                results.Add(new JObject
                {
                    ["loadCase"] = loadCaseArr?[i],
                    ["fx"] = fx?[i] ?? 0, ["fy"] = fy?[i] ?? 0, ["fz"] = fz?[i] ?? 0,
                    ["mx"] = mx?[i] ?? 0, ["my"] = my?[i] ?? 0, ["mz"] = mz?[i] ?? 0,
                });
            }
            return new { ok = true, results };
        }

        private static void SelectLoadCase(dynamic sapModel, string loadCase)
        {
            if (string.IsNullOrEmpty(loadCase)) return;
            // VERIFY: DeselectAllCasesAndCombosForOutput then SetCaseSelectedForOutput(name, true)
            // is the standard OAPI pattern for scoping Results.* calls to one load case/combo.
            sapModel.Results.Setup.DeselectAllCasesAndCombosForOutput();
            sapModel.Results.Setup.SetCaseSelectedForOutput(loadCase, true);
        }
    }
}
