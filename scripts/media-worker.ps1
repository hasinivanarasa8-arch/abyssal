# Persistent Windows SMTC + Core Audio JSON-lines worker for Abyssal
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
$InformationPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$DebugPreference = 'SilentlyContinue'

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

# Load WinRT async bridge and SMTC / Stream types
$script:winRtReady = $false
$script:asTaskGeneric = $null
$script:asStreamMethod = $null
$script:sessionManager = $null
$script:lastArtKey = ''
$script:lastArtDataUrl = $null

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]

    $script:asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and
        $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]

    $script:asStreamMethod = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsStream' -and
        $_.GetParameters().Count -eq 1
    } | Select-Object -First 1

    if ($null -ne $script:asTaskGeneric) {
        $script:winRtReady = $true
    }
} catch {
    $script:winRtReady = $false
}

function Invoke-WinRtAsync {
    param(
        $AsyncOp,
        [Type]$ResultType,
        [int]$TimeoutMs = 4000
    )
    if ($null -eq $AsyncOp -or $null -eq $script:asTaskGeneric) {
        return $null
    }
    $task = $script:asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($AsyncOp))
    if (-not $task.Wait($TimeoutMs)) {
        throw 'WinRT async operation timed out'
    }
    return $task.Result
}

# Compile Windows Core Audio COM helper once at boot
$script:coreAudioReady = $false
$coreAudioCode = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace AbyssalCoreAudio
{
    [ComImport]
    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMDeviceEnumeratorComObject
    {
    }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        [PreserveSig]
        int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);

        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        [PreserveSig]
        int Activate(
            ref Guid iid,
            int dwClsCtx,
            IntPtr pActivationParams,
            [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface
        );
    }

    [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionManager2
    {
        [PreserveSig]
        int GetAudioSessionControl(IntPtr audioSessionGuid, int streamFlags, out IntPtr sessionControl);

        [PreserveSig]
        int GetSimpleAudioVolume(IntPtr audioSessionGuid, int streamFlags, out ISimpleAudioVolume audioVolume);

        [PreserveSig]
        int GetSessionEnumerator(out IAudioSessionEnumerator sessionEnum);
    }

    [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionEnumerator
    {
        [PreserveSig]
        int GetCount(out int sessionCount);

        [PreserveSig]
        int GetSession(int sessionIndex, out IAudioSessionControl session);
    }

    [Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionControl
    {
        [PreserveSig]
        int GetState(out int state);

        [PreserveSig]
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string displayName);

        [PreserveSig]
        int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);

        [PreserveSig]
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);

        [PreserveSig]
        int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);

        [PreserveSig]
        int GetGroupingParam(out Guid groupingParam);

        [PreserveSig]
        int SetGroupingParam(ref Guid overrideGuid, ref Guid eventContext);

        [PreserveSig]
        int RegisterAudioSessionNotification(IntPtr newNotifications);

        [PreserveSig]
        int UnregisterAudioSessionNotification(IntPtr newNotifications);
    }

    [Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionControl2
    {
        [PreserveSig]
        int GetState(out int state);

        [PreserveSig]
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string displayName);

        [PreserveSig]
        int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);

        [PreserveSig]
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);

        [PreserveSig]
        int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);

        [PreserveSig]
        int GetGroupingParam(out Guid groupingParam);

        [PreserveSig]
        int SetGroupingParam(ref Guid overrideGuid, ref Guid eventContext);

        [PreserveSig]
        int RegisterAudioSessionNotification(IntPtr newNotifications);

        [PreserveSig]
        int UnregisterAudioSessionNotification(IntPtr newNotifications);

        [PreserveSig]
        int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string retVal);

        [PreserveSig]
        int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string retVal);

        [PreserveSig]
        int GetProcessId(out uint retVal);

        [PreserveSig]
        int IsSystemSoundsSession();

        [PreserveSig]
        int SetDuckingPreference(bool optOut);
    }

    [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ISimpleAudioVolume
    {
        [PreserveSig]
        int SetMasterVolume(float level, ref Guid eventContext);

        [PreserveSig]
        int GetMasterVolume(out float level);

        [PreserveSig]
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool isMuted, ref Guid eventContext);

        [PreserveSig]
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool isMuted);
    }

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioEndpointVolume
    {
        [PreserveSig]
        int RegisterControlChangeNotify(IntPtr notify);

        [PreserveSig]
        int UnregisterControlChangeNotify(IntPtr notify);

        [PreserveSig]
        int GetChannelCount(out uint channelCount);

        [PreserveSig]
        int SetMasterVolumeLevel(float levelDB, ref Guid eventContext);

        [PreserveSig]
        int SetMasterVolumeLevelScalar(float level, ref Guid eventContext);

        [PreserveSig]
        int GetMasterVolumeLevel(out float levelDB);

        [PreserveSig]
        int GetMasterVolumeLevelScalar(out float level);

        [PreserveSig]
        int SetChannelVolumeLevel(uint channelNumber, float levelDB, ref Guid eventContext);

        [PreserveSig]
        int SetChannelVolumeLevelScalar(uint channelNumber, float level, ref Guid eventContext);

        [PreserveSig]
        int GetChannelVolumeLevel(uint channelNumber, out float levelDB);

        [PreserveSig]
        int GetChannelVolumeLevelScalar(uint channelNumber, out float level);

        [PreserveSig]
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool isMuted, ref Guid eventContext);

        [PreserveSig]
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool isMuted);
    }

    public static class VolumeHelper
    {
        private const int CLSCTX_ALL = 23;
        private const uint WM_APPCOMMAND = 0x0319;
        private const int APPCOMMAND_MEDIA_PLAY_PAUSE = 14;
        private const uint TH32CS_SNAPPROCESS = 0x00000002;
        private static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);
        private static readonly Guid IID_IAudioSessionManager2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        private static readonly Guid IID_IAudioEndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct PROCESSENTRY32W
        {
            public uint dwSize;
            public uint cntUsage;
            public uint th32ProcessID;
            public IntPtr th32DefaultHeapID;
            public uint th32ModuleID;
            public uint cntThreads;
            public uint th32ParentProcessID;
            public int pcPriClassBase;
            public uint dwFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
            public string szExeFile;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = false)]
        public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        public static bool WakeWindowPlayPause(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero) return false;
            try
            {
                SendMessage(hwnd, WM_APPCOMMAND, IntPtr.Zero, (IntPtr)(APPCOMMAND_MEDIA_PLAY_PAUSE << 16));
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static IMMDevice GetDefaultRenderDevice()
        {
            IMMDeviceEnumerator enumerator = null;
            try
            {
                enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
                IMMDevice device;
                int hr = enumerator.GetDefaultAudioEndpoint(0, 1, out device);
                if (hr != 0 || device == null)
                {
                    hr = enumerator.GetDefaultAudioEndpoint(0, 0, out device);
                }
                return (hr == 0) ? device : null;
            }
            finally
            {
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
            }
        }

        private static HashSet<uint> GetSpotifyPids()
        {
            var pids = new HashSet<uint>();
            IntPtr snap = IntPtr.Zero;
            try
            {
                snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
                if (snap == IntPtr.Zero || snap == INVALID_HANDLE_VALUE) return pids;
                var entry = new PROCESSENTRY32W();
                entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
                if (Process32FirstW(snap, ref entry))
                {
                    do
                    {
                        if (string.Equals(entry.szExeFile, "Spotify.exe", StringComparison.OrdinalIgnoreCase))
                        {
                            pids.Add(entry.th32ProcessID);
                        }
                    } while (Process32NextW(snap, ref entry));
                }
            }
            catch
            {
            }
            finally
            {
                if (snap != IntPtr.Zero && snap != INVALID_HANDLE_VALUE)
                {
                    CloseHandle(snap);
                }
            }
            return pids;
        }

        private static List<ISimpleAudioVolume> FindSpotifyVolumes(IMMDevice device, HashSet<uint> spotifyPids)
        {
            var active = new List<ISimpleAudioVolume>();
            var inactive = new List<ISimpleAudioVolume>();
            if (spotifyPids == null || spotifyPids.Count == 0) return active;

            object mgrObj = null;
            IAudioSessionEnumerator sessionEnum = null;
            try
            {
                Guid iid = IID_IAudioSessionManager2;
                int hr = device.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out mgrObj);
                if (hr != 0 || mgrObj == null) return active;

                var mgr = (IAudioSessionManager2)mgrObj;
                hr = mgr.GetSessionEnumerator(out sessionEnum);
                if (hr != 0 || sessionEnum == null) return active;

                int count;
                if (sessionEnum.GetCount(out count) != 0 || count <= 0) return active;

                for (int i = 0; i < count; i++)
                {
                    IAudioSessionControl ctrl = null;
                    try
                    {
                        if (sessionEnum.GetSession(i, out ctrl) != 0 || ctrl == null) continue;
                        var ctrl2 = ctrl as IAudioSessionControl2;
                        if (ctrl2 == null) continue;

                        int state;
                        if (ctrl2.GetState(out state) != 0 || state == 2) continue;

                        uint pid;
                        if (ctrl2.GetProcessId(out pid) != 0 || !spotifyPids.Contains(pid)) continue;

                        var vol = ctrl as ISimpleAudioVolume;
                        if (vol != null)
                        {
                            if (state == 1)
                            {
                                active.Add(vol);
                            }
                            else
                            {
                                inactive.Add(vol);
                            }
                            ctrl = null;
                        }
                    }
                    finally
                    {
                        if (ctrl != null) Marshal.ReleaseComObject(ctrl);
                    }
                }
            }
            catch
            {
            }
            finally
            {
                if (sessionEnum != null) Marshal.ReleaseComObject(sessionEnum);
                if (mgrObj != null) Marshal.ReleaseComObject(mgrObj);
            }

            if (active.Count > 0)
            {
                active.AddRange(inactive);
                return active;
            }
            return inactive;
        }

        private static void ReleaseList(List<ISimpleAudioVolume> list)
        {
            if (list == null) return;
            foreach (var item in list)
            {
                if (item != null)
                {
                    try { Marshal.ReleaseComObject(item); } catch { }
                }
            }
        }

        private static IAudioEndpointVolume GetMasterEndpointVolume(IMMDevice device)
        {
            object epObj;
            Guid iid = IID_IAudioEndpointVolume;
            int hr = device.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out epObj);
            if (hr != 0 || epObj == null) return null;
            return epObj as IAudioEndpointVolume;
        }

        public static int[] GetAudioState()
        {
            // Returns [volume (-1 if unavailable), muted (0 or 1), spotifyRunning (0 or 1)]
            IMMDevice device = null;
            List<ISimpleAudioVolume> spotifyVols = null;
            IAudioEndpointVolume masterVol = null;
            var spotifyPids = GetSpotifyPids();
            int spotifyFlag = spotifyPids.Count > 0 ? 1 : 0;
            try
            {
                device = GetDefaultRenderDevice();
                if (device == null) return new int[] { -1, 0, spotifyFlag };

                if (spotifyFlag == 1)
                {
                    spotifyVols = FindSpotifyVolumes(device, spotifyPids);
                    if (spotifyVols.Count > 0)
                    {
                        float level;
                        bool muted;
                        int volVal = -1;
                        int muteVal = 0;
                        if (spotifyVols[0].GetMasterVolume(out level) == 0)
                        {
                            volVal = Math.Max(0, Math.Min(100, (int)Math.Round(level * 100.0f)));
                        }
                        if (spotifyVols[0].GetMute(out muted) == 0 && muted)
                        {
                            muteVal = 1;
                        }
                        return new int[] { volVal, muteVal, spotifyFlag };
                    }
                }

                masterVol = GetMasterEndpointVolume(device);
                if (masterVol != null)
                {
                    float level;
                    bool muted;
                    int volVal = -1;
                    int muteVal = 0;
                    if (masterVol.GetMasterVolumeLevelScalar(out level) == 0)
                    {
                        volVal = Math.Max(0, Math.Min(100, (int)Math.Round(level * 100.0f)));
                    }
                    if (masterVol.GetMute(out muted) == 0 && muted)
                    {
                        muteVal = 1;
                    }
                    return new int[] { volVal, muteVal, spotifyFlag };
                }
                return new int[] { -1, 0, spotifyFlag };
            }
            catch
            {
                return new int[] { -1, 0, spotifyFlag };
            }
            finally
            {
                ReleaseList(spotifyVols);
                if (masterVol != null) Marshal.ReleaseComObject(masterVol);
                if (device != null) Marshal.ReleaseComObject(device);
            }
        }

        public static int GetVolumePercent()
        {
            return GetAudioState()[0];
        }

        public static bool SetVolumePercent(int pct)
        {
            IMMDevice device = null;
            List<ISimpleAudioVolume> spotifyVols = null;
            IAudioEndpointVolume masterVol = null;
            try
            {
                int clamped = Math.Max(0, Math.Min(100, pct));
                float scalar = clamped / 100.0f;
                Guid ctx = Guid.Empty;

                device = GetDefaultRenderDevice();
                if (device == null) return false;

                var spotifyPids = GetSpotifyPids();
                spotifyVols = FindSpotifyVolumes(device, spotifyPids);
                if (spotifyVols.Count > 0)
                {
                    bool anyOk = false;
                    foreach (var v in spotifyVols)
                    {
                        if (v.SetMasterVolume(scalar, ref ctx) == 0) anyOk = true;
                    }
                    return anyOk;
                }

                masterVol = GetMasterEndpointVolume(device);
                if (masterVol != null)
                {
                    return masterVol.SetMasterVolumeLevelScalar(scalar, ref ctx) == 0;
                }
                return false;
            }
            catch
            {
                return false;
            }
            finally
            {
                ReleaseList(spotifyVols);
                if (masterVol != null) Marshal.ReleaseComObject(masterVol);
                if (device != null) Marshal.ReleaseComObject(device);
            }
        }

        public static bool GetMute()
        {
            return GetAudioState()[1] == 1;
        }

        public static bool SetMute(bool m)
        {
            IMMDevice device = null;
            List<ISimpleAudioVolume> spotifyVols = null;
            IAudioEndpointVolume masterVol = null;
            try
            {
                Guid ctx = Guid.Empty;
                device = GetDefaultRenderDevice();
                if (device == null) return false;

                var spotifyPids = GetSpotifyPids();
                spotifyVols = FindSpotifyVolumes(device, spotifyPids);
                if (spotifyVols.Count > 0)
                {
                    bool anyOk = false;
                    foreach (var v in spotifyVols)
                    {
                        if (v.SetMute(m, ref ctx) == 0) anyOk = true;
                    }
                    return anyOk;
                }

                masterVol = GetMasterEndpointVolume(device);
                if (masterVol != null)
                {
                    return masterVol.SetMute(m, ref ctx) == 0;
                }
                return false;
            }
            catch
            {
                return false;
            }
            finally
            {
                ReleaseList(spotifyVols);
                if (masterVol != null) Marshal.ReleaseComObject(masterVol);
                if (device != null) Marshal.ReleaseComObject(device);
            }
        }
    }
}
'@

