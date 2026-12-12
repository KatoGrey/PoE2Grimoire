// One cursor-local crop per request. Never touch the clipboard, disk or network.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using Windows.Storage.Streams;
using System.Text;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using Windows.Media.Ocr;
using Windows.Graphics.Imaging;
using Windows.Globalization;

class TooltipReader {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int L,T,R,B; }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out Rect r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd, ref Point p);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder s, int n);
    static readonly JavaScriptSerializer JSON = new JavaScriptSerializer();
    static OcrEngine engine;

    static string Scan() {
        IntPtr window = GetForegroundWindow();
        var title = new StringBuilder(128);
        GetWindowText(window,title,title.Capacity);
        Rect client; Point mouse, origin=new Point();
        if(title.ToString()!="Path of Exile 2" || !GetClientRect(window,out client) ||
           !ClientToScreen(window,ref origin) || !GetCursorPos(out mouse)) return "[]";
        var game = new Rectangle(origin.X,origin.Y,client.R,client.B);
        if(!game.Contains(mouse) || client.B<300) return "[]";
        // PoE tooltip panels scale with viewport height and usually face the center.
        int reach = Math.Min(1500,(int)(client.B*0.61));
        int up = Math.Min(1700,(int)(client.B*0.78));
        var crop = Rectangle.Intersect(game,new Rectangle(mouse.X-reach,mouse.Y-up,reach*2,up+reach/2));
        if (crop.Width < 50 || crop.Height < 40 || GetForegroundWindow()!=window) return "[]";
        // GDI may leave the alpha byte unset. Treat the screen as opaque before resizing.
        using(var bmp = new Bitmap(crop.Width,crop.Height,PixelFormat.Format32bppRgb)){
            using(var g=Graphics.FromImage(bmp)) g.CopyFromScreen(crop.Location,Point.Empty,crop.Size);
            if(GetForegroundWindow()!=window) return "[]";
            double ratio=Math.Min(1.0, 1560.0 / Math.Max(crop.Width,crop.Height));
            using(var scaled=new Bitmap(bmp,(int)(crop.Width*ratio),(int)(crop.Height*ratio))){
                return Recognize(scaled,crop.Location,ratio);
            }
        }
    }

    static string Recognize(Bitmap image,Point origin,double scale){
        var rect=new Rectangle(Point.Empty,image.Size);
        var bits=image.LockBits(rect,ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
        var bytes=new byte[bits.Stride*bits.Height];
        try { Marshal.Copy(bits.Scan0,bytes,0,bytes.Length); }
        finally { image.UnlockBits(bits); }
        using(var sw=new SoftwareBitmap(BitmapPixelFormat.Bgra8,image.Width,image.Height,BitmapAlphaMode.Ignore)){
            using(var writer=new DataWriter()) {
                writer.WriteBytes(bytes);
                sw.CopyFromBuffer(writer.DetachBuffer());
            }
            var operation=engine.RecognizeAsync(sw);
            while (operation.Status==Windows.Foundation.AsyncStatus.Started) System.Threading.Thread.Sleep(5);
            var lines=operation.GetResults().Lines;
            var result=new List<object>();
            foreach(var line in lines){
                if(line.Text.Length<3 || line.Text.Length>90 || line.Words.Count==0) continue;
                var a=line.Words[0].BoundingRect;
                var b=line.Words[line.Words.Count-1].BoundingRect;
                result.Add(new {text=line.Text, x=origin.X+(int)(a.X/scale), y=origin.Y+(int)(a.Y/scale),
                    width=(int)((b.Right-a.Left)/scale),height=(int)(a.Height/scale)});
            }
            return JSON.Serialize(result);
        }
    }

    static int Main(string[] args){
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        Console.OutputEncoding=new UTF8Encoding(false);
        engine=OcrEngine.TryCreateFromLanguage(new Language("en-US")) ?? OcrEngine.TryCreateFromUserProfileLanguages();
        if(engine==null) return 2;
        if(args.Length==1 && args[0]=="--self-test"){
            using(var image=new Bitmap(700,120)) {
                using(var g=Graphics.FromImage(image))
                using(var font=new Font("Georgia",26,FontStyle.Bold)){
                    g.Clear(Color.Black);
                    g.DrawString("DIVINE ORB",font,Brushes.Gold,170,25);
                }
                Console.WriteLine(Recognize(image,Point.Empty,1));
            }
            return 0;
        }
        string command;
        while((command=Console.ReadLine())!=null){
            if(command!="read") break;
            try {Console.WriteLine(Scan());}
            catch(Exception){Console.WriteLine("[]");}
        }
        return 0;
    }
}
