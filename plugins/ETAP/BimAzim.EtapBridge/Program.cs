using System;

namespace BimAzim.EtapBridge
{
    public static class Program
    {
        public static void Main(string[] args)
        {
            var port = GetPort();
            var connection = new EtapConnection();

            Console.WriteLine($"BIM-AZIM ETAP bridge starting on http://127.0.0.1:{port} ...");

            using (var server = new JsonHttpServer(port, () => new
            {
                connected = connection.IsConnected,
                engine = "etap",
                progId = connection.ResolvedProgId,
            }))
            {
                ToolRegistry.RegisterAll(server, connection);
                server.Start();

                Console.WriteLine(connection.IsConnected
                    ? "Connected to a running ETAP session."
                    : "Not connected yet — waiting. Start ETAP and open a project, then retry a tool call.");
                Console.WriteLine("Press Ctrl+C to stop.");

                var exit = new System.Threading.ManualResetEvent(false);
                Console.CancelKeyPress += (_, e) =>
                {
                    e.Cancel = true;
                    exit.Set();
                };
                exit.WaitOne();
            }
        }

        private static int GetPort()
        {
            var raw = Environment.GetEnvironmentVariable("BIMAZIM_ETAP_PORT");
            return int.TryParse(raw, out var port) ? port : 8102;
        }
    }
}
