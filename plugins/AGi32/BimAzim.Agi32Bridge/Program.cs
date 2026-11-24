using System;

namespace BimAzim.Agi32Bridge
{
    public static class Program
    {
        public static void Main(string[] args)
        {
            var port = GetPort();
            var connection = new Agi32Connection();

            Console.WriteLine($"BIM-AZIM AGi32 bridge starting on http://127.0.0.1:{port} ...");

            using (var server = new JsonHttpServer(port, () => new
            {
                connected = connection.IsConnected,
                engine = "agi32",
                progId = connection.ResolvedProgId,
            }))
            {
                ToolRegistry.RegisterAll(server, connection);
                server.Start();

                Console.WriteLine(connection.IsConnected
                    ? "Connected to a running AGi32 session."
                    : "Not connected yet — waiting. Start AGi32 and open a project, then retry a tool call.");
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
            var raw = Environment.GetEnvironmentVariable("BIMAZIM_AGI32_PORT");
            return int.TryParse(raw, out var port) ? port : 8105;
        }
    }
}
