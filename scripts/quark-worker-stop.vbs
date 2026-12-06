' 夸克归档执行器 - 停止脚本（Windows）
' 结束所有运行 quark-sync-worker.mjs 的 node 进程
Option Explicit
Dim objWMIService, colProc, proc, killCount, shell

killCount = 0
Set objWMIService = GetObject("winmgmts:\\.\root\cimv2")
Set colProc = objWMIService.ExecQuery("SELECT * FROM Win32_Process WHERE Name = 'node.exe'")

For Each proc In colProc
    If InStr(proc.CommandLine, "quark-sync-worker.mjs") > 0 Then
        proc.Terminate()
        killCount = killCount + 1
    End If
Next

Set shell = CreateObject("WScript.Shell")
shell.Popup "已停止 " & killCount & " 个夸克归档进程", 3, "已停止", 64
