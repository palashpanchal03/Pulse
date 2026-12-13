@echo off
rem Starts AI Pulse and opens it in your browser (Windows).
cd /d "%~dp0"
start "" http://localhost:8787
python server.py