try {
    if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
        $cacheDir = Join-Path $env:LOCALAPPDATA 'Abyssal'
        if (-not (Test-Path -LiteralPath $cacheDir)) {
            New-Item -ItemType Directory -Path $cacheDir -Force | Out-Null
        }
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try {
            $hashBytes = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($coreAudioCode))
            $hashHex = ([System.BitConverter]::ToString($hashBytes)).Replace('-', '').Substring(0, 12).ToLowerInvariant()
        } finally {
            $sha.Dispose()
        }
        $dllPath = Join-Path $cacheDir ("AbyssalCoreAudio-" + $hashHex + ".dll")
        if (Test-Path -LiteralPath $dllPath) {
            try {
                Add-Type -Path $dllPath -ErrorAction Stop | Out-Null
                $script:coreAudioReady = $true
            } catch {
                Remove-Item -LiteralPath $dllPath -Force -ErrorAction SilentlyContinue
                $script:coreAudioReady = $false
            }
        }
        if (-not $script:coreAudioReady) {
            $tmpDll = Join-Path $cacheDir ("AbyssalCoreAudio-" + $hashHex + "." + $PID + ".tmp.dll")
            try {
                Add-Type -TypeDefinition $coreAudioCode -Language CSharp -OutputAssembly $tmpDll -ErrorAction Stop | Out-Null
                try {
                    if (-not (Test-Path -LiteralPath $dllPath)) {
                        Move-Item -LiteralPath $tmpDll -Destination $dllPath -Force -ErrorAction Stop
                    } else {
                        Remove-Item -LiteralPath $tmpDll -Force -ErrorAction SilentlyContinue
                    }
                    Add-Type -Path $dllPath -ErrorAction Stop | Out-Null
                } catch {
                    Add-Type -Path $tmpDll -ErrorAction Stop | Out-Null
                }
                $script:coreAudioReady = $true
            } catch {
                Remove-Item -LiteralPath $tmpDll -Force -ErrorAction SilentlyContinue
                Add-Type -TypeDefinition $coreAudioCode -Language CSharp -ErrorAction Stop | Out-Null
                $script:coreAudioReady = $true
            }
        }
    } else {
        Add-Type -TypeDefinition $coreAudioCode -Language CSharp -ErrorAction Stop | Out-Null
        $script:coreAudioReady = $true
    }
} catch {
    $script:coreAudioReady = $false
}

