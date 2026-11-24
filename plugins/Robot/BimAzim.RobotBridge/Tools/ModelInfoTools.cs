using Newtonsoft.Json.Linq;

namespace BimAzim.RobotBridge.Tools
{
    public sealed class ModelInfoTools
    {
        private readonly RobotConnection _connection;
        public ModelInfoTools(RobotConnection connection) => _connection = connection;

        public object GetModelInfo(JObject args)
        {
            _connection.RequireConnected();
            dynamic project = _connection.Project;
            dynamic structure = _connection.Structure;

            // VERIFY: IRobotProject.FileName / Structure.Nodes.Count / Structure.Bars.Count are the
            // standard RobotOM reads for identifying the open project and its rough size.
            string fileName = project.FileName;

            return new
            {
                connected = true,
                fileName,
                nodeCount = (int)structure.Nodes.Count,
                barCount = (int)structure.Bars.Count,
            };
        }
    }
}
