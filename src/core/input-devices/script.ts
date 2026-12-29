// The program that reads the wheel and the pedals. DirectInput is what numbers
// the axes of controls.ini, and nothing in Node or Chromium speaks it - WebHID
// and the Gamepad API order a device's axes differently. So Windows' own
// PowerShell compiles this against dinput8.dll, and prints a line whenever an
// axis moves.
//
// Lines are tab-separated: `D index instance product name` for a device,
// `A index axle` for each axis it has, `R` once every device is listed,
// then `V index v0,v1,...` with eight values from 0 to 65535. A bare `H` once a
// second is what ends the program when the app is gone and nobody reads it.

/**
 * The C# source. The COM calls go through the vtable by position, since .NET
 * ships no DirectInput of its own.
 */
const SOURCE = `
using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class AxisReader {
  [DllImport("dinput8.dll")] static extern int DirectInput8Create(IntPtr h, uint v, ref Guid iid, out IntPtr o, IntPtr u);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string n);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int EnumCallback(IntPtr i, IntPtr r);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int EnumDevices(IntPtr t, uint c, EnumCallback cb, IntPtr r, uint f);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int CreateDevice(IntPtr t, ref Guid g, out IntPtr d, IntPtr u);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Plain(IntPtr t);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int GetState(IntPtr t, int size, IntPtr data);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int SetFormat(IntPtr t, IntPtr format);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int SetLevel(IntPtr t, IntPtr window, uint flags);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int ObjectInfo(IntPtr t, IntPtr info, uint which, uint how);

  static T Call<T>(IntPtr o, int slot) {
    IntPtr f = Marshal.ReadIntPtr(Marshal.ReadIntPtr(o), slot * IntPtr.Size);
    return (T)(object)Marshal.GetDelegateForFunctionPointer(f, typeof(T));
  }

  static Guid ReadGuid(IntPtr p, int at) {
    byte[] b = new byte[16];
    Marshal.Copy(new IntPtr(p.ToInt64() + at), b, 0, 16);
    return new Guid(b);
  }

  static string Text(IntPtr p, int at) {
    return Marshal.PtrToStringUni(new IntPtr(p.ToInt64() + at)).Replace("\\t", " ").Replace("\\r", " ").Replace("\\n", " ").Trim();
  }

  // Eight axes in the order Assetto Corsa numbers them, a DWORD each.
  static IntPtr Format() {
    string[] axes = { "A36D02E0", "A36D02E1", "A36D02E2", "A36D02F4", "A36D02F5", "A36D02E3", "A36D02E4", "A36D02E4" };
    int size = IntPtr.Size == 8 ? 24 : 16;
    IntPtr objects = Marshal.AllocHGlobal(size * 8);
    for (int i = 0; i < 8; i++) {
      IntPtr guid = Marshal.AllocHGlobal(16);
      Marshal.Copy(new Guid(axes[i] + "-C9F3-11CF-BFC7-444553540000").ToByteArray(), 0, guid, 16);
      IntPtr at = new IntPtr(objects.ToInt64() + i * size);
      Marshal.WriteIntPtr(at, guid);
      Marshal.WriteInt32(at, IntPtr.Size, i * 4);
      Marshal.WriteInt32(at, IntPtr.Size + 4, unchecked((int)0x80FFFF03));
      Marshal.WriteInt32(at, IntPtr.Size + 8, 0);
    }
    int whole = IntPtr.Size == 8 ? 32 : 24;
    IntPtr format = Marshal.AllocHGlobal(whole);
    Marshal.WriteInt32(format, 0, whole);
    Marshal.WriteInt32(format, 4, size);
    Marshal.WriteInt32(format, 8, 1);
    Marshal.WriteInt32(format, 12, 32);
    Marshal.WriteInt32(format, 16, 8);
    Marshal.WriteIntPtr(format, whole - IntPtr.Size, objects);
    return format;
  }

  public static void Run() {
    StreamWriter output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    output.AutoFlush = true;
    Guid iid = new Guid("BF798031-483A-4DA2-AA99-5D64ED369700");
    IntPtr input;
    if (DirectInput8Create(GetModuleHandle(null), 0x800, ref iid, out input, IntPtr.Zero) != 0) return;

    List<string[]> found = new List<string[]>();
    EnumCallback each = delegate(IntPtr i, IntPtr r) {
      found.Add(new string[] { ReadGuid(i, 4).ToString(), ReadGuid(i, 20).ToString(), Text(i, 40) });
      return 1;
    };
    Call<EnumDevices>(input, 4)(input, 4, each, IntPtr.Zero, 1);

    IntPtr format = Format();
    IntPtr info = Marshal.AllocHGlobal(576);
    List<IntPtr> devices = new List<IntPtr>();
    for (int n = 0; n < found.Count; n++) {
      IntPtr device;
      Guid id = new Guid(found[n][0]);
      if (Call<CreateDevice>(input, 3)(input, ref id, out device, IntPtr.Zero) != 0) { devices.Add(IntPtr.Zero); continue; }
      if (Call<SetFormat>(device, 11)(device, format) != 0) { devices.Add(IntPtr.Zero); continue; }
      // In the background and shared, so the game and Content Manager keep it.
      Call<SetLevel>(device, 13)(device, IntPtr.Zero, 10);
      Call<Plain>(device, 7)(device);
      devices.Add(device);
      output.WriteLine("D\\t" + n + "\\t" + found[n][0] + "\\t" + found[n][1] + "\\t" + found[n][2]);
      for (uint a = 0; a < 8; a++) {
        Marshal.WriteInt32(info, 576);
        if (Call<ObjectInfo>(device, 14)(device, info, a * 4, 1) == 0) output.WriteLine("A\\t" + n + "\\t" + a);
      }
    }
    output.WriteLine("R");

    IntPtr state = Marshal.AllocHGlobal(32);
    string[] last = new string[devices.Count];
    for (int tick = 0; ; tick++) {
      for (int n = 0; n < devices.Count; n++) {
        IntPtr device = devices[n];
        if (device == IntPtr.Zero) continue;
        Call<Plain>(device, 25)(device);
        if (Call<GetState>(device, 9)(device, 32, state) != 0) { Call<Plain>(device, 7)(device); continue; }
        string[] values = new string[8];
        for (int a = 0; a < 8; a++) values[a] = Marshal.ReadInt32(state, a * 4).ToString();
        string line = String.Join(",", values);
        if (line == last[n]) continue;
        last[n] = line;
        output.WriteLine("V\\t" + n + "\\t" + line);
      }
      if (tick % 30 == 0) output.WriteLine("H");
      Thread.Sleep(33);
    }
  }
}
`;

/**
 * What PowerShell is asked to run.
 */
export const READER_SCRIPT = `Add-Type -TypeDefinition @'${SOURCE}'@\n[AxisReader]::Run()`;