function Get-CoreAudioState {
    if (-not $script:coreAudioReady) {
        return @{ volume = $null; muted = $false; spotifyRunning = (Get-SpotifyRunning) }
    }
    try {
        $st = [AbyssalCoreAudio.VolumeHelper]::GetAudioState()
        return @{
            volume = if ($st[0] -ge 0) { [int]$st[0] } else { $null }
            muted = ($st[1] -eq 1)
            spotifyRunning = ($st[2] -eq 1)
        }
    } catch {
        return @{ volume = $null; muted = $false; spotifyRunning = (Get-SpotifyRunning) }
    }
}

function Get-SessionManager {
    if (-not $script:winRtReady) { return $null }
    if ($null -ne $script:sessionManager) { return $script:sessionManager }
    try {
        $op = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()
        $script:sessionManager = Invoke-WinRtAsync -AsyncOp $op -ResultType ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
        return $script:sessionManager
    } catch {
        $script:sessionManager = $null
        return $null
    }
}

function Get-AppLabel {
    param([string]$AppId)
    if ([string]::IsNullOrWhiteSpace($AppId)) { return '' }
    if ($AppId -match 'spotify') { return 'Spotify' }
    if ($AppId -match 'chrome') { return 'Chrome' }
    if ($AppId -match 'msedge|edge') { return 'Edge' }
    if ($AppId -match 'firefox') { return 'Firefox' }
    if ($AppId -match 'brave') { return 'Brave' }
    if ($AppId -match 'vlc') { return 'VLC' }
    if ($AppId -match 'itunes|applemusic') { return 'Apple Music' }
    $clean = $AppId
    if ($clean.Contains('!')) {
        $parts = $clean.Split('!')
        if ($parts.Length -gt 1 -and -not [string]::IsNullOrWhiteSpace($parts[-1])) {
            $clean = $parts[-1]
        }
    }
    $clean = [System.IO.Path]::GetFileNameWithoutExtension($clean)
    return $clean
}

