using Newtonsoft.Json.Linq;

namespace BimAzim.RobotBridge.Tools
{
    /// <summary>Run calculation and read displacement/reaction results via Robot's results API.</summary>
    public sealed class AnalysisTools
    {
        private readonly RobotConnection _connection;
        public AnalysisTools(RobotConnection connection) => _connection = connection;

        public object RunAnalysis(JObject args)
        {
            _connection.RequireConnected();
            dynamic application = _connection.Project;

            // VERIFY: Project.CalcEngine.Calculate() is the documented RobotOM call to run the
            // structural calculation on the active project; some versions expose this as
            // Project.Structure.Calc() instead — if Calculate() isn't found, try that form.
            application.CalcEngine.Calculate();

            return new { ok = true };
        }

        public object GetNodeDisplacements(JObject args)
        {
            _connection.RequireConnected();
            dynamic structure = _connection.Structure;

            int caseNumber = args.Value<int>("caseNumber");
            int nodeNumber = args.Value<int>("nodeNumber");

            // VERIFY: Structure.Results.Nodes.Displacements.Value(nodeNumber, caseNumber) returning
            // an IRobotDisplacementData-shaped object with UX/UY/UZ/RX/RY/RZ members is the
            // documented RobotOM results access pattern — simpler than CSI's ref-array-out-param
            // Results.* calls (no dynamic-COM-array risk here), but unconfirmed against a live
            // Robot install.
            dynamic displacement = structure.Results.Nodes.Displacements.Value(nodeNumber, caseNumber);

            return new
            {
                ok = true,
                nodeNumber,
                ux = (double)displacement.UX, uy = (double)displacement.UY, uz = (double)displacement.UZ,
                rx = (double)displacement.RX, ry = (double)displacement.RY, rz = (double)displacement.RZ,
            };
        }

        public object GetBarForces(JObject args)
        {
            _connection.RequireConnected();
            dynamic structure = _connection.Structure;

            int caseNumber = args.Value<int>("caseNumber");
            int barNumber = args.Value<int>("barNumber");
            double position = args.Value<double?>("position") ?? 0.0; // 0..1 along the bar

            // VERIFY: Structure.Results.Bars.Forces.Value(barNumber, position, caseNumber) returning
            // an IRobotBarForceData-shaped object with FX/FY/FZ/MX/MY/MZ members.
            dynamic force = structure.Results.Bars.Forces.Value(barNumber, position, caseNumber);

            return new
            {
                ok = true,
                barNumber,
                position,
                fx = (double)force.FX, fy = (double)force.FY, fz = (double)force.FZ,
                mx = (double)force.MX, my = (double)force.MY, mz = (double)force.MZ,
            };
        }

        public object GetNodeReactions(JObject args)
        {
            _connection.RequireConnected();
            dynamic structure = _connection.Structure;

            int caseNumber = args.Value<int>("caseNumber");
            int nodeNumber = args.Value<int>("nodeNumber");

            // VERIFY: Structure.Results.Nodes.Reactions.Value(nodeNumber, caseNumber) — same shape
            // as displacements above, for support reaction forces/moments.
            dynamic reaction = structure.Results.Nodes.Reactions.Value(nodeNumber, caseNumber);

            return new
            {
                ok = true,
                nodeNumber,
                fx = (double)reaction.FX, fy = (double)reaction.FY, fz = (double)reaction.FZ,
                mx = (double)reaction.MX, my = (double)reaction.MY, mz = (double)reaction.MZ,
            };
        }
    }
}
