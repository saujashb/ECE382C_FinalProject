@echo off
setlocal
cd /d "%~dp0\.."
if not exist build mkdir build
if exist build\sources.txt del build\sources.txt
for %%f in (src\*.java) do echo "src/%%~nxf">>build\sources.txt
javac -encoding UTF-8 -d build @build\sources.txt
if errorlevel 1 exit /b 1
set PORT=8080
if not "%~1"=="" set PORT=%~1
echo FlowScope ready at http://localhost:%PORT%
java -cp build Server %PORT%
