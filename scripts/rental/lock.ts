import { readFileSync, rmSync, writeFileSync } from "node:fs";

function content(path: string): string | null {
  try { return readFileSync(path, "utf8"); } catch { return null; }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM still proves that the process exists.
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/** Returns a release function, or null when another process may still own the lock. */
export function acquireLock(path: string): (() => void) | null {
  const owner = String(process.pid);
  for (let tries = 0; tries < 2; tries += 1) {
    try {
      writeFileSync(path, owner, { flag: "wx", mode: 0o600 });
      return () => { if (content(path) === owner) rmSync(path, { force: true }); };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const existing = content(path);
    if (existing === null) continue;
    if (!/^[1-9]\d*$/.test(existing) || isRunning(Number(existing))) return null;
    rmSync(path, { force: true });
  }
  return null;
}
