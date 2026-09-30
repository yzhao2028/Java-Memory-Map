# Java Memory Map Lab

A local, step-by-step prototype for visualizing a Java program's stack and heap. The included example demonstrates constructor execution, aliases, a method call, a field mutation, and cleanup when `main` returns.

## Open in VS Code

1. Extract the project folder, then open **java-memory-map-lab** in VS Code (`File → Open Folder`).
2. Open VS Code's terminal (`Terminal → New Terminal`).
3. Run `npm install`, then `npm run dev`.
4. Open the local address printed by Vite, usually `http://127.0.0.1:5173/`.

Requires Node.js 20.19+ or 22.12+. Run `npm run build` to check the TypeScript and production build. On Windows, the commands work in PowerShell or the VS Code terminal.

## What the prototype does

Use **Next**, **Back**, or the left/right arrow keys to move through the example. The highlighted Java line and memory diagram stay in sync. Reference variables have arrows to heap objects; primitive fields show their values directly. At the last step, `main` has returned and the map is empty.

This first version executes a **curated trace of the displayed program**. It is not yet a general Java parser or interpreter, and it does not accept arbitrary Java code. Future problem generators can produce trace events in `src/trace.ts` and reuse the renderer.
