import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const ICON_SIZE = 256;

/**
 * Extracts Windows shell icons (exe, lnk, ico, folders…) to PNG with alpha, at ICON_SIZE px.
 * Uses IShellItemImageFactory through PowerShell (no native Node addon needed) and falls back
 * to System.Drawing.Icon.ExtractAssociatedIcon (32 px) if that fails.
 */
const PS_SCRIPT = String.raw`
param([string]$JobsFile)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public static class RaidtechShellIcon {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx; public int cy; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IShellItemImageFactory ppv);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  public static void Save(string src, string dst, int size) {
    IShellItemImageFactory f;
    SHCreateItemFromParsingName(src, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out f);
    IntPtr hbm;
    int hr = f.GetImage(new SIZE { cx = size, cy = size }, 0x4 /* ICONONLY */, out hbm);
    if (hr != 0) Marshal.ThrowExceptionForHR(hr);
    try {
      using (Bitmap raw = Image.FromHbitmap(hbm)) {
        Rectangle r = new Rectangle(0, 0, raw.Width, raw.Height);
        BitmapData d = raw.LockBits(r, ImageLockMode.ReadOnly, raw.PixelFormat);
        try {
          using (Bitmap argb = new Bitmap(d.Width, d.Height, d.Stride, PixelFormat.Format32bppArgb, d.Scan0))
          using (Bitmap copy = new Bitmap(argb)) { copy.Save(dst, ImageFormat.Png); }
        } finally { raw.UnlockBits(d); }
      }
    } finally { DeleteObject(hbm); }
  }
}
"@
$jobs = Get-Content -Raw -LiteralPath $JobsFile | ConvertFrom-Json
foreach ($j in @($jobs)) {
  try { [RaidtechShellIcon]::Save($j.src, $j.out, [int]$j.size) }
  catch {
    try {
      $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($j.src)
      $bmp = $ico.ToBitmap(); $bmp.Save($j.out, [System.Drawing.Imaging.ImageFormat]::Png)
      $bmp.Dispose(); $ico.Dispose()
    } catch { Write-Output ("FAIL " + $j.src + " : " + $_.Exception.Message) }
  }
}
`;

export interface IconJob {
  src: string;
  out: string;
}

/** Stable cache key for an icon source (changes when the file changes). */
export async function iconKey(src: string): Promise<string | undefined> {
  // Installed apps (shell:AppsFolder\…) are not files: the shell resolves their icon.
  if (/^shell:/i.test(src)) return crypto.createHash("sha1").update(`${src.toLowerCase()}|${ICON_SIZE}`).digest("hex");
  try {
    const st = await fs.stat(src);
    return crypto.createHash("sha1").update(`${src}|${st.mtimeMs}|${ICON_SIZE}`).digest("hex");
  } catch {
    return undefined; // source missing: no icon
  }
}

export async function extractIcons(cacheDir: string, jobs: IconJob[]): Promise<string[]> {
  if (jobs.length === 0 || process.platform !== "win32") return [];
  await fs.mkdir(cacheDir, { recursive: true });

  // .png sources are just copied.
  const shellJobs: IconJob[] = [];
  for (const job of jobs) {
    if (/\.png$/i.test(job.src)) await fs.copyFile(job.src, job.out).catch(() => {});
    else shellJobs.push(job);
  }
  if (shellJobs.length === 0) return [];

  const scriptPath = path.join(cacheDir, "extract-icons.ps1");
  const jobsPath = path.join(cacheDir, `jobs-${process.pid}.json`);
  await fs.writeFile(scriptPath, PS_SCRIPT, "utf8");
  await fs.writeFile(jobsPath, JSON.stringify(shellJobs.map((j) => ({ ...j, size: ICON_SIZE }))), "utf8");
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath, jobsPath],
        { windowsHide: true, timeout: 60_000 },
        (err, out, errOut) => (err ? reject(new Error(errOut || err.message)) : resolve(out)),
      );
    });
    return stdout.split(/\r?\n/).filter((l) => l.startsWith("FAIL "));
  } finally {
    await fs.rm(jobsPath, { force: true });
  }
}
