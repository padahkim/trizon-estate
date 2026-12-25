import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { startRpcServer, SYNTHETIC_ANON_KEY } from "../fixtures/rpc-server";
import { createSyntheticMarketData } from "../../src/lib/dev/market-fixture";

const execute = promisify(execFile);
const root = process.cwd();
const runner = new URL("../../scripts/run-next.ts", import.meta.url).href;

async function staticJavaScript(directory: string): Promise<string> {
  let contents = "";
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) contents += await staticJavaScript(path);
    else if (entry.name.endsWith(".js")) contents += await readFile(path, "utf8");
  }
  return contents;
}

async function unusedPort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return address.port;
}

async function waitForPort(port: number) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const connected = await new Promise<boolean>((resolve) => {
      const socket = createConnection({ host: "127.0.0.1", port });
      socket.once("connect", () => { socket.destroy(); resolve(true); });
      socket.once("error", () => { socket.destroy(); resolve(false); });
    });
    if (connected) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Isolated production server did not start");
}

test("production RSC/client bundles expose only public data, and both server modules reject client imports", async () => {
  // An explicit source allowlist, the real isolated runner, and synthetic env only.
  const project = await mkdtemp(join(tmpdir(), "trizon-server-boundary-"));
  const rpc = await startRpcServer({ body: { ...createSyntheticMarketData(), rawRows: "SYNTHETIC_PRIVATE_ROWS" } });
  const environment: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
    SUPABASE_URL: rpc.url, SUPABASE_ANON_KEY: SYNTHETIC_ANON_KEY,
    MLIT_API_KEY: "SYNTHETIC_MLIT_PRIVATE", SUPABASE_SERVICE_ROLE_KEY: "SYNTHETIC_SERVICE_PRIVATE",
    TRIZON_DEMO: "1",
  };
  function command(mode: "build" | "start", args: string[]) {
    return ["--input-type=module", "-e", `import { runNext } from ${JSON.stringify(runner)}; process.exitCode = await runNext(${JSON.stringify(mode)}, ${JSON.stringify(args)}, { root: ${JSON.stringify(project)} });`];
  }
  try {
    for (const file of [
      "package.json", "package-lock.json", "tsconfig.json", "next.config.ts",
      "src/types/market.ts", "src/lib/domain/market-schema.ts", "src/lib/domain/quarters.ts", "src/lib/domain/wards.ts",
      "src/lib/dev/market-fixture.ts", "src/lib/server/env.ts", "src/lib/server/market-data.ts",
    ]) {
      const destination = join(project, file);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(root, file), destination);
    }
    await symlink(join(root, "node_modules"), join(project, "node_modules"), "dir");
    await mkdir(join(project, "src/app"), { recursive: true });
    await writeFile(join(project, "src/app/layout.tsx"), 'export default function Layout({children}: {children: React.ReactNode}) { return <html><body>{children}</body></html>; }');
    await writeFile(join(project, "src/app/public-result.tsx"), '"use client"; import type { MarketResult } from "../types/market"; export default function PublicResult({result}: {result: MarketResult}) { return <pre>{JSON.stringify(result)}</pre>; }');
    await writeFile(join(project, "src/app/page.tsx"), 'import {loadMarketData} from "../lib/server/market-data"; import PublicResult from "./public-result"; export const dynamic = "force-dynamic"; export default async function Page() { return <PublicResult result={await loadMarketData()} />; }');
    await execute(process.execPath, command("build", ["--webpack"]), { env: environment, timeout: 60_000, maxBuffer: 2_000_000 });
    expect(rpc.requests).toHaveLength(0);

    const port = await unusedPort();
    const child = spawn(process.execPath, command("start", ["--hostname", "127.0.0.1", "--port", String(port)]), { env: environment, stdio: "pipe" });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    const exited = once(child, "exit");
    try {
      await waitForPort(port);
      const response = await fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(10_000) });
      const htmlAndRsc = await response.text();
      expect(response.status, output).toBe(200);
      expect(htmlAndRsc).toContain("referenceQuarter");
      expect(htmlAndRsc).toContain("2026-Q2");
      expect(rpc.requests).toHaveLength(1);
      const clientBundle = await staticJavaScript(join(project, ".runtime/app/.next/static"));
      for (const forbidden of [rpc.url, SYNTHETIC_ANON_KEY, "SYNTHETIC_PRIVATE_ROWS", "SYNTHETIC_MLIT_PRIVATE", "SYNTHETIC_SERVICE_PRIVATE", "isDemo", "개발용 예시 자료"]) {
        expect(htmlAndRsc).not.toContain(forbidden);
        expect(clientBundle).not.toContain(forbidden);
      }
      expect(clientBundle).not.toContain("get_market_data");
    } finally {
      child.kill("SIGTERM");
      const force = setTimeout(() => child.kill("SIGKILL"), 5000);
      try { await exited; } finally { clearTimeout(force); }
    }

    for (const [module, name] of [["env", "readMarketEnv"], ["market-data", "loadMarketData"]]) {
      await writeFile(join(project, "src/app/page.tsx"), `"use client"; import {${name}} from "../lib/server/${module}"; export default function Page() { return <button onClick={() => ${name}()}>test boundary</button>; }`);
      const failure = await execute(process.execPath, command("build", ["--webpack"]), { env: environment, timeout: 60_000, maxBuffer: 2_000_000 }).then(() => null, (error: { stdout: string; stderr: string }) => error);
      expect(failure, `${module} must be blocked from the client bundle`).not.toBeNull();
      expect(failure!.stdout + failure!.stderr).toMatch(/server-only/);
      expect(failure!.stdout + failure!.stderr).toMatch(/only available in Server Components|Client Component/);
    }
  } finally {
    await rpc.close();
    await rm(project, { recursive: true, force: true });
  }
}, 120_000);
