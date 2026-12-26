// Entrypoint for the allocation scanner and QA process guard. These switches are
// local to this process; no Windows policy or original content is changed.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class SparkPhysicalMain {
    [StructLayout(LayoutKind.Sequential)]
    struct Limits {
        public long processTime, jobTime;
        public uint flags;
        public UIntPtr minWorkingSet, maxWorkingSet;
        public uint maxProcesses;
        public UIntPtr affinity;
        public uint priority, scheduling;
        public ulong readOps, writeOps, otherOps, readBytes, writeBytes, otherBytes;
        public UIntPtr processMemory, jobMemory, peakProcess, peakJob;
    }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern IntPtr CreateJobObjectW(IntPtr attrs, IntPtr name);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job,int kind,ref Limits limits,int size);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job,int kind,out Limits limits,int size,IntPtr written);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);

    // Standard Windows argv quoting. Never pass the command to a shell.
    static string Quote(string value) {
        var b=new StringBuilder("\"");
        int slashes=0;
        foreach(char ch in value) {
            if(ch=='\\') { slashes++; continue; }
            b.Append('\\',ch=='"' ? slashes*2+1 : slashes);
            b.Append(ch);
            slashes=0;
        }
        return b.Append('\\',slashes*2).Append('"').ToString();
    }

    [StructLayout(LayoutKind.Sequential)]
    struct Performance {
        public uint size;
        public UIntPtr commit, limit, peak, physical, available, cache, kernel, paged, nonpaged, pageSize;
        public uint handles, processes, threads;
    }
    [DllImport("psapi.dll",SetLastError=true)]
    static extern bool GetPerformanceInfo(out Performance info,int size);

    static int Memory() {
        Performance info;
        if(!GetPerformanceInfo(out info,Marshal.SizeOf(typeof(Performance))))return 1;
        ulong page=info.pageSize.ToUInt64();
        ulong free=info.limit.ToUInt64()-Math.Min(info.limit.ToUInt64(),info.commit.ToUInt64());
        Console.WriteLine((info.available.ToUInt64()*page)>>20);
        Console.WriteLine((free*page)>>20);
        return 0;
    }

    static int RunOwned(string[] args) {
        int seconds=int.Parse(args[2]);
        if(seconds<1 || seconds>900)return 2;
        using(var owner=Process.GetProcessById(int.Parse(args[1])))
        using(var self=Process.GetCurrentProcess()) {
            if(owner.HasExited || owner.StartTime>self.StartTime)return 125;
            // Assign only this fresh helper, before it creates any children.
            // Its sole non-inherited handle closes at process exit, even on a crash.
            var job=CreateJobObjectW(IntPtr.Zero,IntPtr.Zero);
            var limits=new Limits { flags=0x2000|0x20, priority=0x4000 };
            ulong budget=args[0]=="--run-core-types"?2048UL:args[0]=="--run-tag-check"?512UL:args[0]=="--run-types"?1152UL:1536UL;
            bool focused=args[0]!="--run-owned";
            if(focused) {
                // JOB_OBJECT_LIMIT_JOB_MEMORY applies to the supervisor and every descendant.
                limits.flags|=0x200;
                limits.jobMemory=new UIntPtr(budget << 20);
            }
            if(job==IntPtr.Zero || !SetInformationJobObject(job,9,ref limits,Marshal.SizeOf(limits)) ||
               !AssignProcessToJobObject(job,self.Handle))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            var line=new StringBuilder();
            for(int i=4;i<args.Length;i++)line.Append(Quote(args[i])).Append(' ');
            var start=new ProcessStartInfo(args[3],line.ToString()) { UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardOutput=true,RedirectStandardError=true };
            var clock=Stopwatch.StartNew();
            using(var child=Process.Start(start)) {
                // A hidden Windows child otherwise loses the invoking terminal.
                // Drain both pipes concurrently without accumulating compiler logs.
                var stdout=child.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());
                var stderr=child.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
                while(!child.WaitForExit(250)) {
                    if(owner.HasExited)return 125;
                    if(clock.Elapsed.TotalSeconds>=seconds)return 124;
                }
                // A grandchild may hold a pipe open. Always reach job teardown.
                System.Threading.Tasks.Task.WaitAll(new[]{stdout,stderr},1000);
                if(focused) {
                    Limits info;
                    if(!QueryInformationJobObject(job,9,out info,Marshal.SizeOf(limits),IntPtr.Zero) ||
                        info.jobMemory!=limits.jobMemory || (info.flags&0x200)==0) return 126;
                    Console.Error.WriteLine("Focused check peak job commit {0} MiB of {1} MiB",
                        (info.peakJob.ToUInt64()+1048575)>>20,info.jobMemory.ToUInt64()>>20);
                }
                return child.ExitCode;
            }
        }
    }

    public static int Main(string[] args) {
        if(args.Length==1 && args[0]=="--memory")return Memory();
        if(args.Length>=4 && (args[0]=="--run-owned" || args[0]=="--run-core-types" || args[0]=="--run-focused" || args[0]=="--run-tag-check" || args[0]=="--run-types")){
            try{return RunOwned(args);}
            catch(Exception error){Console.Error.WriteLine(error.Message);return 126;}
        }
        if(args.Length>=2&&args[0]=="--summary"){
            if(args.Length>130)return 2;
            System.AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
            System.AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
            var names=new string[args.Length-2];System.Array.Copy(args,2,names,0,names.Length);
            try{System.Console.WriteLine(SparkPhysicalAudit.Summary(args[1],names));return 0;}
            catch(System.Exception error){System.Console.Error.WriteLine(error.Message);return 1;}
        }
        if(args.Length < 2 || args.Length > 3) return 2;
        System.AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        System.AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
        long minimum = args.Length == 3 ? long.Parse(args[2]) : 40L * 1024 * 1024;
        SparkPhysicalAudit.Run(new string[]{"review"},
            new string[]{System.IO.Path.GetFullPath(args[0])},
            System.IO.Path.GetFullPath(args[1]), minimum, new string[0]);
        return 0;
    }
}
