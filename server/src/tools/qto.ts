import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { withAudit } from "./types.js";

/**
 * 5D quantity takeoff + cost: pairs a quantity list (typically read out of Revit via
 * revit_get_elements / revit_create_schedule / revit_export_schedule, or any other engine's
 * element/quantity data) with a unit-rate table, and returns a priced bill of quantities.
 *
 * Deliberately pure computation, no engine access of its own — the AI reads quantities from
 * whichever engine via its existing tools, supplies a rate table (from an Excel sheet via
 * office_read_excel_workbook, a CSV the user pastes, or typed inline), and this just does the
 * join + multiply + sum. The result can then be handed to office_create_excel_workbook to produce
 * a real priced BOQ file — this tool doesn't write files itself, to keep it a single clear
 * responsibility.
 *
 * Matching quantity items to rates by name is inherently fuzzy (a Revit type name like
 * "HEA200 - Steel Beam" won't exactly match a rate-sheet row named "HEA200"), so both "exact" and
 * "contains" matching are supported — "contains" treats a rate name as a substring to look for in
 * the item name, case-insensitive.
 */
export function registerQtoTools(server: McpServer) {
  server.tool(
    "bimazim_price_schedule",
    "Pair a quantity takeoff (item name + quantity, from any engine's schedule/element export) with a unit-rate " +
      "table and return a priced bill of quantities — per-item cost, unmatched items flagged, and totals grouped " +
      "by currency. Pure computation; pass the result to office_create_excel_workbook to produce a real priced " +
      "BOQ file.",
    {
      items: z.array(z.object({
        name: z.string().describe("Item/type name, e.g. a Revit family-and-type string or a material name."),
        quantity: z.number(),
        unit: z.string().optional().describe("Unit of measure, e.g. \"m\", \"m2\", \"ea\" — carried through for display only."),
      })).min(1),
      rates: z.array(z.object({
        name: z.string().describe("Rate-sheet item name to match against — exact or substring, per matchMode."),
        unitRate: z.number(),
        currency: z.string().default("USD"),
      })).min(1),
      matchMode: z.enum(["exact", "contains"]).default("exact")
        .describe("\"exact\" requires an identical name (case-insensitive); \"contains\" matches if the rate name appears anywhere in the item name."),
    },
    withAudit("bimazim_price_schedule", async ({ items, rates, matchMode }) => {
      const priced: { name: string; quantity: number; unit?: string; matchedRate?: string; unitRate?: number; cost?: number; currency?: string }[] = [];
      const unmatched: string[] = [];
      const totalsByCurrency: Record<string, number> = {};

      for (const item of items) {
        const itemNameLower = item.name.toLowerCase();
        const rate = rates.find((r) => {
          const rateNameLower = r.name.toLowerCase();
          return matchMode === "exact" ? rateNameLower === itemNameLower : itemNameLower.includes(rateNameLower);
        });

        if (!rate) {
          unmatched.push(item.name);
          priced.push({ name: item.name, quantity: item.quantity, unit: item.unit });
          continue;
        }

        const cost = item.quantity * rate.unitRate;
        totalsByCurrency[rate.currency] = (totalsByCurrency[rate.currency] ?? 0) + cost;
        priced.push({
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
          matchedRate: rate.name,
          unitRate: rate.unitRate,
          cost,
          currency: rate.currency,
        });
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                ok: unmatched.length === 0,
                itemCount: items.length,
                matchedCount: items.length - unmatched.length,
                unmatchedCount: unmatched.length,
                unmatchedItems: unmatched,
                totalsByCurrency,
                priced,
              },
              null,
              2,
            ),
          },
        ],
      };
    }),
  );
}
