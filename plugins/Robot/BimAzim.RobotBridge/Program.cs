using System;

namespace BimAzim.RobotBridge
{
    public static class Program
    {
        public static void Main(string[] args)
        {
            var port = GetPort();
            var connection = new RobotConnection();

            Console.WriteLine($"BIM-AZIM Robot bridge starting on http://127.0.0.1:{port} ...");

            using (var server = new JsonHttpServer(port, () => new
            {
                connected = connection.IsConnected,
                engine = "robot",
            }))
            {
                ToolRegistry.RegisterAll(server, connection);
                server.Start();

                Console.WriteLine(connection.IsConnected
                    ? "Connected to a running Robot Structural Analysis session."
                    : "Not connected yet — waiting. Start Robot Structural Analysis and open a project, then retry a tool call.");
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
            var raw = Environment.GetEnvironmentVariable("BIMAZIM_ROBOT_PORT");
            return int.TryParse(raw, out var port) ? port : 8100;
        }
    }
}
