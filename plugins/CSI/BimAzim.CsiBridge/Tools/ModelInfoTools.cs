using Newtonsoft.Json.Linq;

namespace BimAzim.CsiBridge.Tools
{
    public sealed class ModelInfoTools
    {
        private readonly CsiConnection _connection;
        public ModelInfoTools(CsiConnection connection) => _connection = connection;

        public object GetModelInfo(JObject args)
        {
            _connection.RequireConnected();
            dynamic sapModel = _connection.SapModel;

            // VERIFY: GetModelFilename/GetModelFilepath are the standard OAPI calls for the open
            // file's name/path; both take a single bool (includePath) parameter on SAP2000/ETABS.
            string fileName = sapModel.GetModelFilename(false);
            string filePath = sapModel.GetModelFilepath();

            return new
            {
                connected = true,
                product = _connection.ProductName,
                objectProgId = _connection.ResolvedObjectProgId,
                fileName,
                filePath,
            };
        }
    }
}
