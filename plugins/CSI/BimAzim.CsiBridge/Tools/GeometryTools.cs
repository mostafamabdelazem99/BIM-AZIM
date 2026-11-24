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
    }
}
