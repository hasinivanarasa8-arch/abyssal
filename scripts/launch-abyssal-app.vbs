Option Explicit

Dim shell, fso, scriptDir, rootDir, hashArg, rawHash, url, serverScript
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
rootDir = fso.GetParentFolderName(scriptDir)
serverScript = fso.BuildPath(scriptDir, "local-server.mjs")

hashArg = "#tasks"
If WScript.Arguments.Count > 0 Then
  rawHash = LCase(Trim(WScript.Arguments(0)))
  If Len(rawHash) > 0 Then
    If Left(rawHash, 1) <> "#" Then
      rawHash = "#" & rawHash
    End If
    Select Case rawHash
      Case "#tasks", "#calendar", "#attendance", "#timer", "#speed"
        hashArg = rawHash
      Case Else
        hashArg = "#tasks"
    End Select
  End If
End If

url = "http://127.0.0.1:4173/" & hashArg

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
  shell.CurrentDirectory = rootDir
  shell.Run ResolveNodeExe() & " """ & serverScript & """", 0, False

  Dim attempt
  For attempt = 1 To 25
    WScript.Sleep 120
    If IsServerUp() Then Exit For
  Next
End If

Function FirstExistingPath(paths)
  Dim p
  FirstExistingPath = ""
  For Each p In paths
    If fso.FileExists(p) Then
      FirstExistingPath = p
      Exit Function
    End If
  Next
End Function

Dim pf, pf86, lad, bravePath, chromePath
pf = shell.ExpandEnvironmentStrings("%ProgramFiles%")
pf86 = shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
lad = shell.ExpandEnvironmentStrings("%LocalAppData%")

bravePath = FirstExistingPath(Array( _
  pf & "\BraveSoftware\Brave-Browser\Application\brave.exe", _
  pf86 & "\BraveSoftware\Brave-Browser\Application\brave.exe", _
  lad & "\BraveSoftware\Brave-Browser\Application\brave.exe" _
))

chromePath = FirstExistingPath(Array( _
  pf & "\Google\Chrome\Application\chrome.exe", _
  pf86 & "\Google\Chrome\Application\chrome.exe", _
  lad & "\Google\Chrome\Application\chrome.exe" _
))

If bravePath <> "" Then
  shell.Run """" & bravePath & """ --app=""" & url & """ --window-size=1280,820", 1, False
ElseIf chromePath <> "" Then
  shell.Run """" & chromePath & """ --app=""" & url & """ --window-size=1280,820", 1, False
Else
  shell.Run """" & url & """", 1, False
End If
