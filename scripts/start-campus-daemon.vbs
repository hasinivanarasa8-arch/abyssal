Option Explicit

Dim shell, fso, scriptDir, rootDir, serverScript
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
rootDir = fso.GetParentFolderName(scriptDir)
serverScript = fso.BuildPath(scriptDir, "local-server.mjs")

Function IsServerUp()
  Dim http
  IsServerUp = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  If Err.Number <> 0 Then
    Err.Clear
    Exit Function
  End If
  http.setTimeouts 500, 500, 500, 500
  http.Open "GET", "http://127.0.0.1:4173/api/health", False
  http.Send
  If Err.Number = 0 Then
    If http.Status = 200 Then
      IsServerUp = True
    End If
  End If
  Err.Clear
  On Error GoTo 0
End Function

Function ResolveNodeExe()
  Dim pf, pf86, lad, candidate
  pf = shell.ExpandEnvironmentStrings("%ProgramFiles%")
  pf86 = shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
  lad = shell.ExpandEnvironmentStrings("%LocalAppData%")
  For Each candidate In Array( _
    pf & "\nodejs\node.exe", _
    pf86 & "\nodejs\node.exe", _
    lad & "\Programs\nodejs\node.exe" _
  )
    If fso.FileExists(candidate) Then
      ResolveNodeExe = """" & candidate & """"
      Exit Function
    End If
  Next
  ResolveNodeExe = "node"
End Function

If Not IsServerUp() Then
  If fso.FileExists(serverScript) Then
    On Error Resume Next
    shell.CurrentDirectory = rootDir
    shell.Run ResolveNodeExe() & " """ & serverScript & """", 0, False
    Err.Clear
    On Error GoTo 0
  End If
End If
