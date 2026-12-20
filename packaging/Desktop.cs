// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("SINGROOM")]
[assembly: AssemblyProduct("SINGROOM")]
[assembly: AssemblyDescription("SINGROOM")]

internal static class Desktop
{
    [STAThread]
    private static void Main(string[] startupArguments)
    {
        Application.EnableVisualStyles();
        var home = AppDomain.CurrentDomain.BaseDirectory;
        string identity;
        using (var sha = SHA256.Create())
            identity = Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(home.ToUpperInvariant())));
        bool first;
        using (var mutex = new Mutex(true, "Local\\SINGROOM-" + identity.Substring(0, 20).Replace('/', '_'), out first))
        {
            if (!first)
            {
                MessageBox.Show("SINGROOMを終了してからやり直してください。", "SINGROOM");
                return;
            }
            var app = Path.Combine(home, "app");
            var port = Environment.GetEnvironmentVariable("SINGROOM_PORT") ?? "18765";
            try
            {
                if (Array.IndexOf(startupArguments, "--data") >= 0)
                {
                    Transfer(app);
                    return;
                }
                using (var form = new Form())
                {
                    form.Text = "SINGROOM";
                    form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                    form.StartPosition = FormStartPosition.CenterScreen;
                    form.FormBorderStyle = FormBorderStyle.FixedDialog;
                    form.MaximizeBox = false;
                    form.ClientSize = new Size(340, 84);
                    var buttons = new FlowLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(12) };
                    var open = new Button { Text = "画面を開く", Width = 148, Height = 44 };
                    var quit = new Button { Text = "終了", Width = 148, Height = 44 };
                    buttons.Controls.Add(open);
                    buttons.Controls.Add(quit);
                    form.Controls.Add(buttons);
                    form.Shown += (sender, args) =>
                    {
                        Run(Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe"),
                            "-NoProfile -ExecutionPolicy Bypass -File \"" + Path.Combine(app, "launch.ps1") + "\"", app);
                    };
                    open.Click += (sender, args) => Run(Path.Combine(app, "runtime", "node.exe"),
                        "\"" + Path.Combine(app, "update-windows.mjs") + "\" --open-browser " + port, app);
                    quit.Click += (sender, args) => form.Close();
                    Application.Run(form);
                }
            }
            catch (Exception error)
            {
                MessageBox.Show(error.Message, "SINGROOM", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }

    private static void Transfer(string root)
    {
        var choice = MessageBox.Show("はい：データを書き出す\nいいえ：データを取り込む", "SINGROOM データ移行",
            MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
        if (choice == DialogResult.Cancel) return;
        var export = choice == DialogResult.Yes;
        using (FileDialog dialog = export ? (FileDialog)new SaveFileDialog() : new OpenFileDialog())
        {
            dialog.Filter = "SINGROOM データZIP (*.zip)|*.zip";
            dialog.FileName = export ? "SINGROOM-UserData.zip" : "";
            if (dialog.ShowDialog() != DialogResult.OK) return;
            if (!export && MessageBox.Show("現在のデータを退避し、選択したZIPのデータに切り替えます。",
                    "SINGROOM", MessageBoxButtons.OKCancel, MessageBoxIcon.Warning) != DialogResult.OK) return;
            var node = Path.Combine(root, "runtime", "node.exe");
            var info = new ProcessStartInfo(node,
                "\"" + Path.Combine(root, "data-transfer.mjs") + "\" " +
                (export ? "export" : "import") + " \"" + dialog.FileName + "\"") {
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true
            };
            using (var process = Process.Start(info))
            {
                process.WaitForExit();
                MessageBox.Show(process.ExitCode == 0 ? "データ移行が完了しました。" :
                    "処理に失敗しました。ZIPの形式、空き容量、ファイルの権限を確認してください。", "SINGROOM");
            }
        }
    }

    private static void Run(string file, string arguments, string root)
    {
        var info = new ProcessStartInfo(file, arguments) {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = root
        };
        info.EnvironmentVariables["SINGROOM_DESKTOP_PID"] = Process.GetCurrentProcess().Id.ToString();
        using (var child = Process.Start(info)) { }
    }
}
