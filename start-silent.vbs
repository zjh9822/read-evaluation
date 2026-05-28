Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "D:\WORK2\read-evaluation-app"
WshShell.Run """C:\Program Files\nodejs\node.exe"" server.js", 0, False
