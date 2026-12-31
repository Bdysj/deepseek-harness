// Compile with the .NET Framework csc.exe /target:winexe. The test window has no external effects.
using System;
using System.Drawing;
using System.Windows.Forms;

sealed class NativeControlProbe : Form
{
    protected override bool ShowWithoutActivation { get { return true; } }

    [STAThread]
    static void Main()
    {
        var window = new NativeControlProbe { Text = "DSH NativeControlProbe", Width = 400, Height = 200 };
        var read = new Button { Text = "Read inventory", Name = "inventory", Top = 15, Left = 20, Width = 170, Height = 36 };
        var inventory = new Label { Text = "Ready", Left = 20, Top = 63, Width = 300 };
        var draft = new TextBox { Left = 20, Top = 98, Width = 330, Name = "draft" };
        read.Click += (sender, args) => { inventory.Text = "A102 available 32 minimum 50"; };
        // A painted target has no button or default accessibility action.
        var target = new Rectangle(230, 15, 92, 36);
        window.Paint += (sender, args) => { args.Graphics.FillRectangle(Brushes.Magenta, target); };
        window.MouseDown += (sender, args) =>
        {
            if (!target.Contains(args.Location)) return;
            inventory.Text = target.Contains(window.PointToClient(Cursor.Position))
                ? "Pointer on target" : "Window click without pointer";
        };
        window.Controls.AddRange(new Control[] { read, inventory, draft });
        Application.Run(window);
    }
}
