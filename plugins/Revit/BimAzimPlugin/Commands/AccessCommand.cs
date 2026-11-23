using Autodesk.Revit.Attributes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using BimAzimPlugin.Core;
using BimAzimPlugin.UI;

namespace BimAzimPlugin.Commands
{
    /// <summary>External command for the "BIM-AZIM Access" ribbon button. Opens the access status dialog.</summary>
    [Transaction(TransactionMode.Manual)]
    public class AccessCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData commandData, ref string message, ElementSet elements)
        {
            try
            {
                var window = new AccessWindow();
                window.ShowDialog();
                return Result.Succeeded;
            }
            catch (System.Exception ex)
            {
                Logger.LogError("Access command failed", ex);
                message = ex.Message;
                return Result.Failed;
            }
        }
    }
}
