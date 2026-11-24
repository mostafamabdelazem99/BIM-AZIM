using System;

namespace BimAzim.CsiBridge
{
    /// <summary>
    /// One bridge process serves exactly one CSI product (SAP2000, ETABS, or SAFE), chosen via the
    /// BIMAZIM_CSI_PRODUCT environment variable — "sap2000" (default), "etabs", or "safe" — each on
    /// its own fixed port so the MCP server can run bridges for multiple products side by side.
    /// </summary>
    public static class Program
    {
        public static void Main(string[] args)
        {
            var product = GetProduct();
            var port = GetPort(product);
            var connection = new CsiConnection(product);

            Console.WriteLine($"BIM-AZIM {product} bridge starting on http://127.0.0.1:{port} ...");

            using (var server = new JsonHttpServer(port, () => new
            {
                connected = connection.IsConnected,
                engine = product.ToString().ToLowerInvariant(),
                objectProgId = connection.ResolvedObjectProgId,
            }))
            {
                ToolRegistry.RegisterAll(server, connection);
                server.Start();

                Console.WriteLine(connection.IsConnected
                    ? $"Connected to a running {product} session."
                    : $"Not connected yet — waiting. Start {product} and open a model, then retry a tool call.");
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

        private static CsiProduct GetProduct()
        {
            var raw = Environment.GetEnvironmentVariable("BIMAZIM_CSI_PRODUCT");
            if (string.Equals(raw, "etabs", StringComparison.OrdinalIgnoreCase)) return CsiProduct.Etabs;
            if (string.Equals(raw, "safe", StringComparison.OrdinalIgnoreCase)) return CsiProduct.Safe;
            return CsiProduct.Sap2000;
        }

        private static int GetPort(CsiProduct product)
        {
            var raw = Environment.GetEnvironmentVariable("BIMAZIM_CSI_PORT");
            if (int.TryParse(raw, out var port)) return port;

            switch (product)
            {
                case CsiProduct.Etabs: return 8098;
                case CsiProduct.Safe: return 8099;
                default: return 8097;
            }
        }
    }
}