function Get-MediaPropsSafe {
    param($Session)
    if ($null -eq $Session) { return $null }
    try {
        $op = $Session.TryGetMediaPropertiesAsync()
        return Invoke-WinRtAsync -AsyncOp $op -ResultType ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]) -TimeoutMs 2500
    } catch {
        return $null
    }
}

function Get-BestSession {
    param($Mgr)
    if ($null -eq $Mgr) { return $null }

    $sessions = @()
    try {
        $raw = $Mgr.GetSessions()
        if ($null -ne $raw) {
            foreach ($s in $raw) {
                if ($null -ne $s) { $sessions += $s }
            }
        }
    } catch {
        $sessions = @()
    }

    if ($sessions.Count -eq 0) {
        try {
            $cur = $Mgr.GetCurrentSession()
            if ($null -ne $cur) { $sessions += $cur }
        } catch {}
        if ($sessions.Count -eq 0) { return $null }
    }

    $candidates = @()
    foreach ($s in $sessions) {
        $appId = ''
        $status = ''
        try { $appId = [string]$s.SourceAppUserModelId } catch {}
        try {
            $pi = $s.GetPlaybackInfo()
            if ($null -ne $pi) { $status = [string]$pi.PlaybackStatus }
        } catch {}
        $isSpotify = ($appId -match 'spotify')
        $isPlaying = ($status -eq 'Playing')
        $candidates += [pscustomobject]@{
            session = $s
            appId = $appId
            isSpotify = $isSpotify
            isPlaying = $isPlaying
            props = $null
            hasProps = $false
            title = ''
        }
    }

    # Priority 1: Spotify AND Playing
    foreach ($c in $candidates) {
        if ($c.isSpotify -and $c.isPlaying) {
            $c.props = Get-MediaPropsSafe -Session $c.session
            return @{ session = $c.session; props = $c.props }
        }
    }

    # Priority 2: Spotify AND non-empty title (or any Spotify session)
    $firstSpotify = $null
    foreach ($c in $candidates) {
        if ($c.isSpotify) {
            if ($null -eq $firstSpotify) { $firstSpotify = $c }
            if (-not $c.hasProps) {
                $c.props = Get-MediaPropsSafe -Session $c.session
                $c.hasProps = $true
                if ($null -ne $c.props -and $null -ne $c.props.Title) {
                    $c.title = [string]$c.props.Title
                }
            }
            if (-not [string]::IsNullOrWhiteSpace($c.title)) {
                return @{ session = $c.session; props = $c.props }
            }
        }
    }
    if ($null -ne $firstSpotify) {
        return @{ session = $firstSpotify.session; props = $firstSpotify.props }
    }

    # Priority 3: Any actively Playing non-Spotify session
    foreach ($c in $candidates) {
        if ($c.isPlaying) {
            if (-not $c.hasProps) {
                $c.props = Get-MediaPropsSafe -Session $c.session
                $c.hasProps = $true
            }
            return @{ session = $c.session; props = $c.props }
        }
    }

    return $null
}

function Get-ThumbnailDataUrl {
    param(
        $Props,
        [string]$ArtKey
    )
    if ($ArtKey -eq $script:lastArtKey -and $null -ne $script:lastArtDataUrl) {
        return $script:lastArtDataUrl
    }
    if ($ArtKey -ne $script:lastArtKey) {
        $script:lastArtKey = ''
        $script:lastArtDataUrl = $null
    }
    if ($null -eq $Props -or $null -eq $Props.Thumbnail -or $null -eq $script:asStreamMethod) {
        return $null
    }

    $stream = $null
    $netStream = $null
    $ms = $null
    try {
        $openOp = $Props.Thumbnail.OpenReadAsync()
        $stream = Invoke-WinRtAsync -AsyncOp $openOp -ResultType ([Windows.Storage.Streams.IRandomAccessStreamWithContentType]) -TimeoutMs 2500
        if ($null -eq $stream) { return $null }

        $netStream = $script:asStreamMethod.Invoke($null, @($stream))
        if ($null -eq $netStream) { return $null }

        $ms = New-Object System.IO.MemoryStream
        $buf = New-Object byte[] 16384
        $maxBytes = 524288
        $total = 0
        while ($true) {
            $read = $netStream.Read($buf, 0, $buf.Length)
            if ($read -le 0) { break }
            $total += $read
            if ($total -gt $maxBytes) {
                return $null
            }
            $ms.Write($buf, 0, $read)
        }

        $bytes = $ms.ToArray()
        if ($bytes.Length -le 0) { return $null }

        $mime = 'image/jpeg'
        if ($bytes.Length -ge 4 -and $bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50 -and $bytes[2] -eq 0x4E -and $bytes[3] -eq 0x47) {
            $mime = 'image/png'
        }

        $b64 = [System.Convert]::ToBase64String($bytes)
        $dataUrl = "data:$mime;base64,$b64"
        if ($null -ne $dataUrl) {
            $script:lastArtKey = $ArtKey
            $script:lastArtDataUrl = $dataUrl
        }
        return $dataUrl
    } catch {
        return $null
    } finally {
        if ($null -ne $ms) {
            try { $ms.Dispose() } catch {}
        }
        if ($null -ne $netStream) {
            try { $netStream.Dispose() } catch {}
        }
        if ($null -ne $stream) {
            try { $stream.Dispose() } catch {}
        }
    }
}

