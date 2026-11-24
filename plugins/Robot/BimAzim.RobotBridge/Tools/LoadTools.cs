using Newtonsoft.Json.Linq;

namespace BimAzim.RobotBridge.Tools
{
    /// <summary>Load case definition and nodal/bar load assignment via Structure.Cases/Loads.</summary>
    public sealed class LoadTools
    {
        private readonly RobotConnection _connection;
        public LoadTools(RobotConnection connection) => _connection = connection;

        // VERIFY: IRobotCaseNature — 0=Permanent (Dead), 1=Imposed (Live), 4=Wind, 6=Seismic on the
        // versions this was checked against historically; confirm against RobotOM's enum reference
        // (IRobotCaseNature) for your installed version if Cases.CreateSimple fails.
        private static readonly System.Collections.Generic.Dictionary<string, int> CaseNatures = new System.Collections.Generic.Dictionary<string, int>(System.StringComparer.OrdinalIgnoreCase)
        {
            ["Dead"] = 0,
            ["Live"] = 1,
            ["Wind"] = 4,
            ["Seismic"] = 6,
        };

        public object DefineLoadCase(JObject args)
        {
            _connection.RequireConnected();
            dynamic structure = _connection.Structure;

            int number = args.Value<int>("number");
            string name = args.Value<string>("name");
            string natureName = args.Value<string>("nature") ?? "Live";
            if (!CaseNatures.TryGetValue(natureName, out var nature))
                throw new ToolException($"Unknown nature '{natureName}'. Expected one of: {string.Join(", ", CaseNatures.Keys)}.");

            // VERIFY: Cases.CreateSimple(Number, Name, Nature, Analyse type) — Analyse type 0 is
            // IRobotCaseAnalyzeType.I_CAT_STATIC_LINEAR, RobotOM's standard linear-static case.
            structure.Cases.CreateSimple(number, name, nature, 0);

            return new { ok = true, number, name };
        }

        public object AssignNodalLoad(JObject args)
        {
            _connection.RequireConnected();
            dynamic structure = _connection.Structure;

            int caseNumber = args.Value<int>("caseNumber");
            int nodeNumber = args.Value<int>("nodeNumber");
            var force = (JObject)args["force"];

            dynamic caseObj = structure.Cases.Get(caseNumber);
            // VERIFY: Case.Records.New(IRobotLoadRecordType.I_LRT_NODE_FORCE) then setting the
            // record's ObjectList and its FX/FY/FZ/MX/MY/MZ data fields is the documented RobotOM
            // pattern for a nodal concentrated force; the exact record-data indexer constants
            // (IRobotNodeForceRecordValues) are the genuinely uncertain part here.
            dynamic record = caseObj.Records.New(1 /* I_LRT_NODE_FORCE */);
            record.Objects.New();
            record.Objects.Add(nodeNumber);
            record.SetValue(0 /* I_NFRV_FX */, force?.Value<double?>("fx") ?? 0);
            record.SetValue(1 /* I_NFRV_FY */, force?.Value<double?>("fy") ?? 0);
            record.SetValue(2 /* I_NFRV_FZ */, force?.Value<double?>("fz") ?? 0);

            return new { ok = true };
        }

        public object AssignBarLoad(JObject args)
        {
            _connection.RequireConnected();
            dynamic structure = _connection.Structure;

            int caseNumber = args.Value<int>("caseNumber");
            int barNumber = args.Value<int>("barNumber");
            double valuePerLength = args.Value<double>("valuePerLength");

            dynamic caseObj = structure.Cases.Get(caseNumber);
            // VERIFY: I_LRT_BAR_UNIFORM for a uniformly distributed bar load; PZ (index 2) is the
            // commonly used "gravity direction, local/global Z" component in RobotOM samples —
            // confirm the exact IRobotBarUniformRecordValues indices for your version.
            dynamic record = caseObj.Records.New(3 /* I_LRT_BAR_UNIFORM */);
            record.Objects.New();
            record.Objects.Add(barNumber);
            record.SetValue(2 /* I_BURV_PZ */, valuePerLength);

            return new { ok = true };
        }
    }
}
