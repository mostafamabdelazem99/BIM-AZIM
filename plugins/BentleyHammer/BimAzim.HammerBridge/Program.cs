using System;
using Newtonsoft.Json.Linq;

namespace BimAzim.HammerBridge
{
    /// <summary>
    /// Deliberately a skeleton, not a working bridge: Bentley HAMMER (transient/surge analysis,
    /// part of the OpenFlows suite) is automated through Bentley's own OpenFlows SDK, which — like
    /// Tekla's Open API — requires the real SDK installed just to compile against, and unlike
    /// CSI/Robot/ETAP/AGi32, I don't have even a rough recollection of its object model (class
    /// names, method shapes) solid enough to write plausible placeholder calls without them being
    /// pure fabrication. Rather than invent an API surface and label it "unverified" the way the
    /// COM bridges above do, this just serves /health honestly (always "not connected — not
    /// implemented") and every tool call returns a clear "needs the real SDK" error.
    ///
    /// To make this real: install Bentley's OpenFlows SDK, find the actual automation namespace in
    /// its own documentation, add a project reference the way plugins/Tekla does with
    /// TeklaStructuresBin, and replace GetModelInfo below with real calls.
    /// </summary>
    public static class Program
    {
        public static void Main(string[] args)
        {
            var port = GetPort();
            Console.WriteLine($"BIM-AZIM Bentley HAMMER bridge starting on http://127.0.0.1:{port} ...");
            Console.WriteLine("This is a documented skeleton, not a working integration — see this file's comment and plugins/BentleyHammer/README.md.");

            using (var server = new JsonHttpServer(port, () => new { connected = false, engine = "hammer", implemented = false }))
            {
                server.RegisterTool("get_model_info", args2 => throw new ToolException(
                    "Bentley HAMMER automation is not implemented — this bridge is a documented skeleton (no plausible OpenFlows SDK object model was available to build against honestly). See plugins/BentleyHammer/README.md."));
                server.Start();

                Console.WriteLine("Press Ctrl+C to stop.");
                var exit = new System.Threading.ManualResetEvent(false);
                Console.CancelKeyPress += (_, e) => { e.Cancel = true; exit.Set(); };
                exit.WaitOne();
            }
        }

        private static int GetPort()
        {
            var raw = Environment.GetEnvironmentVariable("BIMAZIM_HAMMER_PORT");
            return int.TryParse(raw, out var port) ? port : 8106;
        }
    }
}