function Get-SpotifyRunning {
    try {
        $procs = @(Get-Process -Name 'Spotify' -ErrorAction SilentlyContinue)
        return ($procs.Count -gt 0)
    } catch {
        return $false
    }
}

function Test-HasSpotifySession {
    $mgr = Get-SessionManager
    if ($null -eq $mgr) { return $false }
    try {
        $raw = $mgr.GetSessions()
        if ($null -ne $raw) {
            foreach ($s in $raw) {
                if ($null -ne $s) {
                    $aid = ''
                    try { $aid = [string]$s.SourceAppUserModelId } catch {}
                    if ($aid -match 'spotify') { return $true }
                }
            }
        }
    } catch {}
    try {
        $cur = $mgr.GetCurrentSession()
        if ($null -ne $cur) {
            $aid = ''
            try { $aid = [string]$cur.SourceAppUserModelId } catch {}
            if ($aid -match 'spotify') { return $true }
        }
    } catch {}
    return $false
}

function Get-SpotifyMainWindowHandle {
    $hwnd = [IntPtr]::Zero
    $procs = $null
    try {
        $procs = @(Get-Process -Name 'Spotify' -ErrorAction SilentlyContinue)
        foreach ($p in $procs) {
            if ($null -ne $p -and $p.MainWindowHandle -ne [IntPtr]::Zero) {
                $hwnd = $p.MainWindowHandle
                break
            }
        }
    } catch {
    } finally {
        if ($null -ne $procs) {
            foreach ($p in $procs) {
                try { $p.Dispose() } catch {}
            }
        }
    }
    return $hwnd
}

function Start-SpotifyProcess {
    try {
        $storeExe = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\Spotify.exe'
        $desktopExe = Join-Path $env:APPDATA 'Spotify\Spotify.exe'
        if (Test-Path -LiteralPath $storeExe) {
            Start-Process -FilePath $storeExe | Out-Null
        } elseif (Test-Path -LiteralPath $desktopExe) {
            Start-Process -FilePath $desktopExe | Out-Null
        } else {
            Start-Process -FilePath 'spotify:' | Out-Null
        }
        return $true
    } catch {
        return $false
    }
}

function Ensure-SpotifyRunningWindow {
    param([int]$MaxWaitMs = 3500)

    if (-not (Get-SpotifyRunning)) {
        if (-not (Start-SpotifyProcess)) {
            return [IntPtr]::Zero
        }
    }

    $hwnd = [IntPtr]::Zero
    $winDeadline = [DateTime]::UtcNow.AddMilliseconds($MaxWaitMs)
    while ($true) {
        $hwnd = Get-SpotifyMainWindowHandle
        if ($hwnd -ne [IntPtr]::Zero) { return $hwnd }
        if ([DateTime]::UtcNow -ge $winDeadline) { break }
        Start-Sleep -Milliseconds 250
    }
    return $hwnd
}

function Invoke-WakeSpotify {
    if (Test-HasSpotifySession) {
        return $true
    }

    if (-not (Get-SpotifyRunning)) {
        if (-not (Start-SpotifyProcess)) {
            return $false
        }
    }

    $hwnd = [IntPtr]::Zero
    $winDeadline = [DateTime]::UtcNow.AddMilliseconds(3500)
    while ($true) {
        if (Test-HasSpotifySession) {
            return $true
        }
        $hwnd = Get-SpotifyMainWindowHandle
        if ($hwnd -ne [IntPtr]::Zero) { break }
        if ([DateTime]::UtcNow -ge $winDeadline) { break }
        Start-Sleep -Milliseconds 250
    }

    if (Test-HasSpotifySession) {
        return $true
    }

    if ($hwnd -ne [IntPtr]::Zero -and $script:coreAudioReady) {
        $null = [AbyssalCoreAudio.VolumeHelper]::WakeWindowPlayPause($hwnd)
        $smtcDeadline = [DateTime]::UtcNow.AddMilliseconds(1800)
        while ($true) {
            if (Test-HasSpotifySession) {
                Start-Sleep -Milliseconds 120
                return $true
            }
            if ([DateTime]::UtcNow -ge $smtcDeadline) { break }
            Start-Sleep -Milliseconds 200
        }
    }

    return (Test-HasSpotifySession)
}

function Get-SessionSnapshot {
    param($Picked)
    $isPlaying = $false
    $title = ''
    $shuffle = $null
    if ($null -eq $Picked -or $null -eq $Picked.session) {
        return @{ isPlaying = $false; title = ''; shuffle = $null }
    }
    try {
        $pb = $Picked.session.GetPlaybackInfo()
        if ($null -ne $pb) {
            $isPlaying = ([string]$pb.PlaybackStatus -eq 'Playing')
            if ($null -ne $pb.IsShuffleActive) {
                $shuffle = [bool]$pb.IsShuffleActive
            }
        }
    } catch {}
    $props = $Picked.props
    if ($null -eq $props) {
        $props = Get-MediaPropsSafe -Session $Picked.session
    }
    if ($null -ne $props -and $null -ne $props.Title) {
        try { $title = [string]$props.Title } catch {}
    }
    return @{
        isPlaying = $isPlaying
        title = $title
        shuffle = $shuffle
    }
}

