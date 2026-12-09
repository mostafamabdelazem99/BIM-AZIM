using System;
using System.Collections.Generic;
using Autodesk.Revit.DB;
using Newtonsoft.Json.Linq;

namespace BimAzimPlugin.Core
{
    /// <summary>
    /// Builders Work Automation — Phase 1 (MEP Element Scanner) only.
    /// See docs/BUILDERS_WORK_PLAN.md for the full, honestly-scoped 9-phase plan: the solid-solid
    /// intersection engine, opening calculator, opening generator, tracking, dashboard, and AI
    /// layer are deliberately NOT in this file — this is the one piece nothing else can start
    /// without (real MEP geometry), built and shippable on its own.
    ///
    /// Reuses two already-proven patterns from elsewhere in this plugin rather than inventing new
    /// ones: <see cref="FederatedCollector"/> (same host+link collection GetLevels/GetFamilies
    /// already use, including the real GetTotalTransform()-based coordinate transform for linked
    /// elements) and the startPointFeet/endPointFeet JSON shape from GetStructuralFramingGeometry.
    ///
    /// Scope, honestly: Pipes and Ducts only (MEPCurve elements with a LocationCurve). Pipe/Duct
    /// Fittings, Cable Trays, and Conduits are explicitly deferred — fittings are usually
    /// FamilyInstance elements with a LocationPoint, not a LocationCurve, and need separate
    /// geometry handling (their actual solid, not a curve endpoint pair) that hasn't been built
    /// yet. Scanning them is Phase 6 in docs/BUILDERS_WORK_PLAN.md, not this pass.
    /// </summary>
    public static partial class CommandExecutor
    {
        private static readonly Dictionary<string, BuiltInCategory> BuildersWorkMepCategories =
            new Dictionary<string, BuiltInCategory>(StringComparer.OrdinalIgnoreCase)
            {
                ["Pipes"] = BuiltInCategory.OST_PipeCurves,
                ["Ducts"] = BuiltInCategory.OST_DuctCurves,
            };

