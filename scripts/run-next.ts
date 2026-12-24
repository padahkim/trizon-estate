import { spawn } from "node:child_process";
import { lstat, mkdir, readFile, readdir, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

type Mode = "dev" | "build" | "start";

const settings = ["package.json", "package-lock.json", "tsconfig.json", "next-env.d.ts", "next.config.ts", "postcss.config.mjs", "components.json"];
const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css", ".scss"]);
const assetExtensions = new Set([".json", ".geojson", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".avif", ".ico", ".woff", ".woff2", ".ttf", ".txt"]);

// Check names before stat/read/traversal, including inside approved directories.
function permittedName(name: string) {
  const lower = name.toLowerCase();
  return !name.startsWith(".") && !lower.endsWith(".env") && lower !== "node_modules";
}

async function entry(path: string) {
  try { return await lstat(path); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function directory(path: string) {
  const info = await entry(path);
  if (info && !info.isDirectory()) await rm(path, { force: true });
  await mkdir(path, { recursive: true });
}

async function syncFile(source: string, destination: string) {
  const info = await entry(destination);
  if (info?.isSymbolicLink() || info?.isDirectory()) await rm(destination, { recursive: true, force: true });
  const content = await readFile(source);
  const previous = await readFile(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!previous?.equals(content)) await writeFile(destination, content);
}

async function syncTree(source: string, destination: string, extensions: Set<string>) {
  const info = await entry(source);
  const retained = new Set<string>();
  await directory(destination);
  if (info?.isDirectory() && !info.isSymbolicLink()) {
    for (const item of await readdir(source, { withFileTypes: true })) {
      if (!permittedName(item.name) || item.isSymbolicLink()) continue;
      const from = join(source, item.name);
      const to = join(destination, item.name);
      if (item.isDirectory()) {
        retained.add(item.name);
        await syncTree(from, to, extensions);
      } else if (item.isFile() && extensions.has(extname(item.name).toLowerCase())) {
        retained.add(item.name);
        await syncFile(from, to);
      }
    }
  }
  for (const item of await readdir(destination, { withFileTypes: true })) {
    if (!permittedName(item.name)) throw new Error("Private entry found in isolated runtime; use a clean runtime.");
    if (!retained.has(item.name)) await rm(join(destination, item.name), { recursive: true, force: true });
  }
}

export async function prepareRuntime(root: string, target: string): Promise<void> {
  root = resolve(root);
  target = resolve(target);
  if (target !== join(root, ".runtime/app")) throw new Error("Runtime must be .runtime/app inside the project.");
  for (const path of [join(root, ".runtime"), target]) {
    const info = await entry(path);
    if (info && (!info.isDirectory() || info.isSymbolicLink())) throw new Error("Runtime ancestors must be real directories.");
    await mkdir(path, { recursive: true });
  }
  // Only list the isolated destination. Never enumerate the repository root.
  for (const name of await readdir(target)) {
    if (name !== ".next" && name !== "node_modules" && !permittedName(name)) throw new Error("Private entry found in isolated runtime; use a clean runtime.");
  }
  const buildDirectory = await entry(join(target, ".next"));
  if (buildDirectory?.isSymbolicLink()) throw new Error("Build directory must not be a symbolic link.");
  for (const name of settings) {
    const source = join(root, name);
    const info = await entry(source);
    if (info?.isFile() && !info.isSymbolicLink()) await syncFile(source, join(target, name));
    else await rm(join(target, name), { force: true });
  }
  await syncTree(join(root, "src"), join(target, "src"), sourceExtensions);
  await syncTree(join(root, "public"), join(target, "public"), assetExtensions);
  const modules = join(target, "node_modules");
  const info = await entry(modules);
  if (info && (!info.isSymbolicLink() || await readlink(modules) !== join(root, "node_modules"))) {
    throw new Error("Unexpected node_modules in isolated runtime.");
  }
  if (!info) await symlink(join(root, "node_modules"), modules, "dir");
}

export function watchRuntime(root: string, target: string, onError: (error: unknown) => void = () => {}): () => void {
  // Poll only the allowlist: recursive filesystem watchers may traverse private paths.
  let stopped = false;
  let pending: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (stopped || pending) return;
    pending = prepareRuntime(root, target).catch(onError).finally(() => { pending = undefined; });
  }, 100);
  return () => { stopped = true; clearInterval(timer); };
}

function validateArgs(mode: Mode, args: string[]) {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--webpack" && mode !== "start") continue;
    if (["--port", "-p", "--hostname", "-H"].includes(arg) && mode !== "build") {
      const value = args[++index];
      if (!value || (arg === "--port" || arg === "-p"
        ? !/^\d{1,5}$/.test(value) || Number(value) > 65535
        : !/^[a-zA-Z0-9.:[\]-]+$/.test(value))) throw new Error("Invalid Next option value.");
      continue;
    }
    throw new Error("Unsupported Next option or project-directory override.");
  }
}

