using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

internal static class Launcher
{
    private const int DefaultPort = 47361;
    private const string AppTitle = "RuneScape 3 Asset Studio by TigerFang";
    private const string HealthMarker = "rune-asset-studio-desktop/2";

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length == 3 && args[0] == "--save-blend")
        {
            try { return SaveBlenderProject(args[1], args[2]); }
            catch (Exception error) { Console.Error.WriteLine(error.Message); return 1; }
        }

        try
        {
            string folder = AppDomain.CurrentDomain.BaseDirectory;
            string portSetting = Environment.GetEnvironmentVariable("RUNE_STUDIO_PORT");
            int port = DefaultPort;
            if (!String.IsNullOrEmpty(portSetting) &&
                (!Int32.TryParse(portSetting, out port) || port < 1024 || port > 65535))
                throw new InvalidOperationException("RUNE_STUDIO_PORT must be between 1024 and 65535.");

            string url = "http://127.0.0.1:" + port + "/";
            if (!ServerIsRunning(url))
                StartServer(folder, port, url);
            OpenAppWindow(url);
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    // The loopback service uses a separate invocation so the dialog runs on an STA thread.
    private static int SaveBlenderProject(string source, string suggestedName)
    {
        using (var dialog = new SaveFileDialog {
            Title = "Save Blender project",
            Filter = "Blender project (*.blend)|*.blend",
            DefaultExt = "blend",
            AddExtension = true,
            CheckPathExists = true,
            OverwritePrompt = true,
            RestoreDirectory = true,
            FileName = suggestedName
        })
        using (var owner = new Form {
            Text = "RuneScape 3 Asset Studio export",
            StartPosition = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog,
            ControlBox = false,
            TopMost = true,
            Width = 320,
            Height = 96
        })
        {
            owner.Show();
            if (dialog.ShowDialog(owner) != DialogResult.OK) return 2;
            PublishProject(source, dialog.FileName);
            Console.OutputEncoding = new System.Text.UTF8Encoding(false);
            Console.WriteLine(Path.GetFileName(dialog.FileName));
            return 0;
        }
    }

    private static void PublishProject(string source, string destination)
    {
        bool replace = File.Exists(destination);
        string staging = Path.Combine(Path.GetDirectoryName(destination),
            ".rune-studio-" + Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            using (var input = File.OpenRead(source))
            using (var output = new FileStream(staging, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                input.CopyTo(output);
                if (output.Length != input.Length || output.Length == 0)
                    throw new IOException("The Blender project copy is incomplete.");
                output.Flush(true);
            }

            if (replace)
                File.Replace(staging, destination, null);
            else
                File.Move(staging, destination);
        }
        finally
        {
            if (File.Exists(staging)) File.Delete(staging);
        }
    }

    private static void StartServer(string folder, int port, string url)
    {
        string node = Path.Combine(folder, @"runtime\node.exe");
        string script = Path.Combine(folder, "server.cjs");
        if (!File.Exists(node) || !File.Exists(script) || !File.Exists(Path.Combine(folder, @"dist\index.html")))
            throw new FileNotFoundException("Extract all files from the download before opening RuneScape 3 Asset Studio.");

        var server = new ProcessStartInfo(node, "\"" + script + "\"") {
            WorkingDirectory = folder,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden
        };
        server.EnvironmentVariables["RUNE_STUDIO_PORT"] = port.ToString();
        server.EnvironmentVariables.Remove("NODE_OPTIONS");

        using (Process instance = Process.Start(server))
        {
            var timer = Stopwatch.StartNew();
            while (timer.ElapsedMilliseconds < 10000)
            {
                if (ServerIsRunning(url)) return;
                if (instance.HasExited) break;
                Thread.Sleep(175);
            }
        }
        if (ServerIsRunning(url)) return;
        throw new InvalidOperationException(
            "The Studio could not start on port " + port + ". If you recently updated the Studio, restart Windows and open the new version.");
    }

    private static bool ServerIsRunning(string url)
    {
        try
        {
            var request = WebRequest.CreateHttp(url + "health");
            request.Proxy = null;
            request.Timeout = 400;
            request.ReadWriteTimeout = 400;
            using (var response = request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream()))
                return reader.ReadToEnd() == HealthMarker;
        }
        catch (WebException)
        {
            return false;
        }
    }

    private static void OpenAppWindow(string url)
    {
        string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string[] browsers = {
            Path.Combine(programFilesX86, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(programFiles, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(programFiles, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(programFilesX86, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(localAppData, @"Google\Chrome\Application\chrome.exe")
        };
        foreach (string browser in browsers)
        {
            if (!File.Exists(browser)) continue;
            Process.Start(new ProcessStartInfo(browser, "--app=" + url) { UseShellExecute = true });
            return;
        }
        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }
}
