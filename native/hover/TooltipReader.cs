// One foreground-game capture per manual request. Only OCR labels and bounds
// leave this process. No game input, clipboard, file or network access.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

class TooltipReader {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int L,T,R,B; }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out Rect r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd, ref Point p);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder s, int n);
    static readonly JavaScriptSerializer JSON = new JavaScriptSerializer();
    static readonly Regex BrowserSuffixRx = new Regex(
        @"(?: and \d+ more pages?)?(?: [-|–—] (?:Personal|Work|Profile \d+|InPrivate|Guest))? [-|–—] (?:Google Chrome(?: (?:Beta|Dev|Canary))?|Microsoft Edge(?: (?:Beta|Dev|Canary))?|Brave|Opera(?: GX)?|Mozilla Firefox|Firefox)$",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);
    static readonly Regex BrandRx = new Regex(
        @"^(?:nvidia )?geforce ?now(?: streaming)?$",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);
    static readonly Regex BrandMentionRx = new Regex(
        @"geforce ?now",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);
    static readonly Regex GameRx = new Regex(
        @"^path of exile 2(?: \((?:steam|epic games|grinding gear games)\))?$",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);
    static readonly Regex CaptionSplitRx = new Regex(
        @" (?:on|sur|auf|en|su|via|[-|–—]) ",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);
    static readonly Regex MultiSpaceRx = new Regex(@"\s+", RegexOptions.Compiled);
    static OcrEngine engine;
    [ComImport, Guid("5B0D3235-4DBA-4D44-865E-8F1D0E4FD04D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMemoryBufferByteAccess {
        void GetBuffer(out IntPtr data, out uint capacity);
    }

    static string NormalizeCaption(string raw) {
        string cleaned = raw.Replace("\u2122", "").Replace("\u00ae", "").Replace("\u200b", "").Trim();
        return MultiSpaceRx.Replace(cleaned, " ");
    }

    static bool IsValidStreamCaption(string rawTitle, bool allowBrowser) {
        string norm = NormalizeCaption(rawTitle);
        string check = allowBrowser ? BrowserSuffixRx.Replace(norm, "").Trim() : norm;
        if (allowBrowser && !BrandMentionRx.IsMatch(check)) return false;
        if (BrandRx.IsMatch(check) || GameRx.IsMatch(check)) return true;
        string[] parts = CaptionSplitRx.Split(check);
        if (parts.Length != 2) return false;
        return (GameRx.IsMatch(parts[0]) && BrandRx.IsMatch(parts[1])) ||
               (BrandRx.IsMatch(parts[0]) && GameRx.IsMatch(parts[1]));
    }

    static bool IsBrowserProcess(string exe) {
        return exe.Equals("chrome",StringComparison.OrdinalIgnoreCase) ||
            exe.Equals("msedge",StringComparison.OrdinalIgnoreCase) ||
            exe.Equals("brave",StringComparison.OrdinalIgnoreCase) ||
            exe.Equals("opera",StringComparison.OrdinalIgnoreCase) ||
            exe.Equals("firefox",StringComparison.OrdinalIgnoreCase);
    }

    static bool IsStreamClient(IntPtr window, bool allowBrowser) {
        int pid;
        if (GetWindowThreadProcessId(window,out pid) == 0 || pid <= 0) return false;
        using (var process = System.Diagnostics.Process.GetProcessById(pid)) {
            string exe = process.ProcessName;
            // stream-browser strictly allows browser processes only; stream strictly allows native GFN only.
            if (allowBrowser) return IsBrowserProcess(exe);
            return exe.Equals("GeForceNOW",StringComparison.OrdinalIgnoreCase) ||
                exe.Equals("GeForceNOWStreamer",StringComparison.OrdinalIgnoreCase);
        }
    }

    static Rectangle GameBounds(IntPtr window, IntPtr stream, bool allowBrowser, ref string expectedTitle) {
        if (window == IntPtr.Zero || GetForegroundWindow() != window) return Rectangle.Empty;
        // The main process authorizes a specific streaming window. Browser windows are
        // accepted only when explicitly requested via stream-browser with a valid whole GeForce NOW caption.
        if (stream != IntPtr.Zero && (window != stream || !IsStreamClient(window,allowBrowser))) return Rectangle.Empty;
        var title = new StringBuilder(256);
        int len = GetWindowText(window,title,title.Capacity);
        if (len <= 0 || len >= title.Capacity - 1) return Rectangle.Empty;
        string titleText = title.ToString();
        if (stream != IntPtr.Zero && !IsValidStreamCaption(titleText,allowBrowser)) return Rectangle.Empty;
        if (expectedTitle == null) expectedTitle = titleText;
        Rect client;
        Point origin = Point.Empty;
        if(titleText != expectedTitle || !GetClientRect(window,out client) ||
            !ClientToScreen(window,ref origin) || client.R < 480 || client.B < 270) return Rectangle.Empty;
        return new Rectangle(origin.X,origin.Y,client.R,client.B);
    }

    static string Scan(Rectangle? viewport, int delay, IntPtr stream, bool allowBrowser) {
        IntPtr window = GetForegroundWindow();
        string expectedTitle = stream == IntPtr.Zero ? "Path of Exile 2" : null;
        var game = GameBounds(window,stream,allowBrowser,ref expectedTitle);
        if (game.IsEmpty) return "[]";
        Rectangle crop;
        if (viewport.HasValue) {
            // This is still the original request. Wait for the panel animation
            // before taking the single frame, never resample the screen.
            if (delay > 0) System.Threading.Thread.Sleep(delay);
            crop = Rectangle.Intersect(game,viewport.Value);
        } else {
            Point mouse;
            if (!GetCursorPos(out mouse) || !game.Contains(mouse)) return "[]";
            int reach = Math.Min(1500,(int)(game.Height*0.61));
            int up = Math.Min(1700,(int)(game.Height*0.78));
            crop = Rectangle.Intersect(game,new Rectangle(mouse.X-reach,mouse.Y-up,reach*2,up+reach/2));
        }
        if (crop.Width < 50 || crop.Height < 40 || (long)crop.Width*crop.Height > 36000000 ||
            GameBounds(window,stream,allowBrowser,ref expectedTitle) != game) return "[]";
        using(var bmp = new Bitmap(crop.Width,crop.Height,PixelFormat.Format32bppRgb)){
            using(var g = Graphics.FromImage(bmp)) g.CopyFromScreen(crop.Location,Point.Empty,crop.Size);
            if (GameBounds(window,stream,allowBrowser,ref expectedTitle) != game) return "[]";
            return ProcessFrame(bmp,crop.Location,viewport.HasValue);
        }
    }

    static string ProcessFrame(Bitmap source, Point origin, bool viewport) {
        // Preserve enough vertical resolution for small labels on 21:9 and 32:9.
        double limit = Math.Min((double)OcrEngine.MaxImageDimension, viewport ? 4608 : 1560);
        double ratio = Math.Min(1.0,limit / Math.Max(source.Width,source.Height));
        if (viewport) ratio = Math.Min(ratio,1440.0 / source.Height);
        if (ratio >= 1) return Recognize(source,origin,source.Size);
        var size = new Size((int)(source.Width*ratio),(int)(source.Height*ratio));
        using(var scaled = new Bitmap(source,size)) return Recognize(scaled,origin,source.Size);
    }

    // Let GDI+ write directly into the Windows OCR bitmap. No full-size
    // managed array or second WinRT byte stream on the normal path.
    static bool FillBitmap(Bitmap image, SoftwareBitmap target, Rectangle rect) {
        using (var buffer = target.LockBuffer(BitmapBufferAccessMode.Write))
        using (var memory = buffer.CreateReference()) {
            var access = memory as IMemoryBufferByteAccess;
            if (access == null) return false;
            IntPtr data;
            uint capacity;
            access.GetBuffer(out data, out capacity);
            var plane = buffer.GetPlaneDescription(0);
            if (data == IntPtr.Zero || plane.StartIndex < 0 || plane.Stride != rect.Width*4 ||
                plane.StartIndex + (long)plane.Stride*rect.Height > capacity) return false;
            var input = new BitmapData {
                Width = rect.Width, Height = rect.Height, Stride = plane.Stride,
                PixelFormat = PixelFormat.Format32bppArgb, Scan0 = IntPtr.Add(data,plane.StartIndex)
            };
            var bits = image.LockBits(rect,ImageLockMode.ReadOnly | ImageLockMode.UserInputBuffer,
                input.PixelFormat,input);
            image.UnlockBits(bits);
            return true;
        }
    }

    static string Recognize(Bitmap image, Point origin, Size original) {
        var rect = new Rectangle(Point.Empty,image.Size);
        using(var sw = new SoftwareBitmap(BitmapPixelFormat.Bgra8,image.Width,image.Height,BitmapAlphaMode.Ignore)){
            bool filled;
            try { filled = FillBitmap(image,sw,rect); }
            catch (ExternalException) { filled = false; }
            catch (ArgumentException) { filled = false; }
            if (!filled) {
                // Compatibility path for unusual strides or a missing buffer interface.
                var bits = image.LockBits(rect,ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
                var bytes = new byte[bits.Stride*bits.Height];
                try { Marshal.Copy(bits.Scan0,bytes,0,bytes.Length); }
                finally { image.UnlockBits(bits); }
                try {
                    using(var writer = new DataWriter()) {
                        writer.WriteBytes(bytes);
                        sw.CopyFromBuffer(writer.DetachBuffer());
                    }
                } finally { Array.Clear(bytes,0,bytes.Length); }
            }
            var operation = engine.RecognizeAsync(sw);
            using(var completed = new System.Threading.ManualResetEventSlim(false)) {
                operation.Completed = (sender,status) => completed.Set();
                completed.Wait();
            }
            var lines = operation.GetResults().Lines;
            var result = new List<object>();
            double sx = (double)original.Width/image.Width;
            double sy = (double)original.Height/image.Height;
            foreach(var line in lines) {
                // OCR may join labels in adjacent columns. Split only across
                // substantial gaps, and union the bounds of all words.
                int start = 0;
                while(start < line.Words.Count) {
                    var word = line.Words[start++];
                    var a = word.BoundingRect;
                    double left=a.Left, right=a.Right, top=a.Top, bottom=a.Bottom;
                    var text = new StringBuilder(word.Text);
                    while(start < line.Words.Count) {
                        var next = line.Words[start];
                        var b = next.BoundingRect;
                        if (b.Left-right > 1.7*Math.Max(bottom-top,b.Height)) break;
                        left=Math.Min(left,b.Left);
                        right=Math.Max(right,b.Right);
                        top=Math.Min(top,b.Top);
                        bottom=Math.Max(bottom,b.Bottom);
                        text.Append(' ').Append(next.Text);
                        start++;
                    }
                    if (text.Length < 3 || text.Length > 90) continue;
                    int x = (int)Math.Floor(left*sx), y = (int)Math.Floor(top*sy);
                    result.Add(new { text=text.ToString(), x=origin.X+x, y=origin.Y+y,
                        width=(int)Math.Ceiling(right*sx)-x,height=(int)Math.Ceiling(bottom*sy)-y });
                }
            }
            return JSON.Serialize(result);
        }
    }

    static int Main(string[] args) {
        try {
            using (var process = System.Diagnostics.Process.GetCurrentProcess())
                process.PriorityClass = System.Diagnostics.ProcessPriorityClass.BelowNormal;
        } catch (System.ComponentModel.Win32Exception) { /* Keep recognition available. */ }
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        Console.OutputEncoding = new UTF8Encoding(false);
        engine = OcrEngine.TryCreateFromLanguage(new Language("en-US")) ?? OcrEngine.TryCreateFromUserProfileLanguages();
        if(engine == null) return 2;
        // A local readability check, using a generated frame only. Never enter the capture loop for a test.
        if(args.Length == 1 && (args[0] == "--sample-1080" || args[0] == "--sample-1440")) {
            int height = args[0] == "--sample-1440" ? 1440 : 1080;
            int width = height*16/9;
            using(var image = new Bitmap(width,height))
            using(var compressed = new System.IO.MemoryStream()) {
                using(var g = Graphics.FromImage(image))
                using(var font = new Font("Georgia",height / 54,FontStyle.Bold,GraphicsUnit.Pixel)) {
                    g.Clear(Color.FromArgb(18,17,20));
                    g.DrawString("DIVINE ORB",font,Brushes.Gold,width/5,height/3);
                    g.DrawString("VIPER STRIKE",font,Brushes.White,width*2/3,height*2/3);
                }
                image.Save(compressed,ImageFormat.Jpeg);
                compressed.Position = 0;
                using(var decoded = new Bitmap(compressed))
                using(var data = new Bitmap(decoded)) Console.WriteLine(ProcessFrame(data,Point.Empty,true));
            }
            return 0;
        }
        if(args.Length == 1 && (args[0] == "--self-test" || args[0] == "--self-test-viewport")) {
            bool viewport = args[0] == "--self-test-viewport";
            using(var image = viewport ? new Bitmap(5120,1440) : new Bitmap(700,120)) {
                using(var g = Graphics.FromImage(image))
                using(var font = new Font("Georgia",26,FontStyle.Bold)){
                    g.Clear(Color.Black);
                    g.DrawString("DIVINE ORB",font,Brushes.Gold,170,25);
                    if (viewport) g.DrawString("VIPER STRIKE",font,Brushes.White,4510,1200);
                }
                Console.WriteLine(ProcessFrame(image,viewport ? new Point(-5120,0) : Point.Empty,viewport));
            }
            return 0;
        }
        string command;
        while((command=Console.ReadLine()) != null) {
            try {
                IntPtr stream = IntPtr.Zero;
                bool allowBrowser = false;
                if (command.StartsWith("stream ",StringComparison.Ordinal) ||
                    command.StartsWith("stream-browser ",StringComparison.Ordinal)) {
                    allowBrowser = command.StartsWith("stream-browser ",StringComparison.Ordinal);
                    int prefix = allowBrowser ? 15 : 7;
                    int end = command.IndexOf(' ',prefix);
                    long hwnd;
                    if (end < prefix + 1 || !long.TryParse(command.Substring(prefix,end-prefix),out hwnd) || hwnd <= 0) return 3;
                    stream = new IntPtr(hwnd);
                    command = command.Substring(end+1);
                }
                if (command == "read") Console.WriteLine(Scan(null,0,stream,allowBrowser));
                else {
                    var parts = command.Split(' ');
                    int x,y,w,h,delay;
                    if (parts.Length != 6 || parts[0] != "viewport" ||
                        !int.TryParse(parts[1],out x) || !int.TryParse(parts[2],out y) ||
                        !int.TryParse(parts[3],out w) || !int.TryParse(parts[4],out h) ||
                        !int.TryParse(parts[5],out delay) || delay<0 || delay>1400 ||
                        w<1 || h<1 || w>32768 || h>32768) return 3;
                    Console.WriteLine(Scan(new Rectangle(x,y,w,h),delay,stream,allowBrowser));
                }
            } catch(Exception) { Console.WriteLine("[]"); }
        }
        return 0;
    }
}