function Wait-PlaybackChange {
    param(
        $Mgr,
        [bool]$PrevPlaying = $false,
        [string]$PrevTitle = '',
        $PrevShuffle = $null,
        [string]$Mode = 'toggle',
        [int]$MaxWaitMs = 650
    )

    if ($null -eq $Mgr) { return }
    $deadline = [DateTime]::UtcNow.AddMilliseconds($MaxWaitMs)
    while ($true) {
        Start-Sleep -Milliseconds 70
        $picked = Get-BestSession -Mgr $Mgr
        if ($null -ne $picked -and $null -ne $picked.session) {
            $status = ''
            $isPlaying = $false
            $curShuffle = $null
            try {
                $pb = $picked.session.GetPlaybackInfo()
                if ($null -ne $pb) {
                    $status = [string]$pb.PlaybackStatus
                    $isPlaying = ($status -eq 'Playing')
                    if ($null -ne $pb.IsShuffleActive) {
                        $curShuffle = [bool]$pb.IsShuffleActive
                    }
                }
            } catch {}

            $done = $false
            switch ($Mode) {
                'play' {
                    if ($status -eq 'Playing') { $done = $true }
                }
                'pause' {
                    if (-not [string]::IsNullOrEmpty($status) -and $status -ne 'Playing') { $done = $true }
                }
                'toggle' {
                    if (-not [string]::IsNullOrEmpty($status) -and $isPlaying -ne $PrevPlaying) { $done = $true }
                }
                'track' {
                    $curTitle = ''
                    $props = $picked.props
                    if ($null -eq $props) {
                        $props = Get-MediaPropsSafe -Session $picked.session
                    }
                    if ($null -ne $props -and $null -ne $props.Title) {
                        try { $curTitle = [string]$props.Title } catch {}
                    }
                    if (-not [string]::IsNullOrWhiteSpace($curTitle) -and $curTitle -ne $PrevTitle) { $done = $true }
                }
                'shuffle' {
                    if ($null -ne $curShuffle -and $curShuffle -ne $PrevShuffle) { $done = $true }
                }
            }
            if ($done) { return }
        }
        if ([DateTime]::UtcNow -ge $deadline) { return }
    }
}

function Get-MediaStatePayload {
    param([string]$RequestId)

    $audio = Get-CoreAudioState
    $spotifyRunning = [bool]$audio.spotifyRunning
    $mgr = Get-SessionManager

    if ($null -eq $mgr) {
        $script:lastArtKey = ''
        $script:lastArtDataUrl = $null
        return [ordered]@{
            id = $RequestId
            ok = $true
            available = $false
            spotifyRunning = $spotifyRunning
            hasSession = $false
            appId = ''
            appLabel = ''
            isSpotify = $false
            title = ''
            artist = ''
            album = ''
            artDataUrl = $null
            isPlaying = $false
            progressMs = 0
            durationMs = 0
            shuffle = $null
            canSeek = $false
            canShuffle = $false
            volume = $audio.volume
            muted = $audio.muted
        }
    }

    $picked = Get-BestSession -Mgr $mgr
    if ($null -eq $picked -or $null -eq $picked.session) {
        $script:lastArtKey = ''
        $script:lastArtDataUrl = $null
        return [ordered]@{
            id = $RequestId
            ok = $true
            available = $true
            spotifyRunning = $spotifyRunning
            hasSession = $false
            appId = ''
            appLabel = ''
            isSpotify = $false
            title = ''
            artist = ''
            album = ''
            artDataUrl = $null
            isPlaying = $false
            progressMs = 0
            durationMs = 0
            shuffle = $null
            canSeek = $false
            canShuffle = $false
            volume = $audio.volume
            muted = $audio.muted
        }
    }

    $session = $picked.session
    $props = $picked.props
    if ($null -eq $props) {
        $props = Get-MediaPropsSafe -Session $session
    }

    $appId = ''
    try { $appId = [string]$session.SourceAppUserModelId } catch {}
    $isSpotify = ($appId -match 'spotify')
    $appLabel = Get-AppLabel -AppId $appId

    $title = ''
    $artist = ''
    $album = ''
    if ($null -ne $props) {
        try { if ($null -ne $props.Title) { $title = [string]$props.Title } } catch {}
        try { if ($null -ne $props.Artist) { $artist = [string]$props.Artist } } catch {}
        try { if ($null -ne $props.AlbumTitle) { $album = [string]$props.AlbumTitle } } catch {}
    }

    $isPlaying = $false
    $shuffle = $null
    $canSeek = $false
    $canShuffle = $false
    try {
        $pb = $session.GetPlaybackInfo()
        if ($null -ne $pb) {
            $isPlaying = ([string]$pb.PlaybackStatus -eq 'Playing')
            if ($null -ne $pb.IsShuffleActive) {
                $shuffle = [bool]$pb.IsShuffleActive
            }
            if ($null -ne $pb.Controls) {
                $canSeek = [bool]$pb.Controls.IsPlaybackPositionEnabled
                $canShuffle = [bool]$pb.Controls.IsShuffleEnabled
            }
        }
    } catch {}

    $durationMs = [int64]0
    $posMs = [int64]0
    try {
        $tl = $session.GetTimelineProperties()
        if ($null -ne $tl) {
            $durationMs = [int64][math]::Max(0, [math]::Round($tl.EndTime.TotalMilliseconds))
            $posMs = [int64][math]::Max(0, [math]::Round($tl.Position.TotalMilliseconds))
            if ($isPlaying -and $null -ne $tl.LastUpdatedTime -and $tl.LastUpdatedTime.Year -gt 2000) {
                $elapsedMs = ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalMilliseconds
                $posMs = $posMs + [int64]$elapsedMs
                if ($posMs -lt 0) { $posMs = [int64]0 }
                if ($posMs -gt $durationMs) { $posMs = $durationMs }
            }
        }
    } catch {}

    $artKey = "$appId|$title|$artist|$album"
    $artUnchanged = ($artKey -eq $script:lastArtKey -and $null -ne $script:lastArtDataUrl)
    $artDataUrl = if ($artUnchanged) { $null } else { Get-ThumbnailDataUrl -Props $props -ArtKey $artKey }

    return [ordered]@{
        id = $RequestId
        ok = $true
        available = $true
        spotifyRunning = $spotifyRunning
        hasSession = $true
        appId = $appId
        appLabel = $appLabel
        isSpotify = $isSpotify
        title = $title
        artist = $artist
        album = $album
        artDataUrl = $artDataUrl
        artUnchanged = $artUnchanged
        isPlaying = $isPlaying
        progressMs = $posMs
        durationMs = $durationMs
        shuffle = $shuffle
        canSeek = $canSeek
        canShuffle = $canShuffle
        volume = $audio.volume
        muted = $audio.muted
    }
}

