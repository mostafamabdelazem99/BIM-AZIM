using BimAzim.CsiBridge.Tools;

namespace BimAzim.CsiBridge
{
    /// <summary>Wires every tool name the MCP server's tools/sap2000.ts, etabs.ts, and safe.ts expect to its handler method.</summary>
    public static class ToolRegistry
    {
        public static void RegisterAll(JsonHttpServer server, CsiConnection connection)
        {
            var modelInfo = new ModelInfoTools(connection);
            var geometry = new GeometryTools(connection);
            var property = new PropertyTools(connection);
            var load = new LoadTools(connection);
            var analysis = new AnalysisTools(connection);
            var file = new FileTools(connection);

            server.RegisterTool("get_model_info", modelInfo.GetModelInfo);

            server.RegisterTool("add_point", geometry.AddPoint);
            server.RegisterTool("add_frame", geometry.AddFrame);
            server.RegisterTool("delete_objects", geometry.DeleteObjects);

            server.RegisterTool("define_material", property.DefineMaterial);
            server.RegisterTool("define_frame_section", property.DefineFrameSection);
            server.RegisterTool("assign_frame_section", property.AssignFrameSection);

            server.RegisterTool("define_load_pattern", load.DefineLoadPattern);
            server.RegisterTool("assign_point_load", load.AssignPointLoad);
            server.RegisterTool("assign_frame_load", load.AssignFrameLoad);

            server.RegisterTool("run_analysis", analysis.RunAnalysis);
            server.RegisterTool("get_joint_displacements", analysis.GetJointDisplacements);
            server.RegisterTool("get_frame_forces", analysis.GetFrameForces);
            server.RegisterTool("get_base_reactions", analysis.GetBaseReactions);

            server.RegisterTool("save_file", file.SaveFile);
            server.RegisterTool("open_file", file.OpenFile);
        }
    }
}
