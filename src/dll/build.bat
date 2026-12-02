@echo off
rem version.dll を作る（..\..\build\version.dll）
call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul
cd /d "%~dp0"
set O=..\..\build\obj
if not exist %O% mkdir %O%
rc /nologo /fo %O%\ewjp.res ewjp.rc || exit /b 1
cl /nologo /utf-8 /O2 /MT /W3 /LD /D_CRT_SECURE_NO_WARNINGS /Fo%O%\ proxy.c ewjp.c %O%\ewjp.res /Fe..\..\build\version.dll /link /DEF:version.def kernel32.lib user32.lib shell32.lib || exit /b 1
