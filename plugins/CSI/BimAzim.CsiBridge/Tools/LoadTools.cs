using Newtonsoft.Json.Linq;

namespace BimAzim.CsiBridge.Tools
{
    /// <summary>Load pattern definition and point/frame load assignment.</summary>
    public sealed class LoadTools
    {
        private readonly CsiConnection _connection;
        public LoadTools(CsiConnection connection) => _connection = connection;

        // VERIFY: eLoadPatternType — 1=Dead, 3=Live, 6=Wind, 7=Seismic on the versions this was
        // checked against historically; confirm against your installed version if Add() fails.
        private static readonly System.Collections.Generic.Dictionary<string, int> PatternTypes = new System.Collections.Generic.Dictionary<string, int>(System.StringComparer.OrdinalIgnoreCase)
        {
            ["Dead"] = 1,
            ["Live"] = 3,
            ["Wind"] = 6,
            ["Seismic"] = 7,
        };

        public object DefineLoadPattern(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string name = args.Value<string>("name");
            string typeName = args.Value<string>("patternType") ?? "Live";
            if (!PatternTypes.TryGetValue(typeName, out var type))
                throw new ToolException($"Unknown patternType '{typeName}'. Expected one of: {string.Join(", ", PatternTypes.Keys)}.");

            double selfWeight = args.Value<double?>("selfWeightMultiplier") ?? (typeName.Equals("Dead", System.StringComparison.OrdinalIgnoreCase) ? 1.0 : 0.0);
            int ret = sapModel.LoadPatterns.Add(name, type, selfWeight);
            if (ret != 0) throw new ToolException($"LoadPatterns.Add returned error code {ret}.");

            return new { ok = true, name };
        }

        public object AssignPointLoad(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string pointName = args.Value<string>("pointName");
            string loadPattern = args.Value<string>("loadPattern");
            // Value order per OAPI: [Fx, Fy, Fz, Mx, My, Mz].
            var forceArray = (JArray)args["force"];
            double[] value =
            {
                forceArray?[0]?.Value<double>() ?? 0,
                forceArray?[1]?.Value<double>() ?? 0,
                forceArray?[2]?.Value<double>() ?? 0,
                forceArray?.Count > 3 ? forceArray[3].Value<double>() : 0,
                forceArray?.Count > 4 ? forceArray[4].Value<double>() : 0,
                forceArray?.Count > 5 ? forceArray[5].Value<double>() : 0,
            };

            int ret = sapModel.PointObj.SetLoadForce(pointName, loadPattern, ref value);
            if (ret != 0) throw new ToolException($"PointObj.SetLoadForce returned error code {ret}.");

            return new { ok = true };
        }

        public object AssignFrameLoad(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string frameName = args.Value<string>("frameName");
            string loadPattern = args.Value<string>("loadPattern");
            int direction = args.Value<int?>("direction") ?? 10; // VERIFY: dir 10 = gravity (-Z, Global) in common CSI examples
            double value = args.Value<double>("valuePerLength");

            // MyType 1 = Force per unit length, uniform over the whole frame (Dist1=0, Dist2=1).
            int ret = sapModel.FrameObj.SetLoadDistributed(frameName, loadPattern, 1, direction, 0.0, 1.0, value, value, "Global", true, true);
            if (ret != 0) throw new ToolException($"FrameObj.SetLoadDistributed returned error code {ret}.");

            return new { ok = true };
        }
    }
}
