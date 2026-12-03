import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const ICON_SIZE = 256;

/** Bump to extract every icon again (cache keys change). */
const ICON_VERSION = 2;

/**
 * Extracts Windows icons (installed apps, exe, lnk, ico, folders…) to PNG with alpha, at ICON_SIZE px.
 * Runs in Windows PowerShell (no native Node addon needed):
 *  1. the shell's image (IShellItemImageFactory), what Explorer and the Start menu show;
 *  2. when that is poor (an app with only a small icon: Windows centers it in a faint frame),
 *     the exe's own icon at full size (PrivateExtractIcons scales the biggest one);
 *  3. then the transparent margins are cropped, so every app fills its tile the same way.
 */
const PS_SCRIPT = String.raw`
param([string]$JobsFile)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
public static class RaidtechShellIcon {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx; public int cy; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IShellItemImageFactory ppv);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint PrivateExtractIcons(string file, int index, int cx, int cy, IntPtr[] icons, int[] ids, uint count, uint flags);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
  [DllImport("shell32.dll")] static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint flags, IntPtr token, out IntPtr path);

  // The shell's image of an item, as a 32-bit ARGB bitmap.
  static Bitmap Shell(string src, int size) {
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
          using (Bitmap argb = new Bitmap(d.Width, d.Height, d.Stride, PixelFormat.Format32bppArgb, d.Scan0)) { return new Bitmap(argb); }
        } finally { raw.UnlockBits(d); }
      }
    } finally { DeleteObject(hbm); }
  }

  // The file behind an icon source, when it holds icons itself (installed desktop apps are often a path).
  static string IconFile(string src) {
    string p = src;
    if (p.StartsWith("shell:AppsFolder\\", StringComparison.OrdinalIgnoreCase)) p = p.Substring(17);
    Match m = Regex.Match(p, @"^\{([0-9A-Fa-f-]{36})\}\\(.+)$");
    if (m.Success) {
      IntPtr ptr;
      if (SHGetKnownFolderPath(new Guid(m.Groups[1].Value), 0, IntPtr.Zero, out ptr) != 0) return null;
      string folder = Marshal.PtrToStringUni(ptr);
      Marshal.FreeCoTaskMem(ptr);
      p = Path.Combine(folder, m.Groups[2].Value);
    }
    if (!Regex.IsMatch(p, @"\.(exe|dll|ico)$", RegexOptions.IgnoreCase)) return null;
    try { return File.Exists(p) ? p : null; } catch { return null; }
  }

  // The file's biggest icon, scaled to size (with alpha).
  static Bitmap FromFile(string file, int size) {
    IntPtr[] h = new IntPtr[1];
    int[] ids = new int[1];
    if (PrivateExtractIcons(file, 0, size, size, h, ids, 1, 0) == 0 || h[0] == IntPtr.Zero) return null;
    try { using (Icon ico = Icon.FromHandle(h[0])) { return ico.ToBitmap(); } }
    finally { DestroyIcon(h[0]); }
  }

  static int[] Pixels(Bitmap b) {
    BitmapData d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    try {
      int[] px = new int[b.Width * b.Height];
      for (int y = 0; y < b.Height; y++) Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), px, y * b.Width, b.Width);
      return px;
    } finally { b.UnlockBits(d); }
  }

  // Box of the clearly visible pixels (not the faint frame Windows draws around small icons, nor soft shadows).
  static Rectangle Content(Bitmap b, int[] px) {
    int minX = b.Width, minY = b.Height, maxX = -1, maxY = -1;
    for (int y = 0; y < b.Height; y++)
      for (int x = 0; x < b.Width; x++)
        if (((px[y * b.Width + x] >> 24) & 0xff) > 80) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
    return maxX < 0 ? Rectangle.Empty : new Rectangle(minX, minY, maxX - minX + 1, maxY - minY + 1);
  }

  // An app with only a small icon: Windows centers it (in a faint frame) instead of scaling it.
  static bool Poor(Bitmap b, int size) {
    Rectangle c = Content(b, Pixels(b));
    return c.IsEmpty || Math.Max(c.Width, c.Height) < size * 0.5;
  }

  // Crops the transparent margins and scales the icon to fill size x size (centered, aspect kept).
  static Bitmap Fit(Bitmap b, int size) {
    Rectangle c = Content(b, Pixels(b));
    if (c.IsEmpty) c = new Rectangle(0, 0, b.Width, b.Height);
    float scale = (float)size / Math.Max(c.Width, c.Height);
    float w = c.Width * scale, h = c.Height * scale;
    Bitmap outp = new Bitmap(size, size, PixelFormat.Format32bppArgb);
    using (Graphics g = Graphics.FromImage(outp)) {
      g.InterpolationMode = InterpolationMode.HighQualityBicubic;
      g.PixelOffsetMode = PixelOffsetMode.HighQuality;
      g.SmoothingMode = SmoothingMode.HighQuality;
      g.CompositingQuality = CompositingQuality.HighQuality;
      g.DrawImage(b, new RectangleF((size - w) / 2, (size - h) / 2, w, h), c, GraphicsUnit.Pixel);
    }
    return outp;
  }

  public static void Save(string src, string dst, int size) {
    Bitmap b = null;
    try { b = Shell(src, size); } catch { }
    if (b == null || Poor(b, size)) {
      string file = IconFile(src);
      Bitmap alt = null;
      if (file != null) { try { alt = FromFile(file, size); } catch { } }
      if (alt == null && b == null) { try { using (Icon ico = Icon.ExtractAssociatedIcon(src)) { alt = ico.ToBitmap(); } } catch { } }
      if (alt != null) { if (b != null) b.Dispose(); b = alt; }
    }
    if (b == null) throw new Exception("no icon");
    try { using (Bitmap fit = Fit(b, size)) { fit.Save(dst, ImageFormat.Png); } }
    finally { b.Dispose(); }
  }
}
"@
$jobs = Get-Content -Raw -LiteralPath $JobsFile | ConvertFrom-Json
foreach ($j in @($jobs)) {
  try { [RaidtechShellIcon]::Save($j.src, $j.out, [int]$j.size) }
  catch { Write-Output ("FAIL " + $j.src + " : " + $_.Exception.Message) }
}
`;

export interface IconJob {
  src: string;
  out: string;
}

/** Stable cache key for an icon source (changes when the file changes). */
export async function iconKey(src: string): Promise<string | undefined> {
  // Installed apps (shell:AppsFolder\…) are not files: the shell resolves their icon.
  if (/^shell:/i.test(src)) return crypto.createHash("sha1").update(`${src.toLowerCase()}|${ICON_SIZE}|v${ICON_VERSION}`).digest("hex");
  try {
    const st = await fs.stat(src);
    return crypto.createHash("sha1").update(`${src}|${st.mtimeMs}|${ICON_SIZE}|v${ICON_VERSION}`).digest("hex");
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
