using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

internal static class CallBridgeTray
{
    [STAThread]
    private static void Main(string[] args)
    {
        bool unattended = Array.IndexOf(args, "--background") >= 0;
        bool firstInstance;
        using (var mutex = new Mutex(true, @"Local\CallBridge.Tray.v1", out firstInstance))
        using (var showPanel = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\CallBridge.Tray.Open.v1"))
        {
            if (!firstInstance)
            {
                if (!unattended) showPanel.Set();
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var tray = new TrayContext(showPanel, !unattended))
                Application.Run(tray);
        }
    }

    private sealed class TrayContext : ApplicationContext
    {
        private static readonly Regex LocalPanel = new Regex(@"http://127\.0\.0\.1:8766/#[a-f0-9]{64}$");
        private static readonly Regex HexSecret = new Regex(@"\b[a-fA-F0-9]{32,}\b");
        private readonly string appDirectory = AppDomain.CurrentDomain.BaseDirectory;
        private readonly string dataDirectory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CallBridge");
        private readonly EventWaitHandle showPanel;
        private readonly EventWaitHandle networkReady = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\CallBridge.Network.Ready");
        private bool checkedNetwork;
        private int addressChanged;
        private DateTime checkNetworkAfter = DateTime.MaxValue;
        private void AddressChanged(object sender, EventArgs args)
        {
            Interlocked.Exchange(ref addressChanged, 1);
        }
        private readonly NotifyIcon icon;
        private readonly ContextMenuStrip menu;
        private readonly ToolStripMenuItem status;
        private readonly ToolStripMenuItem open;
        private readonly ToolStripMenuItem copyLink;
        private readonly ToolStripMenuItem update;
        private DateTime nextUpdateCheck = DateTime.UtcNow.AddSeconds(20);
        private volatile bool updateCheckRunning;
        private volatile string availableVersion;
        private string announcedVersion;

        private const string ReleaseOrigin = "https://xn--80ab3bgmd.xn--p1ai";
        private readonly System.Windows.Forms.Timer timer;
        private readonly object logLock = new object();
        private Process gateway;
        private volatile string panelUrl;
        private bool openWhenReady;

        internal TrayContext(EventWaitHandle showPanel, bool openOnStart)
        {
            this.showPanel = showPanel;
            status = new ToolStripMenuItem("Запуск шлюза…") { Enabled = false };
            open = new ToolStripMenuItem("Открыть локальную панель", null, (s, e) => RequestPanel()) { Enabled = false };
            copyLink = new ToolStripMenuItem("Скопировать ссылку на локальную панель", null, (s, e) => CopyPanelLink()) { Enabled = false };
            update = new ToolStripMenuItem("Обновление Call Bridge", null,
                (s, e) => OpenTarget(ReleaseOrigin + "/account/start#windows")) { Visible = false };
            menu = new ContextMenuStrip();
            menu.Items.AddRange(new ToolStripItem[] {
                status, open, copyLink, update, new ToolStripSeparator(),
                new ToolStripMenuItem("Журнал запуска", null, (s, e) => OpenLog()),
                new ToolStripMenuItem("Перезапустить шлюз", null, (s, e) => StartGateway()),
                new ToolStripMenuItem("Выход", null, (s, e) => ExitThread())
            });
            icon = new NotifyIcon {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text = "Call Bridge Server",
                ContextMenuStrip = menu, Visible = true
            };
            icon.DoubleClick += (s, e) => RequestPanel();
            timer = new System.Windows.Forms.Timer { Interval = 250 };
            timer.Tick += (s, e) => { RefreshStatus(); RefreshUpdate(); };
            openWhenReady = openOnStart;
            StartGateway();
            timer.Start();
            System.Net.NetworkInformation.NetworkChange.NetworkAddressChanged += AddressChanged;
            if (openOnStart) CheckNetwork();
        }

        private void RefreshUpdate()
        {
            if (DateTime.UtcNow >= nextUpdateCheck && !updateCheckRunning)
            {
                nextUpdateCheck = DateTime.UtcNow.AddHours(8);
                updateCheckRunning = true;
                ThreadPool.QueueUserWorkItem(ignored => CheckForUpdate());
            }
            string version = availableVersion;
            if (version == announcedVersion) return;
            announcedVersion = version;
            update.Visible = version != null;
            if (version == null) return;

            update.Text = "Скачать обновление " + version;
            icon.ShowBalloonTip(5000, "Call Bridge Server",
                "Доступно обновление " + version + ". Откройте меню значка Call Bridge.", ToolTipIcon.Info);
        }

        private void CheckForUpdate()
        {
            try
            {
                var request = (HttpWebRequest)WebRequest.Create(ReleaseOrigin + "/v1/windows-version");
                request.AllowAutoRedirect = false;
                request.Timeout = 5000;
                request.ReadWriteTimeout = 5000;
                using (var response = (HttpWebResponse)request.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream()))
                {
                    if (response.StatusCode != HttpStatusCode.OK) return;
                    var buffer = new char[64];
                    int size = reader.ReadBlock(buffer, 0, buffer.Length);
                    if (size == buffer.Length) return;
                    Match match = Regex.Match(new string(buffer, 0, size),
                        @"\A\s*\{\s*""version""\s*:\s*""([0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5})""\s*\}\s*\z");
                    if (!match.Success) return;
                    string candidate = match.Groups[1].Value;
                    Version latest;
                    if (!Version.TryParse(candidate + ".0", out latest)) return;
                    availableVersion = latest > typeof(CallBridgeTray).Assembly.GetName().Version ? candidate : null;
                }
            }
            catch (WebException) {}
            catch (IOException) {}
            finally { updateCheckRunning = false; }
        }

        private string LogPath { get { return Path.Combine(dataDirectory, "gateway-startup.log"); } }

        private void StartGateway()
        {
            StopGateway();
            status.Text = "Запуск шлюза…";
            open.Enabled = false;
            copyLink.Enabled = false;
            try
            {
                Directory.CreateDirectory(dataDirectory);
                File.WriteAllText(LogPath, "", Encoding.UTF8);
                var start = new ProcessStartInfo {
                    FileName = Path.Combine(appDirectory, "runtime", "node.exe"),
                    Arguments = "\"" + Path.Combine(appDirectory, "local-server", "windows-launch.mjs") + "\" --tray",
                    WorkingDirectory = dataDirectory, UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
                };
                gateway = new Process { StartInfo = start };
                gateway.OutputDataReceived += (sender, eventArgs) => {
                    if (eventArgs.Data == null) return;
                    Match match = LocalPanel.Match(eventArgs.Data);
                    if (match.Success && ReferenceEquals(sender, gateway)) panelUrl = match.Value;
                };
                gateway.ErrorDataReceived += (sender, eventArgs) => WriteLog(eventArgs.Data);
                if (!gateway.Start()) throw new InvalidOperationException("Не удалось запустить шлюз.");
                gateway.BeginOutputReadLine();
                gateway.BeginErrorReadLine();
            }
            catch (Exception error)
            {
                StopGateway();
                ReportFailure(error.Message);
            }
        }

        private void CheckNetwork()
        {
            if (checkedNetwork) return;
            checkedNetwork = true;
            try
            {
                string shell = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
                string wizard = Path.Combine(appDirectory, "Network-Wizard.ps1");
                using (Process.Start(new ProcessStartInfo(shell,
                    "-NoProfile -STA -ExecutionPolicy RemoteSigned -File \"" + wizard + "\" -Automatic") {
                    UseShellExecute = false, CreateNoWindow = true
                })) {}
            }
            catch (System.ComponentModel.Win32Exception e) { WriteLog(e.Message); }
        }

        private void RefreshStatus()
        {
            if (Interlocked.Exchange(ref addressChanged, 0) != 0)
                checkNetworkAfter = DateTime.UtcNow.AddSeconds(3);
            if (DateTime.UtcNow >= checkNetworkAfter)
            {
                checkNetworkAfter = DateTime.MaxValue;
                checkedNetwork = false;
                CheckNetwork();
            }
            if (networkReady.WaitOne(0))
            {
                openWhenReady = true;
                StartGateway();
            }
            if (showPanel.WaitOne(0)) RequestPanel();
            if (gateway == null) return;
            if (gateway.HasExited)
            {
                StopGateway();
                ReportFailure("Процесс шлюза завершился.");
                return;
            }
            string url = panelUrl;
            if (url == null) return;
            status.Text = "Шлюз работает";
            open.Enabled = true;
            copyLink.Enabled = true;
            if (openWhenReady)
            {
                openWhenReady = false;
                OpenTarget(url);
            }
        }

        private void RequestPanel()
        {
            CheckNetwork();
            if (gateway == null)
            {
                icon.ShowBalloonTip(5000, "Call Bridge Server", "Шлюз остановлен. Откройте меню значка Call Bridge.", ToolTipIcon.Warning);
                return;
            }
            string url = panelUrl;
            if (url == null) openWhenReady = true;
            else OpenTarget(url);
        }

        private void CopyPanelLink()
        {
            string url = panelUrl;
            if (url == null) return;

            try { Clipboard.SetText(url); }
            catch (System.Runtime.InteropServices.ExternalException)
            {
                MessageBox.Show("Не удалось скопировать ссылку. Повторите попытку.", "Call Bridge Server");
            }
        }

        private void StopGateway()
        {
            if (gateway != null)
            {
                try
                {
                    if (!gateway.HasExited)
                    {
                        try { gateway.StandardInput.Close(); }
                        catch (IOException) {}
                        if (!gateway.WaitForExit(2000)) gateway.Kill();
                    }
                }
                catch (InvalidOperationException) {}
                finally
                {
                    gateway.Dispose();
                    gateway = null;
                }
            }
            panelUrl = null;
        }

        private void ReportFailure(string reason)
        {
            WriteLog(reason);
            status.Text = "Шлюз остановлен";
            open.Enabled = false;
            copyLink.Enabled = false;
            icon.ShowBalloonTip(5000, "Call Bridge Server",
                "Шлюз остановлен. В меню значка доступны журнал запуска и перезапуск.", ToolTipIcon.Error);
        }

        private void WriteLog(string line)
        {
            if (String.IsNullOrEmpty(line)) return;
            lock (logLock)
            {
                try
                {
                    if (!File.Exists(LogPath) || new FileInfo(LogPath).Length < 65536)
                        File.AppendAllText(LogPath, HexSecret.Replace(line, "[скрыто]") + Environment.NewLine);
                }
                catch (IOException) {}
                catch (UnauthorizedAccessException) {}
            }
        }

        private void OpenLog()
        {
            if (File.Exists(LogPath)) OpenTarget(LogPath);
        }

        private void OpenTarget(string target)
        {
            try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception)
            {
                MessageBox.Show("Windows не удалось открыть выбранный объект.", "Call Bridge Server");
            }
        }

        protected override void ExitThreadCore()
        {
            System.Net.NetworkInformation.NetworkChange.NetworkAddressChanged -= AddressChanged;
            timer.Stop();
            timer.Dispose();
            networkReady.Dispose();
            icon.Visible = false;
            icon.Dispose();
            menu.Dispose();
            StopGateway();
            base.ExitThreadCore();
        }
    }
}
