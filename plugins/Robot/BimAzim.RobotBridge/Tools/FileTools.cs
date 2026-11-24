using Newtonsoft.Json.Linq;

namespace BimAzim.RobotBridge.Tools
{
    public sealed class FileTools
    {
        private readonly RobotConnection _connection;
        public FileTools(RobotConnection connection) => _connection = connection;

        public object SaveFile(JObject args)
        {
            _connection.RequireConnected();
            dynamic project = _connection.Project;

            string path = args.Value<string>("path");
            // VERIFY: Project.SaveAs(path) for a new path, or Project.Save() to save to the
            // currently open .rtd file — matching the save/save-as split common across RobotOM
            // project samples.
            if (string.IsNullOrEmpty(path)) project.Save();
            else project.SaveAs(path);

            return new { ok = true };
        }

        public object OpenFile(JObject args)
        {
            _connection.RequireConnected();
            dynamic project = _connection.Project;

            string path = args.Value<string>("path");
            if (string.IsNullOrEmpty(path)) throw new ToolException("path is required.");

            // VERIFY: Project.Open(path) opens an existing .rtd project in the current session.
            project.Open(path);

            return new { ok = true, path };
        }
    }
}
