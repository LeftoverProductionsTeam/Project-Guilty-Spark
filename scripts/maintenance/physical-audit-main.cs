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

    static bool ReadHeadroom(out ulong ramMiB,out ulong commitMiB) {
        ramMiB=commitMiB=0;
        Performance info;
        if(!GetPerformanceInfo(out info,Marshal.SizeOf(typeof(Performance))))return false;
        ulong page=info.pageSize.ToUInt64();
        ulong free=info.limit.ToUInt64()-Math.Min(info.limit.ToUInt64(),info.commit.ToUInt64());
        if(page==0)return false;
        ramMiB=(info.available.ToUInt64()*page)>>20;
        commitMiB=(free*page)>>20;
        return true;
    }
    static int Memory() {
        ulong ram,commit;
        if(!ReadHeadroom(out ram,out commit))return 1;
        Console.WriteLine(ram);
        Console.WriteLine(commit);
        return 0;
    }

    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job,int kind,IntPtr buffer,int size,IntPtr written);
    [DllImport("kernel32.dll")]
    static extern bool GetSystemTimes(out long idle,out long kernel,out long user);
    [StructLayout(LayoutKind.Sequential)]
    struct CpuRate { public uint flags, rate; }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job,int kind,ref CpuRate rate,int size);

    // Sample only the private job. Phase peaks include concurrent siblings.
    sealed class JobMeter {
        readonly string[] phases={"other","compile","link","package","editor","gameplay"};
        readonly long[] resident=new long[6],commit=new long[6],elapsed=new long[6];
        long last,checkedAt,idle,total;
        int hot,cool;
        bool capped;
        void Adjust(IntPtr job,long now) {
            if(total!=0 && now-checkedAt<5000)return;
            long i,k,u;
            if(!GetSystemTimes(out i,out k,out u))return;
            long delta=k+u-total;
            if(total!=0 && delta>0) {
                double busy=1.0-(double)(i-idle)/delta;
                hot=busy>=0.90?hot+1:0;
                cool=busy<0.80?cool+1:0;
                if((!capped && hot>=3)||(capped && cool>=2)){
                    var cap=new CpuRate{flags=capped?0u:5u,rate=capped?0u:7500u};
                    if(SetInformationJobObject(job,15,ref cap,Marshal.SizeOf(cap))){
                        capped=!capped;
                        Console.Error.WriteLine("Spark job CPU cap {0}",capped?"75%":"released");
                    } else {
                        Console.Error.WriteLine("Job CPU control unavailable ({0}), retaining reduced priority",Marshal.GetLastWin32Error());
                    }
                    hot=cool=0;
                }
            }
            idle=i; total=k+u; checkedAt=now;
        }
        public void Sample(IntPtr job,long now) {
            Adjust(job,now);
            int size=8+256*IntPtr.Size;
            IntPtr buffer=Marshal.AllocHGlobal(size);
            try {
                if(!QueryInformationJobObject(job,3,buffer,size,IntPtr.Zero))return;
                long ws=0,pm=0;
                int phase=0;
                for(int n=0;n<Marshal.ReadInt32(buffer,4);n++){
                    try {
                        using(var p=Process.GetProcessById(Marshal.ReadIntPtr(buffer,8+n*IntPtr.Size).ToInt32())){
                            string name=p.ProcessName.ToLowerInvariant();
                            ws+=p.WorkingSet64;
                            pm+=p.PrivateMemorySize64;
                            if(name.StartsWith("guiltyspark-",StringComparison.Ordinal))name="guiltyspark";
                            switch(name){
                                case "cargo": case "rustc": case "cl": case "clang": phase=Math.Max(phase,1);break;
                                case "link": case "lld-link": case "rust-lld": phase=Math.Max(phase,2);break;
                                case "makensis": phase=Math.Max(phase,3);break;
                                case "guiltyspark": phase=Math.Max(phase,4);break;
                                case "halo": case "forerunner": phase=5;break;
                            }
                        }
                    } catch(ArgumentException){} catch(InvalidOperationException){} catch(System.ComponentModel.Win32Exception){}
                }
                resident[phase]=Math.Max(resident[phase],ws);
                commit[phase]=Math.Max(commit[phase],pm);
                elapsed[phase]+=now-last;
            } finally { last=now; Marshal.FreeHGlobal(buffer); }
        }
        public void Report(IntPtr job,long ms) {
            Limits info;
            if(QueryInformationJobObject(job,9,out info,Marshal.SizeOf(typeof(Limits)),IntPtr.Zero))
                Console.Error.WriteLine("Spark job wallMs={0} peakCommitMiB={1}",ms,(info.peakJob.ToUInt64()+1048575)>>20);
            for(int n=0;n<phases.Length;n++)if(elapsed[n]>0)
                Console.Error.WriteLine("Spark sampled {0} ms={1} peakPrivateMiB={2} peakWorkingSetMiB={3}",
                    phases[n],elapsed[n],(commit[n]+1048575)>>20,(resident[n]+1048575)>>20);
        }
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
            ulong budget=args[0]=="--run-latest-single"?4096UL:args[0]=="--run-core-types"?2088UL:(args[0]=="--run-tag-check"||args[0]=="--run-source-test")?512UL:1536UL;
            if(args[0]=="--run-core-types") {
                // The offline check ran out of job memory at 2048 MiB. Use only
                // surplus above the same 2 GiB reserve. Never exceed the measured
                // 2862 MiB Rust compiler peak for the related desktop check.
                ulong ram,commit;
                if(!ReadHeadroom(out ram,out commit) || Math.Min(ram,commit)<budget+2048UL) {
                    Console.Error.WriteLine("Core check paused before starting. RAM or commit headroom changed.");
                    return 125;
                }
                budget=Math.Min(2862UL,Math.Min(ram,commit)-2048UL);
                Console.Error.WriteLine("Core check RAM {0} MiB commit {1} MiB job limit {2} MiB",ram,commit,budget);
            }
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
                var meter=new JobMeter();
                try {
                    do {
                        meter.Sample(job,clock.ElapsedMilliseconds);
                        if(owner.HasExited)return 125;
                        if(clock.Elapsed.TotalSeconds>=seconds)return 124;
                    } while(!child.WaitForExit(250));
                } finally { meter.Report(job,clock.ElapsedMilliseconds); }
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
        if(args.Length>=4 && (args[0]=="--run-owned" || args[0]=="--run-latest-single" || args[0]=="--run-core-types" || args[0]=="--run-focused" || args[0]=="--run-tag-check" || args[0]=="--run-source-test" || args[0]=="--run-types")){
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
