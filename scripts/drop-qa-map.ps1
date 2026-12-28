# Only the guard-owned Spark copy may receive this Windows file drop.
param(
    [Parameter(Mandatory)][int]$EditorId,
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Map
)
$ErrorActionPreference = 'Stop'
$editor = Get-Process -Id $EditorId
if ($editor.Path -ne $Executable -or $editor.Name -ne 'GuiltySpark-workspace-lifecycle' -or
    [IO.Path]::GetFileName($Map) -ne 'bloodgulch.map' -or
    (Get-FileHash -LiteralPath $Map).Hash -ne '81764A451B60D93CB3F2471C4EFB6E7BC313E1C2F7105E0184F297E2A0AB475C') {
    throw 'Expected private Spark and the pinned CE Blood Gulch fixture'
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SparkDropTarget {
    [ComVisible(true), Guid("00000121-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IDropSource {
        [PreserveSig] int QueryContinueDrag(int escape, uint keys);
        [PreserveSig] int GiveFeedback(uint effect);
    }
    [ComVisible(true),ClassInterface(ClassInterfaceType.None)]
    public sealed class Source : IDropSource {
        public IntPtr window;
        public uint owner;
        public Point target;
        public int queries;
        public uint feedback;
        public int QueryContinueDrag(int escape, uint keys) {
            queries++;
            if (escape != 0 || keys != 0 || !GetCursorPos(out var p) || (p.X != target.X && p.X != target.X + 1) || p.Y != target.Y ||
                !Owns(window,owner,p)) return 0x40101; // cancel on interference
            if (feedback == 1) return 0x40100; // drop only on Copy
            return queries < 3 ? 0 : 0x40101;
        }
        public int GiveFeedback(uint effect) {
            feedback = effect;
            return 0x40102; // default cursor
        }
    }
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
    [ComImport,Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem {
        void BindToHandler(IntPtr context,ref Guid handler,ref Guid iid,out IntPtr data);
    }
    [DllImport("shell32.dll",CharSet=CharSet.Unicode,PreserveSig=false)]
    static extern void SHCreateItemFromParsingName(string path,IntPtr context,ref Guid iid,out IShellItem item);
    public static void Probe(IntPtr data,string file) {
        var obj=(System.Runtime.InteropServices.ComTypes.IDataObject)Marshal.GetObjectForIUnknown(data);
        var fmt = new System.Runtime.InteropServices.ComTypes.FORMATETC {
            cfFormat=15, tymed=System.Runtime.InteropServices.ComTypes.TYMED.TYMED_HGLOBAL,
            dwAspect=System.Runtime.InteropServices.ComTypes.DVASPECT.DVASPECT_CONTENT, lindex=-1};
        obj.GetData(ref fmt,out var medium);
        try {
            var value=new System.Text.StringBuilder(1024);
            if(DragQueryFileW(medium.unionmember,0,value,1024)==0 || !string.Equals(value.ToString(),file,StringComparison.OrdinalIgnoreCase))
                throw new Exception("Shell file data mismatch");
        } finally { ReleaseStgMedium(ref medium); }
    }
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)] static extern uint DragQueryFileW(IntPtr hdrop,uint index,System.Text.StringBuilder path,uint size);
    [DllImport("ole32.dll")] static extern void ReleaseStgMedium(ref System.Runtime.InteropServices.ComTypes.STGMEDIUM data);
    [DllImport("ole32.dll")] static extern int DoDragDrop(IntPtr data, IDropSource source, uint allowed, out uint result);
    public static void Copy(IntPtr window,uint owner,Point target,string file) {
        var itemId=typeof(IShellItem).GUID;
        SHCreateItemFromParsingName(file,IntPtr.Zero,ref itemId,out var item);
        IntPtr data=IntPtr.Zero;
        try {
            var handler=new Guid("b8c0bd9f-ed24-455c-83e6-d5390c4fe8c4"); // BHID_DataObject
            var iid=typeof(System.Runtime.InteropServices.ComTypes.IDataObject).GUID;
            item.BindToHandler(IntPtr.Zero,ref handler,ref iid,out data);
            Probe(data,file);
            var source=new Source{window=window,owner=owner,target=target};
            using (var timer=Release(window,owner,target)) {
                int hr=DoDragDrop(data,source,1,out uint result);
                Marshal.ThrowExceptionForHR(hr);
                if (hr!=0x40100 || result!=1) throw new Exception($"Drop returned {hr:X}, effect {result}, queries {source.queries}, target feedback {source.feedback} on {TargetInfo(target)}");
            }
        } finally {
            if (data!=IntPtr.Zero) Marshal.Release(data);
            Marshal.ReleaseComObject(item);
        }
    }
    [DllImport("user32.dll")] public static extern bool PostThreadMessage(uint thread, uint message, UIntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    // Queue a release in the private drag source's own message loop.
    // No physical click or keyboard input is generated on the desktop.
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
    public static System.Threading.Timer Release(IntPtr window,uint owner,Point target) {
        var tid = GetCurrentThreadId();
        int ticks=0;
        return new System.Threading.Timer(_ => {
            if (System.Threading.Interlocked.Increment(ref ticks)==1 &&
                GetCursorPos(out Point p) && p.X==target.X && p.Y==target.Y && Owns(window,owner,p)) {
                p.X++;
                if (Owns(window,owner,p) && SetCursorPos(p.X,p.Y)) return;
            }
            PostThreadMessage(tid,0x202,UIntPtr.Zero,new IntPtr((target.Y<<16)|(target.X&65535)));
        }, null, 100, 200);
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd, ref Point p);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    public static bool Owns(IntPtr hwnd, uint id, Point p) {
        uint pid;
        return hwnd != IntPtr.Zero && GetAncestor(WindowFromPoint(p),2) == hwnd &&
               GetWindowThreadProcessId(hwnd, out pid) != 0 && pid == id;
    }
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window,System.Text.StringBuilder text,int size);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr GetProp(IntPtr window,string name);
    static string TargetInfo(Point p) {
        var desc=new System.Text.StringBuilder();
        for(var win=WindowFromPoint(p);win!=IntPtr.Zero;win=GetAncestor(win,1)){
            var name=new System.Text.StringBuilder(120);
            GetClassName(win,name,120);
            desc.Append(name).Append(GetProp(win,"OleDropTargetInterface")==IntPtr.Zero ? " " : " [registered] ");
            if(GetAncestor(win,2)==win) break;
        }
        return desc.ToString();
    }
    public static Point Center(IntPtr hwnd, uint id) {
        Rect r;
        if (!GetClientRect(hwnd, out r)) throw new Exception("No editor client window");
        foreach (var y in new int[]{2,3,1})
            foreach (var x in new int[]{2,1,3}) {
                var p = new Point { X = r.Right*x/4, Y = r.Bottom*y/4 };
                if (ClientToScreen(hwnd, ref p) && Owns(hwnd,id,p)) return p;
            }
        throw new Exception("The private editor drop target is obscured");
    }
}
'@
$editor.Refresh()
$hwnd = $editor.MainWindowHandle
$target = [SparkDropTarget]::Center($hwnd,$EditorId)
$point = [Drawing.Point]::new($target.X,$target.Y)
if ([Windows.Forms.Application]::OleRequired() -ne [Threading.ApartmentState]::STA) { throw 'File drag requires an OLE apartment' }
$original = [Windows.Forms.Cursor]::Position
try {
    if ([Windows.Forms.Control]::MouseButtons -ne [Windows.Forms.MouseButtons]::None) { throw 'Mouse is in use' }
    [Windows.Forms.Cursor]::Position = $point
    [SparkDropTarget]::Copy($hwnd,$EditorId,$target,$Map)
    Write-Output 'Copy'
} finally {
    if ([Windows.Forms.Cursor]::Position.Equals($point) -or [Windows.Forms.Cursor]::Position.Equals([Drawing.Point]::new(($point.X+1),$point.Y))) { [Windows.Forms.Cursor]::Position = $original }
}
