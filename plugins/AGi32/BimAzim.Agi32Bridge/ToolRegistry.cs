using BimAzim.Agi32Bridge.Tools;

namespace BimAzim.Agi32Bridge
{
    public static class ToolRegistry
    {
        public static void RegisterAll(JsonHttpServer server, Agi32Connection connection)
        {
            var calc = new CalculationTools(connection);
            server.RegisterTool("get_model_info", calc.GetModelInfo);
            server.RegisterTool("run_calculation", calc.RunCalculation);
        }
    }
}
