' 夸克归档执行器 - 后台常驻启动器（Windows）
' 双击即以隐藏窗口启动 worker，日志写入 scripts/quark-worker.log
' 停止：双击 quark-worker-stop.vbs
Option Explicit
Dim ws, nodeExe, worker, logFile, cmd, workDir

Set ws = CreateObject("WScript.Shell")

' 系统 node（稳定路径，不随 WorkBuddy 升级变化）
nodeExe = "C:\Program Files\nodejs\node.exe"
workDir = "E:\Api\hono-nextjs"
worker = workDir & "\scripts\quark-sync-worker.mjs"
logFile = workDir & "\scripts\quark-worker.log"

If Not ws.FileExists(nodeExe) Then
    MsgBox "找不到 node.exe: " & nodeExe, 16, "启动失败"
    WScript.Quit 1
End If

' 后台隐藏窗口运行，输出追加到日志；0=隐藏窗口, False=不等待
cmd = """" & nodeExe & """ """ & worker & """ >> """ & logFile & """ 2>&1"
ws.CurrentDirectory = workDir
ws.Run cmd, 0, False
