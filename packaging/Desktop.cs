// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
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
                Environment.ExitCode = 1;
                MessageBox.Show("SINGROOMを終了してからやり直してください。", "SINGROOM");
                return;
            }
            var app = Path.Combine(home, "app");
            try
            {
                if (Array.IndexOf(startupArguments, "--remove-data") >= 0)
                {
                    var data = Path.Combine(home, "UserData");
                    if (Directory.Exists(data))
                    {
                        for (var parent = Directory.GetParent(data); parent != null; parent = parent.Parent)
                            RequireOrdinaryPath(parent.FullName);
                        CheckDirectory(data);
                        Directory.Delete(data, true);
                    }
                    return;
                }
                if (Array.IndexOf(startupArguments, "--data") >= 0)
                {
                    Transfer(app);
                    return;
                }
                Run(Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe"),
                    "-NoProfile -ExecutionPolicy Bypass -File \"" + Path.Combine(app, "launch.ps1") + "\"", app);
            }
            catch (Exception error)
            {
                MessageBox.Show(error.Message, "SINGROOM", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Environment.ExitCode = 1;
            }
        }
    }

    private static void RequireOrdinaryPath(string path)
    {
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("UserData contains a linked path. The data was kept.");
    }

    private static void CheckDirectory(string folder)
    {
        RequireOrdinaryPath(folder);
        foreach (var entry in Directory.EnumerateFileSystemEntries(folder))
        {
            RequireOrdinaryPath(entry);
            if (Directory.Exists(entry)) CheckDirectory(entry);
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
        using (var child = Process.Start(info)) child.WaitForExit();
    }
}
