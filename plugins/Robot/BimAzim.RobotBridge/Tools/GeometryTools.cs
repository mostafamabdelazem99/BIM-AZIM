using Newtonsoft.Json.Linq;

namespace BimAzim.RobotBridge.Tools
{
    /// <summary>Node (joint) and bar (beam/column) creation against Structure.Nodes/Structure.Bars.</summary>
    public sealed class GeometryTools
    {
        private readonly RobotConnection _connection;
        public GeometryTools(RobotConnection connection) => _connection = connection;

        public object AddNode(JObject args)
        {
            _connection.RequireConnected();
            dynamic structure = _connection.Structure;

            int number = args.Value<int?>("number") ?? NextNodeNumber(structure);
            double x = args.Value<double>("x");
            double y = args.Value<double>("y");
            double z = args.Value<double>("z");

            // VERIFY: Structure.Nodes.Create(Number, X, Y, Z) is RobotOM's documented node-creation
            // call; node numbers are caller-assigned integers (no auto-naming like CSI's ref-string
            // output params), so NextNodeNumber() below just picks the next unused one if omitted.
            structure.Nodes.Create(number, x, y, z);

            return new { ok = true, number };
        }

        public object AddBar(JObject args)
        {
            _connection.RequireConnected();
            dynamic structure = _connection.Structure;

            int number = args.Value<int?>("number") ?? NextBarNumber(structure);
            int startNode = args.Value<int>("startNode");
            int endNode = args.Value<int>("endNode");

            // VERIFY: Structure.Bars.Create(Number, StartNode, EndNode) is RobotOM's documented
            // bar-creation call, referencing existing node numbers rather than raw coordinates.
            structure.Bars.Create(number, startNode, endNode);

            string sectionName = args.Value<string>("sectionName");
            if (!string.IsNullOrEmpty(sectionName))
            {
                dynamic bar = structure.Bars.Get(number);
                bar.SetLabel(0 /* IRobotLabelType.I_LT_BAR_SECTION */, sectionName);
            }

            return new { ok = true, number };
        }

        public object DeleteObjects(JObject args)
        {
            _connection.RequireConnected();
            dynamic structure = _connection.Structure;

            int deleted = 0;
            foreach (var token in (JArray)args["nodeNumbers"] ?? new JArray())
            {
                structure.Nodes.Delete((int)token);
                deleted++;
            }
            foreach (var token in (JArray)args["barNumbers"] ?? new JArray())
            {
                structure.Bars.Delete((int)token);
                deleted++;
            }
            return new { ok = true, deletedCount = deleted };
        }

        // VERIFY: no RobotOM "next free number" helper is assumed here — this just linearly scans
        // from 1 using Nodes/Bars.Exist(n), which is simple but O(n) per call; fine for the modest
        // model sizes this bridge is meant for.
        private static int NextNodeNumber(dynamic structure)
        {
            int n = 1;
            while ((bool)structure.Nodes.Exist(n)) n++;
            return n;
        }

        private static int NextBarNumber(dynamic structure)
        {
            int n = 1;
            while ((bool)structure.Bars.Exist(n)) n++;
            return n;
        }
    }
}
