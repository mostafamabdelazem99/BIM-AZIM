using Newtonsoft.Json.Linq;

namespace BimAzim.CsiBridge.Tools
{
    /// <summary>Open/save the model file via SapModel.File.</summary>
    public sealed class FileTools
    {
        private readonly CsiConnection _connection;
        public FileTools(CsiConnection connection) => _connection = connection;

        public object SaveFile(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string path = args.Value<string>("path");
            // VERIFY: File.Save(FileName) — passing "" saves to the currently open path on
            // SAP2000/ETABS; SAFE's File.Save may require a non-empty path on first save.
            int ret = string.IsNullOrEmpty(path) ? sapModel.File.Save() : sapModel.File.Save(path);
            if (ret != 0) throw new ToolException($"File.Save returned error code {ret}.");

            return new { ok = true };
        }

        public object OpenFile(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            string path = args.Value<string>("path");
            if (string.IsNullOrEmpty(path)) throw new ToolException("path is required.");

            // VERIFY: File.OpenFile(FileName) opens an existing model of the matching type
            // (.sdb for SAP2000/ETABS, .fdb for SAFE) in the current session.
            int ret = sapModel.File.OpenFile(path);
            if (ret != 0) throw new ToolException($"File.OpenFile returned error code {ret}.");

            return new { ok = true, path };
        }
    }
}