$script:jsonSer = $null
try {
    Add-Type -AssemblyName System.Web.Extensions -ErrorAction Stop | Out-Null
    $script:jsonSer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $script:jsonSer.MaxJsonLength = 4194304
} catch {
    $script:jsonSer = $null
}

function Write-JsonResponse {
    param($Payload)
    if ($null -ne $script:jsonSer) {
        $json = $script:jsonSer.Serialize($Payload)
    } else {
        $json = $Payload | ConvertTo-Json -Compress -Depth 5
    }
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
}

function Handle-Request {
    param($Req)

    $reqId = ''
    if ($null -ne $Req -and $null -ne $Req.id) {
        $reqId = [string]$Req.id
    }
    $action = ''
    if ($null -ne $Req -and $null -ne $Req.action) {
        $action = ([string]$Req.action).Trim().ToLowerInvariant()
    }

    switch ($action) {
        'state' {
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'play' {
            $mgr = Get-SessionManager
            $picked = Get-BestSession -Mgr $mgr
            if ($null -ne $picked -and $null -ne $picked.session) {
                $snap = Get-SessionSnapshot -Picked $picked
                try { $null = Invoke-WinRtAsync -AsyncOp ($picked.session.TryPlayAsync()) -ResultType ([System.Boolean]) -TimeoutMs 2500 } catch {}
                Wait-PlaybackChange -Mgr $mgr -PrevPlaying $snap.isPlaying -PrevTitle $snap.title -PrevShuffle $snap.shuffle -Mode 'play' -MaxWaitMs 650
            } else {
                $null = Invoke-WakeSpotify
            }
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'pause' {
            $mgr = Get-SessionManager
            $picked = Get-BestSession -Mgr $mgr
            if ($null -ne $picked -and $null -ne $picked.session) {
                $snap = Get-SessionSnapshot -Picked $picked
                try { $null = Invoke-WinRtAsync -AsyncOp ($picked.session.TryPauseAsync()) -ResultType ([System.Boolean]) -TimeoutMs 2500 } catch {}
                Wait-PlaybackChange -Mgr $mgr -PrevPlaying $snap.isPlaying -PrevTitle $snap.title -PrevShuffle $snap.shuffle -Mode 'pause' -MaxWaitMs 650
            }
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'toggle' {
            $mgr = Get-SessionManager
            $picked = Get-BestSession -Mgr $mgr
            if ($null -ne $picked -and $null -ne $picked.session) {
                $snap = Get-SessionSnapshot -Picked $picked
                try { $null = Invoke-WinRtAsync -AsyncOp ($picked.session.TryTogglePlayPauseAsync()) -ResultType ([System.Boolean]) -TimeoutMs 2500 } catch {}
                Wait-PlaybackChange -Mgr $mgr -PrevPlaying $snap.isPlaying -PrevTitle $snap.title -PrevShuffle $snap.shuffle -Mode 'toggle' -MaxWaitMs 650
            } else {
                $null = Invoke-WakeSpotify
            }
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'next' {
            $mgr = Get-SessionManager
            $picked = Get-BestSession -Mgr $mgr
            if ($null -ne $picked -and $null -ne $picked.session) {
                $snap = Get-SessionSnapshot -Picked $picked
                try { $null = Invoke-WinRtAsync -AsyncOp ($picked.session.TrySkipNextAsync()) -ResultType ([System.Boolean]) -TimeoutMs 2500 } catch {}
                Wait-PlaybackChange -Mgr $mgr -PrevPlaying $snap.isPlaying -PrevTitle $snap.title -PrevShuffle $snap.shuffle -Mode 'track' -MaxWaitMs 650
            }
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'prev' {
            $mgr = Get-SessionManager
            $picked = Get-BestSession -Mgr $mgr
            if ($null -ne $picked -and $null -ne $picked.session) {
                $snap = Get-SessionSnapshot -Picked $picked
                try { $null = Invoke-WinRtAsync -AsyncOp ($picked.session.TrySkipPreviousAsync()) -ResultType ([System.Boolean]) -TimeoutMs 2500 } catch {}
                Wait-PlaybackChange -Mgr $mgr -PrevPlaying $snap.isPlaying -PrevTitle $snap.title -PrevShuffle $snap.shuffle -Mode 'track' -MaxWaitMs 650
            }
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'seek' {
            $posMs = [int64]0
            if ($null -ne $Req.positionMs) {
                $posMs = [int64][math]::Max(0, [double]$Req.positionMs)
            }
            $mgr = Get-SessionManager
            $picked = Get-BestSession -Mgr $mgr
            if ($null -ne $picked -and $null -ne $picked.session) {
                $ticks = [int64]($posMs * 10000)
                try { $null = Invoke-WinRtAsync -AsyncOp ($picked.session.TryChangePlaybackPositionAsync($ticks)) -ResultType ([System.Boolean]) -TimeoutMs 2500 } catch {}
                Start-Sleep -Milliseconds 120
            }
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'shuffle' {
            $enabled = [bool]$Req.enabled
            $mgr = Get-SessionManager
            $picked = Get-BestSession -Mgr $mgr
            if ($null -ne $picked -and $null -ne $picked.session) {
                $snap = Get-SessionSnapshot -Picked $picked
                try { $null = Invoke-WinRtAsync -AsyncOp ($picked.session.TryChangeShuffleActiveAsync($enabled)) -ResultType ([System.Boolean]) -TimeoutMs 2500 } catch {}
                Wait-PlaybackChange -Mgr $mgr -PrevPlaying $snap.isPlaying -PrevTitle $snap.title -PrevShuffle $snap.shuffle -Mode 'shuffle' -MaxWaitMs 650
            }
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'play_uri' {
            $uri = ''
            if ($null -ne $Req -and $null -ne $Req.uri) {
                $uri = ([string]$Req.uri).Trim()
            }
            if ($uri -cnotmatch '^spotify:(track|album|playlist|artist|episode):[A-Za-z0-9]{10,40}$') {
                return [ordered]@{
                    id = $reqId
                    ok = $false
                    error = 'Invalid Spotify URI'
                }
            }

            $hwnd = Ensure-SpotifyRunningWindow -MaxWaitMs 3500
            $hadSpotifySession = Test-HasSpotifySession
            try {
                Start-Process -FilePath $uri | Out-Null
            } catch {
                return [ordered]@{
                    id = $reqId
                    ok = $false
                    error = 'Failed to launch Spotify URI'
                }
            }

            if ($hadSpotifySession) {
                Start-Sleep -Milliseconds 900
            } else {
                Start-Sleep -Milliseconds 1800
            }

            $mgr = Get-SessionManager
            $picked = Get-BestSession -Mgr $mgr
            $spotifySession = $null
            $spotifyPlaying = $false
            if ($null -ne $picked -and $null -ne $picked.session) {
                $aid = ''
                try { $aid = [string]$picked.session.SourceAppUserModelId } catch {}
                if ($aid -match 'spotify') {
                    $spotifySession = $picked.session
                    try {
                        $pb = $spotifySession.GetPlaybackInfo()
                        if ($null -ne $pb -and [string]$pb.PlaybackStatus -eq 'Playing') {
                            $spotifyPlaying = $true
                        }
                    } catch {}
                }
            }

            if (-not $spotifyPlaying) {
                if ($null -ne $spotifySession) {
                    try { $null = Invoke-WinRtAsync -AsyncOp ($spotifySession.TryPlayAsync()) -ResultType ([System.Boolean]) -TimeoutMs 2500 } catch {}
                    Wait-PlaybackChange -Mgr $mgr -PrevPlaying $false -PrevTitle '' -PrevShuffle $null -Mode 'play' -MaxWaitMs 900
                } else {
                    if ($hwnd -eq [IntPtr]::Zero) {
                        $hwnd = Get-SpotifyMainWindowHandle
                    }
                    if ($hwnd -ne [IntPtr]::Zero -and $script:coreAudioReady) {
                        $null = [AbyssalCoreAudio.VolumeHelper]::WakeWindowPlayPause($hwnd)
                    }
                    $uriDeadline = [DateTime]::UtcNow.AddMilliseconds(900)
                    while ($true) {
                        Start-Sleep -Milliseconds 90
                        $p2 = Get-BestSession -Mgr $mgr
                        if ($null -ne $p2 -and $null -ne $p2.session) {
                            $aid2 = ''
                            try { $aid2 = [string]$p2.session.SourceAppUserModelId } catch {}
                            if ($aid2 -match 'spotify') {
                                $st2 = ''
                                try {
                                    $pb2 = $p2.session.GetPlaybackInfo()
                                    if ($null -ne $pb2) { $st2 = [string]$pb2.PlaybackStatus }
                                } catch {}
                                if ($st2 -eq 'Playing') { break }
                            }
                        }
                        if ([DateTime]::UtcNow -ge $uriDeadline) { break }
                    }
                }
            }

            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'volume' {
            $pct = 0
            if ($null -ne $Req.percent) {
                $pct = [int][math]::Max(0, [math]::Min(100, [math]::Round([double]$Req.percent)))
            }
            if ($script:coreAudioReady) {
                $null = [AbyssalCoreAudio.VolumeHelper]::SetVolumePercent($pct)
            }
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'mute' {
            $muted = [bool]$Req.muted
            if ($script:coreAudioReady) {
                $null = [AbyssalCoreAudio.VolumeHelper]::SetMute($muted)
            }
            return (Get-MediaStatePayload -RequestId $reqId)
        }
        'launch' {
            $null = Invoke-WakeSpotify
            $payload = Get-MediaStatePayload -RequestId $reqId
            $payload['launched'] = $true
            return $payload
        }
        default {
            return [ordered]@{
                id = $reqId
                ok = $false
                error = "Unsupported action: $action"
            }
        }
    }
}

# Main stdin JSON-lines loop
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) {
        break
    }
    $trimmed = $line.Trim()
    if ($trimmed.Length -eq 0) {
        continue
    }

    $reqId = ''
    try {
        $req = $trimmed | ConvertFrom-Json
        if ($null -ne $req -and $null -ne $req.id) {
            $reqId = [string]$req.id
        }
        $resp = Handle-Request -Req $req
        Write-JsonResponse -Payload $resp
    } catch {
        $msg = 'Media worker error'
        if ($null -ne $_.Exception -and -not [string]::IsNullOrWhiteSpace($_.Exception.Message)) {
            $msg = $_.Exception.Message
        }
        Write-JsonResponse -Payload ([ordered]@{
            id = $reqId
            ok = $false
            error = $msg
        })
    }
}