        private static JToken ScanMepElements(Document doc, JObject parameters)
        {
            var requested = parameters["categories"]?.ToObject<string[]>() ?? new[] { "Pipes", "Ducts" };
            var levelFilter = parameters["levelName"]?.ToString();
            var includeLinks = parameters["includeLinks"]?.Value<bool>() ?? false;
            var linkNames = parameters["linkNames"]?.ToObject<string[]>();
            var limit = parameters["limit"]?.Value<int>() ?? 500;

            var scope = FederatedCollector.ParseScope(includeLinks, linkNames);
            var result = new JArray();
            var skippedNoCurve = 0;
            var unsupportedCategories = new List<string>();

            foreach (var catName in requested)
            {
                if (!BuildersWorkMepCategories.TryGetValue(catName, out var bic))
                {
                    unsupportedCategories.Add(catName);
                    continue;
                }

                foreach (var fe in FederatedCollector.Collect(doc, bic, scope, linkNames))
                {
                    if (result.Count >= limit) break;

                    if (!(fe.Element is MEPCurve mepCurve) || !(fe.Element.Location is LocationCurve lc))
                    {
                        skippedNoCurve++;
                        continue;
                    }

                    var levelName = GetMepElementLevelName(fe.SourceDocument, fe.Element);
                    if (!string.IsNullOrWhiteSpace(levelFilter)
                        && !string.Equals(levelName, levelFilter, StringComparison.OrdinalIgnoreCase))
                        continue;

                    var start = fe.WorldTransform.OfPoint(lc.Curve.GetEndPoint(0));
                    var end = fe.WorldTransform.OfPoint(lc.Curve.GetEndPoint(1));
                    var (shape, dim1Ft, dim2Ft) = GetMepProfile(mepCurve);
                    var typeElem = fe.SourceDocument.GetElement(fe.Element.GetTypeId());

                    var o = new JObject
                    {
                        ["namespacedId"] = fe.NamespacedId,
                        ["elementId"] = fe.Element.Id.Val(),
                        ["uniqueId"] = fe.Element.UniqueId,
                        ["category"] = catName,
                        ["familyName"] = (typeElem as ElementType)?.FamilyName ?? "",
                        ["typeName"] = typeElem?.Name ?? "",
                        ["levelName"] = levelName ?? "",
                        ["sourceModel"] = fe.SourceModel,
                        ["isFromLink"] = fe.IsFromLink,
                        ["shape"] = shape,
                    };
                    if (shape == "Round")
                    {
                        o["diameterMm"] = Math.Round(Compat.BbUnits.FromInternal(dim1Ft, Compat.BbUnits.Millimeters), 1);
                    }
                    else if (shape == "Rectangular" || shape == "Oval")
                    {
                        o["widthMm"] = Math.Round(Compat.BbUnits.FromInternal(dim1Ft, Compat.BbUnits.Millimeters), 1);
                        o["heightMm"] = Math.Round(Compat.BbUnits.FromInternal(dim2Ft, Compat.BbUnits.Millimeters), 1);
                    }
                    o["startPointFeet"] = new JObject { ["x"] = start.X, ["y"] = start.Y, ["z"] = start.Z };
                    o["endPointFeet"] = new JObject { ["x"] = end.X, ["y"] = end.Y, ["z"] = end.Z };
                    result.Add(o);
                }
            }

            return new JObject
            {
                ["count"] = result.Count,
                ["skippedNoLocationCurve"] = skippedNoCurve,
                ["unsupportedCategories"] = new JArray(unsupportedCategories),
                ["unitsNote"] = "Points are in Revit internal units (decimal feet), already in host-model " +
                    "coordinates (transformed from link space via the link's own GetTotalTransform() when " +
                    "isFromLink is true). Diameter/width/height are in millimeters.",
                ["scopeNote"] = "Pipes and Ducts only — Pipe/Duct Fittings, Cable Trays, and Conduits are a " +
                    "documented follow-up, see docs/BUILDERS_WORK_PLAN.md Phase 6.",
                ["elements"] = result,
            };
        }

        /// <summary>MEP curve's Reference Level name, or null if it has none.</summary>
        private static string GetMepElementLevelName(Document sourceDoc, Element elem)
        {
            try
            {
                var p = elem.get_Parameter(BuiltInParameter.RBS_START_LEVEL_PARAM)
                    ?? elem.get_Parameter(BuiltInParameter.SCHEDULE_LEVEL_PARAM);
                if (p != null && p.HasValue && sourceDoc.GetElement(p.AsElementId()) is Level level)
                    return level.Name;
            }
            catch { /* best-effort — a missing/unexpected parameter just means no level name */ }
            return null;
        }

        /// <summary>
        /// Shape + size straight from the MEPCurve's own connector (the standard, robust way to
        /// read this — built-in size parameters vary by shape and aren't always present, but every
        /// pipe/duct has at least one connector). dim1 is diameter for Round, width for
        /// Rectangular/Oval; dim2 is height for Rectangular/Oval, 0 for Round. Feet, not mm —
        /// converted at the call site.
        /// </summary>
        private static (string shape, double dim1, double dim2) GetMepProfile(MEPCurve curve)
        {
            try
            {
                var connectors = curve.ConnectorManager?.Connectors;
                if (connectors != null)
                {
                    foreach (Connector c in connectors)
                    {
                        switch (c.Shape)
                        {
                            case ConnectorProfileType.Round: return ("Round", c.Radius * 2.0, 0);
                            case ConnectorProfileType.Rectangular: return ("Rectangular", c.Width, c.Height);
                            case ConnectorProfileType.Oval: return ("Oval", c.Width, c.Height);
                        }
                    }
                }
            }
            catch { /* best-effort — fall through to Unknown */ }
            return ("Unknown", 0, 0);
        }
    }
}
