using System.Linq;
using Newtonsoft.Json.Linq;

namespace BimAzim.CsiBridge.Tools
{
    /// <summary>Point (joint) and frame (beam/column) object CRUD against SapModel.PointObj/FrameObj.</summary>
    public sealed class GeometryTools
    {
        private readonly CsiConnection _connection;
        public GeometryTools(CsiConnection connection) => _connection = connection;

        public object AddPoint(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            double x = args.Value<double>("x");
            double y = args.Value<double>("y");
            double z = args.Value<double>("z");
            string name = "";

            // VERIFY: PointObj.AddCartesian(x, y, z, ref name, userName, csys, mergeOff, mergeNumber) —
            // the ref-string output parameter pattern is confirmed across SAP2000/ETABS OAPI docs;
            // passing it through C#'s `dynamic` COM binder (rather than an early-bound reference)
            // is the one genuinely untested mechanic in this whole bridge — see CsiConnection.cs.
            int ret = sapModel.PointObj.AddCartesian(x, y, z, ref name, args.Value<string>("userName") ?? "", "Global");
            if (ret != 0) throw new ToolException($"PointObj.AddCartesian returned error code {ret}.");

            return new { ok = true, name };
        }

        public object AddFrame(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            var start = (JObject)args["start"];
            var end = (JObject)args["end"];
            string name = "";

            int ret = sapModel.FrameObj.AddByCoord(
                start.Value<double>("x"), start.Value<double>("y"), start.Value<double>("z"),
                end.Value<double>("x"), end.Value<double>("y"), end.Value<double>("z"),
                ref name,
                args.Value<string>("sectionName") ?? "Default",
                args.Value<string>("userName") ?? "",
                "Global");
            if (ret != 0) throw new ToolException($"FrameObj.AddByCoord returned error code {ret}.");

            return new { ok = true, name };
        }

        public object DeleteObjects(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            int deleted = 0;
            foreach (var token in (JArray)args["pointNames"] ?? new JArray())
            {
                if (sapModel.PointObj.DeleteObject((string)token) == 0) deleted++;
            }
            foreach (var token in (JArray)args["frameNames"] ?? new JArray())
            {
                if (sapModel.FrameObj.Delete((string)token) == 0) deleted++;
            }
            return new { ok = true, deletedCount = deleted };
        }

        public object GetPointList(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            // VERIFY: PointObj.GetNameList(ref NumberNames, ref MyName[]) — same ref-array-out-
            // param shape/risk as the Results.* calls in AnalysisTools.cs.
            int numberNames = 0;
            string[] names = null;
            int ret = sapModel.PointObj.GetNameList(ref numberNames, ref names);
            if (ret != 0) throw new ToolException($"PointObj.GetNameList returned error code {ret}.");

            return new { ok = true, points = names ?? new string[0] };
        }

        public object GetFrameList(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            int numberNames = 0;
            string[] names = null;
            int ret = sapModel.FrameObj.GetNameList(ref numberNames, ref names);
            if (ret != 0) throw new ToolException($"FrameObj.GetNameList returned error code {ret}.");

            return new { ok = true, frames = names ?? new string[0] };
        }

        public object GetPointCoordinates(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string pointName = args.Value<string>("pointName");
            double x = 0, y = 0, z = 0;
            // VERIFY: PointObj.GetCoordCartesian(Name, ref X, ref Y, ref Z, CSys) — CSys defaults
            // to "Global" when omitted on the versions this was checked against historically.
            int ret = sapModel.PointObj.GetCoordCartesian(pointName, ref x, ref y, ref z, "Global");
            if (ret != 0) throw new ToolException($"PointObj.GetCoordCartesian returned error code {ret}.");

            return new { ok = true, pointName, x, y, z };
        }

        public object AssignPointRestraint(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string pointName = args.Value<string>("pointName");
            // VERIFY: PointObj.SetRestraint(Name, ref Value[6]) — a 6-element bool array in the
            // documented DOF order [UX, UY, UZ, RX, RY, RZ]. "fixed" supplies all-true; a specific
            // array can be passed instead via "restraint".
            bool[] restraint;
            var restraintArray = (JArray)args["restraint"];
            if (restraintArray != null && restraintArray.Count == 6)
            {
                restraint = restraintArray.Select(t => t.Value<bool>()).ToArray();
            }
            else
            {
                bool fixedAll = args.Value<bool?>("fixed") ?? true;
                restraint = new[] { fixedAll, fixedAll, fixedAll, fixedAll, fixedAll, fixedAll };
            }

            int ret = sapModel.PointObj.SetRestraint(pointName, ref restraint);
            if (ret != 0) throw new ToolException($"PointObj.SetRestraint returned error code {ret}.");

            return new { ok = true, pointName };
        }

        public object AddArea(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            var polygon = (JArray)args["polygon"];
            if (polygon == null || polygon.Count < 3)
                throw new ToolException("polygon must have at least 3 points.");

            int numberPoints = polygon.Count;
            double[] x = polygon.Select(p => ((JObject)p).Value<double>("x")).ToArray();
            double[] y = polygon.Select(p => ((JObject)p).Value<double>("y")).ToArray();
            double[] z = polygon.Select(p => ((JObject)p).Value<double>("z")).ToArray();
            string name = "";

            // VERIFY: AreaObj.AddByCoord(NumberPoints, ref X[], ref Y[], ref Z[], ref Name,
            // PropName, UserName, CSys) — the array-of-coordinates variant for an arbitrary
            // polygon (slab/wall/shell); the ref-array parameters carry the same dynamic-COM risk
            // as every other ref-array call in this bridge.
            int ret = sapModel.AreaObj.AddByCoord(numberPoints, ref x, ref y, ref z, ref name,
                args.Value<string>("sectionName") ?? "Default", args.Value<string>("userName") ?? "", "Global");
            if (ret != 0) throw new ToolException($"AreaObj.AddByCoord returned error code {ret}.");

            return new { ok = true, name };
        }

        public object AssignAreaLoad(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string areaName = args.Value<string>("areaName");
            string loadPattern = args.Value<string>("loadPattern");
            double value = args.Value<double>("value");
            int direction = args.Value<int?>("direction") ?? 10; // VERIFY: 10 = gravity (-Z, Global), same convention as LoadTools.AssignFrameLoad

            // VERIFY: AreaObj.SetLoadUniform(Name, LoadPat, Value, Dir, Replace, CSys) for a
            // uniform area (pressure) load.
            int ret = sapModel.AreaObj.SetLoadUniform(areaName, loadPattern, value, direction, true, "Global");
            if (ret != 0) throw new ToolException($"AreaObj.SetLoadUniform returned error code {ret}.");

            return new { ok = true };
        }

        public object UnlockModel(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            // VERIFY: SapModel.SetModelIsLocked(false) — CSI locks the model after a successful
            // analysis run to protect results; this is the documented way to unlock it for further
            // geometry/load edits (which then invalidates those results until re-analyzed).
            int ret = sapModel.SetModelIsLocked(false);
            if (ret != 0) throw new ToolException($"SetModelIsLocked returned error code {ret}.");

            return new { ok = true };
        }
    }
}