export async function runNext(mode: Mode, args: string[], options: { root?: string; demo?: boolean; rental?: boolean; rentalDb?: string } = {}): Promise<number> {
  if (!["dev", "build", "start"].includes(mode)) throw new Error("Unsupported Next mode.");
  if (options.demo && mode !== "dev") throw new Error("Demo is development-only.");
  validateArgs(mode, args);
  if (options.rental) {
    if (mode === "build") throw new Error("Rental is a run-time option.");
    if (args.some((arg) => arg === "--hostname" || arg === "-H")) throw new Error("Rental always listens on this computer only.");
    if (options.rentalDb !== undefined && !isAbsolute(options.rentalDb)) throw new Error("Rental database path must be absolute.");
    args = [...args, "--hostname", "127.0.0.1"];
  } else if (options.rentalDb !== undefined) throw new Error("Rental database needs rental mode.");
  const root = resolve(options.root ?? fileURLToPath(new URL("..", import.meta.url)));
  const target = join(root, ".runtime/app");
  await prepareRuntime(root, target);
  const env: NodeJS.ProcessEnv = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
  delete env.MLIT_API_KEY;
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  delete env.TRIZON_DEMO;
  for (const name of Object.keys(env)) if (name.startsWith("NEXT_PUBLIC_")) delete env[name];
  if (options.demo) env.TRIZON_DEMO = "1";
  delete env.TRIZON_RENTAL;
  delete env.TRIZON_RENTAL_DB;
  if (options.rental) env.TRIZON_RENTAL = "1";
  if (options.rentalDb) env.TRIZON_RENTAL_DB = options.rentalDb;
  const child = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), mode, ...args], { cwd: target, env, stdio: "inherit" });
  const stopWatching = mode === "dev" ? watchRuntime(root, target, () => child.kill("SIGTERM")) : () => {};
  const terminate = (signal: NodeJS.Signals) => { stopWatching(); child.kill(signal); };
  const interrupt = () => terminate("SIGINT");
  const shutdown = () => terminate("SIGTERM");
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", shutdown);
  try {
    return await new Promise<number>((resolveExit, reject) => {
      child.once("error", reject);
      child.once("exit", (code, signal) => resolveExit(code ?? (signal === "SIGINT" ? 130 : 143)));
    });
  } finally {
    stopWatching();
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", shutdown);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, ...args] = process.argv.slice(2);
  const demo = args.includes("--demo"), rental = args.includes("--rental");
  const dbAt = args.indexOf("--rental-db");
  const rentalDb = dbAt < 0 ? undefined : args.splice(dbAt, 2)[1] ?? "";
  runNext(mode as Mode, args.filter((arg) => arg !== "--demo" && arg !== "--rental"), { demo, rental, rentalDb })
    .then((code) => { process.exitCode = code; })
    .catch(() => { console.error("Next 실행 실패: 격리 runtime과 허용된 명령 인자를 확인하세요."); process.exitCode = 1; });
}
