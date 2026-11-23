using System;
using System.Windows.Forms;
using Autodesk.Navisworks.Api.Plugins;
using BimAzimNavisPlugin.Core;
using BimAzimNavisPlugin.UI;

namespace BimAzimNavisPlugin
{
    /// <summary>
    /// "BIM-AZIM Access" ribbon button (Add-ins tab). Opens the access status dialog — see
    /// plugins/Revit/BimAzimPlugin/UI/AccessWindow.cs for the equivalent on the Revit side.
    /// </summary>
    [Plugin("BimAzimAccess", "BAZM",
        DisplayName = "BIM-AZIM Access",
        ToolTip = "Check whether this computer is approved to use BIM-AZIM.")]
    [AddInPlugin(AddInLocation.AddIn, Icon = "icon16.ico", LargeIcon = "icon32.ico")]
    public class AccessPlugin : AddInPlugin
    {
        public override int Execute(string[] parameters)
        {
            try
            {
                using (var form = new AccessForm()) form.ShowDialog();
                return 0;
            }
            catch (Exception ex)
            {
                NavisLogger.LogError("BIM-AZIM Access button failed", ex);
                MessageBox.Show(ex.Message, "BIM-AZIM — Access", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }
    }
}
