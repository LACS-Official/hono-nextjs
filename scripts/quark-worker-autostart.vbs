' 夸克归档执行器 - 安装/卸载开机自启（Windows）
' 双击后在「启动」文件夹放入/移除 quark-worker-start.vbs 的快捷方式
' 之后每次登录 Windows 会自动后台启动 worker
Option Explicit
Dim ws, fso, startupDir, src, lnkPath, sc, answer

Set ws = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

startupDir = ws.SpecialFolders("Startup")
src = "E:\Api\hono-nextjs\scripts\quark-worker-start.vbs"
lnkPath = startupDir & "\ADMT夸克归档.lnk"

If Not fso.FileExists(src) Then
    MsgBox "找不到启动脚本: " & src, 16, "失败"
    WScript.Quit 1
End If

If fso.FileExists(lnkPath) Then
    answer = MsgBox("当前已设置开机自启。是否移除？" & vbCrLf & vbCrLf & lnkPath, 4 + 32, "开机自启")
    If answer = 6 Then
        fso.DeleteFile lnkPath
        MsgBox "已移除开机自启。", 64, "完成"
    End If
Else
    Set sc = ws.CreateShortcut(lnkPath)
    sc.TargetPath = src
    sc.WorkingDirectory = "E:\Api\hono-nextjs\scripts"
    sc.Description = "ADMT 安装包自动归档到夸克网盘"
    sc.IconLocation = "%SystemRoot%\system32\shell32.dll,21"
    sc.Save
    MsgBox "已设置开机自启：" & vbCrLf & lnkPath & vbCrLf & vbCrLf & _
           "下次登录 Windows 会自动后台启动。也可现在双击 quark-worker-start.vbs 立即启动。", 64, "完成"
End If
