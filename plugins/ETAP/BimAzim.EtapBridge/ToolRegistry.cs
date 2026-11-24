using BimAzim.EtapBridge.Tools;

namespace BimAzim.EtapBridge
{
    public static class ToolRegistry
    {
        public static void RegisterAll(JsonHttpServer server, EtapConnection connection)
        {
            var study = new StudyTools(connection);

            server.RegisterTool("get_model_info", study.GetModelInfo);
            server.RegisterTool("run_load_flow", study.RunLoadFlow);
            server.RegisterTool("run_short_circuit", study.RunShortCircuit);
            server.RegisterTool("get_bus_result", study.GetBusResult);
        }
    }
}
