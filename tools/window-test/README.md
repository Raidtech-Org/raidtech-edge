# Window test

Tries the hub's window placement ([`WindowPlacer.cs`](../../apps/hub/src/screen/WindowPlacer.cs)) on real windows and the
real Xeneon: `pnpm test:windows`. It opens its own windows, never touches another one, never takes the focus on purpose
and closes everything at the end. The hub installed on the PC can stay on: its window covers most of what happens.

Each window goes to the Xeneon and back, and must return exactly as it was (place, size, frame, maximized, minimized,
topmost):

| Run | Windows and cases |
| --- | --- |
| `pnpm test:windows` | an ordinary window, OpenGL (as a game), a fixed dialog, one that limits its size; maximized, minimized, topmost; two in a row; minimized, moved away or closed while there; the helper killed, then recovered from its file; the screen unplugged (told, not real); the drag and drop, played; the hub stopping |
| `… run.ps1 -Apps` | also Microsoft Edge (its own empty profile), the console, Calculator |
| `… run.ps1 -Drag` | the drag and drop only, played: the test window is moved and says so as Windows does, and the mouse's place is made up |
| `… run.ps1 -Mouse` | the same with the real mouse, for a few seconds: leave it alone meanwhile |

`-Shots <folder>` keeps a picture of each window while it covers the Xeneon.

With options, call it directly:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File tools\window-test\run.ps1 -Apps -Shots shots
```

With `-Mouse`, a program that locks the mouse to the main screen (Spooner Systems, a game) makes the drop fail: close it.

By hand only: a program running as administrator (Windows asks before starting one), screens with different scaling,
the Xeneon upright or really unplugged, a real game.