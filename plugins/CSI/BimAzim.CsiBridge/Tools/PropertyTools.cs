using Newtonsoft.Json.Linq;

namespace BimAzim.CsiBridge.Tools
{
    /// <summary>Material and frame-section property definitions (SapModel.PropMaterial/PropFrame).</summary>
    public sealed class PropertyTools
    {
        private readonly CsiConnection _connection;
        public PropertyTools(CsiConnection connection) => _connection = connection;

        // VERIFY: eMatType enum values — 1=Steel, 2=Concrete, 3=NoDesign, 4=Aluminum, 5=ColdFormed,
        // 6=Rebar, 7=Tendon, 8=Masonry on the versions this was checked against historically;
        // confirm against your installed version's CSiOAPI documentation if a call fails.
        private static readonly System.Collections.Generic.Dictionary<string, int> MatTypes = new System.Collections.Generic.Dictionary<string, int>(System.StringComparer.OrdinalIgnoreCase)
        {
            ["Steel"] = 1,
            ["Concrete"] = 2,
            ["Aluminum"] = 4,
            ["ColdFormed"] = 5,
            ["Rebar"] = 6,
            ["Tendon"] = 7,
        };

        public object DefineMaterial(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string name = args.Value<string>("name");
            string matTypeName = args.Value<string>("materialType") ?? "Steel";
            if (!MatTypes.TryGetValue(matTypeName, out var matType))
                throw new ToolException($"Unknown materialType '{matTypeName}'. Expected one of: {string.Join(", ", MatTypes.Keys)}.");

            int ret = sapModel.PropMaterial.SetMaterial(name, matType);
            if (ret != 0) throw new ToolException($"PropMaterial.SetMaterial returned error code {ret}.");

            return new { ok = true, name };
        }

        public object DefineFrameSection(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string name = args.Value<string>("name");
            string shape = (args.Value<string>("shape") ?? "rectangle").ToLowerInvariant();
            string material = args.Value<string>("materialName") ?? "Default";
            int ret;

            if (shape == "circle")
            {
                double diameter = args.Value<double>("diameter");
                ret = sapModel.PropFrame.SetCircle(name, material, diameter);
            }
            else
            {
                double depth = args.Value<double>("depth");
                double width = args.Value<double>("width");
                ret = sapModel.PropFrame.SetRectangle(name, material, depth, width);
            }
            if (ret != 0) throw new ToolException($"PropFrame.Set{shape} returned error code {ret}.");

            return new { ok = true, name };
        }

        public object AssignFrameSection(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string frameName = args.Value<string>("frameName");
            string sectionName = args.Value<string>("sectionName");
            int ret = sapModel.FrameObj.SetSection(frameName, sectionName);
            if (ret != 0) throw new ToolException($"FrameObj.SetSection returned error code {ret}.");

            return new { ok = true };
        }
    }
}
