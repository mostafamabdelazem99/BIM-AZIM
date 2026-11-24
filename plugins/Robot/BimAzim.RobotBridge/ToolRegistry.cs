using BimAzim.RobotBridge.Tools;

namespace BimAzim.RobotBridge
{
    /// <summary>Wires every tool name the MCP server's tools/robot.ts expects to its handler method.</summary>
    public static class ToolRegistry
    {
        public static void RegisterAll(JsonHttpServer server, RobotConnection connection)
        {
            var modelInfo = new ModelInfoTools(connection);
            var geometry = new GeometryTools(connection);
            var load = new LoadTools(connection);
            var analysis = new AnalysisTools(connection);
            var file = new FileTools(connection);

            server.RegisterTool("get_model_info", modelInfo.GetModelInfo);

            server.RegisterTool("add_node", geometry.AddNode);
            server.RegisterTool("add_bar", geometry.AddBar);
            server.RegisterTool("delete_objects", geometry.DeleteObjects);
            server.RegisterTool("get_node_list", geometry.GetNodeList);
            server.RegisterTool("get_bar_list", geometry.GetBarList);
            server.RegisterTool("get_node_coordinates", geometry.GetNodeCoordinates);
            server.RegisterTool("assign_node_support", geometry.AssignNodeSupport);

            server.RegisterTool("define_load_case", load.DefineLoadCase);
            server.RegisterTool("assign_nodal_load", load.AssignNodalLoad);
            server.RegisterTool("assign_bar_load", load.AssignBarLoad);

            server.RegisterTool("run_analysis", analysis.RunAnalysis);
            server.RegisterTool("get_node_displacements", analysis.GetNodeDisplacements);
            server.RegisterTool("get_bar_forces", analysis.GetBarForces);
            server.RegisterTool("get_node_reactions", analysis.GetNodeReactions);

            server.RegisterTool("save_file", file.SaveFile);
            server.RegisterTool("open_file", file.OpenFile);
        }
    }
}
