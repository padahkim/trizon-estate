import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";

test("ward-map production Chromium: real local geometry, five colors, prop reuse, reset, no external map requests and WebGL fallback", async () => {
  const root = process.cwd();
  const project = await mkdtemp(join(tmpdir(), "trizon-map-browser-"));
  const runner = new URL("../../scripts/run-next.ts", import.meta.url).href;
  const environment: NodeJS.ProcessEnv = { PATH: process.env.PATH, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" };
  function command(mode: "build" | "start", args: string[]) {
    return ["--input-type=module", "-e", `import { runNext } from ${JSON.stringify(runner)}; process.exitCode = await runNext(${JSON.stringify(mode)}, ${JSON.stringify(args)}, { root: ${JSON.stringify(project)} });`];
  }
  try {
    for (const file of [
      "package.json", "package-lock.json", "tsconfig.json", "postcss.config.mjs",
      "src/app/globals.css", "src/types/market.ts", "src/lib/domain/price-scale.ts", "src/lib/domain/quarters.ts", "src/lib/domain/wards.ts",
      "src/lib/dev/market-fixture.ts", "src/lib/geo/ward-labels.ts", "src/lib/utils.ts", "src/components/ui/button.tsx",
      "src/components/map/ward-map.tsx", "src/components/map/map-legend.tsx", "src/components/map/ward-map.css",
      "public/geo/tokyo-wards.geojson",
    ]) {
      const destination = join(project, file);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(root, file), destination);
    }
    await symlink(join(root, "node_modules"), join(project, "node_modules"), "dir");
    await writeFile(join(project, "next.config.ts"), `export default { outputFileTracingRoot: process.cwd(), async headers() { return [{ source: '/:path*', headers: [{ key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self'" }] }]; } };`);
    await writeFile(join(project, "src/app/layout.tsx"), 'import "./globals.css"; export default function Layout({children}: {children: React.ReactNode}) { return <html lang="ko"><body><main className="page-shell">{children}</main></body></html>; }');
    await writeFile(join(project, "src/app/page.tsx"), `"use client";
      import {useState} from 'react';
      import {WardMap} from '../components/map/ward-map';
      import {createSyntheticMarketData,SYNTHETIC_DATA_NOTICE} from '../lib/dev/market-fixture';
      import type {WardCode} from '../types/market';
      export default function Page() {
        const [data,setData]=useState(()=>{const d=createSyntheticMarketData(); d.wards.forEach((w,i)=>{const p=w.points[19];if(p.priceYenPerM2!==null)p.priceYenPerM2=500000+i*30000;});return d;});
        const [selected,setSelected]=useState<WardCode|null>(null),[reset,setReset]=useState(0),[shown,setShown]=useState(true),[empty,setEmpty]=useState(false),[count,setCount]=useState(0);
        return <><p>{SYNTHETIC_DATA_NOTICE}</p><button onClick={()=>setSelected('13113')}>테스트 구 선택</button><button onClick={()=>{setSelected(null);setReset(x=>x+1);}}>테스트 전체 보기</button><button onClick={()=>setEmpty(x=>!x)}>테스트 빈 자료</button><button onClick={()=>setData(d=>structuredClone(d))}>테스트 자료 갱신</button><button onClick={()=>setShown(false)}>테스트 지도 해제</button><output>{selected??'전체'} · 선택 횟수 {count}</output>{shown&&<WardMap marketData={empty?null:data} selectedWardCode={selected} onSelect={code=>{setSelected(code);setCount(n=>n+1);}} resetToken={reset}/>}</>;
      }`);
    await promisify(execFile)(process.execPath, command("build", ["--webpack"]), { env: environment, timeout: 60_000, maxBuffer: 2_000_000 });
    const portServer = createServer(); portServer.listen(0, "127.0.0.1"); await once(portServer, "listening");
    const address = portServer.address(); if (!address || typeof address === "string") throw new Error("Missing test port");
    const port = address.port; await new Promise<void>((resolve) => portServer.close(() => resolve()));
    const child = spawn(process.execPath, command("start", ["--hostname", "127.0.0.1", "--port", String(port)]), { env: environment, stdio: "pipe" });
    let output = ""; child.stdout.on("data", c => { output += c; }); child.stderr.on("data", c => { output += c; });
    const exited = once(child, "exit");
    try {
      const deadline = Date.now() + 15_000;
      while (true) {
        const connected = await new Promise<boolean>((resolve) => {
          const socket = createConnection({ host: "127.0.0.1", port });
          socket.once("connect", () => { socket.destroy(); resolve(true); }); socket.once("error", () => { socket.destroy(); resolve(false); });
        });
        if (connected) break;
        if (Date.now() >= deadline) throw new Error(`Map server did not start: ${output}`);
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      process.env.PLAYWRIGHT_BROWSERS_PATH = join(root, ".runtime/browsers");
      const { chromium, expect: browserExpect } = await import("@playwright/test");
      const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
        const requests: string[] = []; const errors: string[] = [];
        page.on("request", request => requests.push(request.url())); page.on("pageerror", error => errors.push(error.message));
        const base = `http://127.0.0.1:${port}`;
        await page.goto(base);
        await browserExpect(page.locator(".ward-map-label")).toHaveCount(23);
        await browserExpect(page.locator(".ward-map")).toHaveAttribute("data-map-ready", "true");
        const canvas = page.locator("canvas.maplibregl-canvas");
        await canvas.evaluate(node => { node.dataset.identity = "original"; });
        // Screenshot pixels must contain actual polygon fills, not merely HTML labels.
        const screenshot = await canvas.screenshot();
        const colors = await page.evaluate(async base64 => {
          const binary = atob(base64); const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const blob = new Blob([bytes], { type: "image/png" });
          const image = await createImageBitmap(blob); const target = new OffscreenCanvas(image.width,image.height);
          const context = target.getContext("2d")!; context.drawImage(image,0,0);
          const pixels = context.getImageData(0,0,image.width,image.height).data; const counts: Record<string,number> = {};
          for (let i=0;i<pixels.length;i+=4) {const color=[pixels[i],pixels[i+1],pixels[i+2]].join(',');counts[color]=(counts[color]??0)+1;}
          return counts;
        }, screenshot.toString("base64"));
        for (const color of ["101,82,118","130,107,154","161,133,190","193,164,222","226,201,250","84,84,84"]) expect(colors[color] ?? 0).toBeGreaterThan(50);
        await page.screenshot({ path: join(root, ".runtime/ward-map-desktop.png"), fullPage: true });
        await page.getByRole("button", { name: "테스트 구 선택", exact: true }).click();
        await browserExpect(page.locator("output")).toContainText("13113");
        const label = page.locator('.ward-map-label[data-ward-code="13112"]');
        const box = await label.boundingBox(); expect(box).not.toBeNull();
        await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await browserExpect(page.locator("output")).toContainText("13112 · 선택 횟수 1");
        await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await browserExpect(page.locator("output")).toContainText("선택 횟수 1");
        const frame = await canvas.boundingBox(); await page.mouse.click(frame!.x+3,frame!.y+3);
        await browserExpect(page.locator("output")).toContainText("13112");
        const original = await label.boundingBox();
        await page.getByRole("button", { name: "지도 확대", exact: true }).click();
        await browserExpect.poll(async () => (await label.boundingBox())?.x).not.toBe(original?.x);
        await page.getByRole("button", { name: "테스트 전체 보기", exact: true }).click();
        await browserExpect.poll(async () => Math.abs((await label.boundingBox())!.x-original!.x)).toBeLessThan(2);
        await page.getByRole("button", { name: "테스트 자료 갱신", exact: true }).click();
        await page.getByRole("button", { name: "테스트 빈 자료", exact: true }).click();
        await browserExpect(page.getByText("표시할 가격 자료가 없습니다")).toBeVisible();
        await browserExpect(canvas).toHaveAttribute("data-identity", "original");
        await page.getByRole("button", { name: "테스트 빈 자료", exact: true }).click();
        for (const width of [640,320]) {
          await page.setViewportSize({width,height:900});
          expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        }
        await page.screenshot({ path: join(root, ".runtime/ward-map-mobile.png"), fullPage: true });
        expect(await page.locator('.ward-map-label [tabindex="0"],.ward-map-label[tabindex="0"]').count()).toBe(0);
        expect(requests.filter(url=>url.endsWith("/geo/tokyo-wards.geojson"))).toHaveLength(1);
        expect(requests.filter(url=>!url.startsWith(base)&&!url.startsWith("blob:")&&!url.startsWith("data:"))).toEqual([]);
        await canvas.dispatchEvent("webglcontextlost");
        await browserExpect(page.getByText("지도를 표시하지 못했습니다. 위에서 구를 선택해 주세요")).toBeVisible();
        await browserExpect(page.getByRole("button", {name:"테스트 구 선택",exact:true})).toBeEnabled();
        await page.getByRole("button", {name:"테스트 지도 해제",exact:true}).click();
        await browserExpect(page.locator("canvas")).toHaveCount(0);
        expect(errors).toEqual([]);
        await page.close();
      } finally { await browser.close(); }
    } finally {
      child.kill("SIGTERM"); const force=setTimeout(()=>child.kill("SIGKILL"),5000);
      try { await exited; } finally { clearTimeout(force); }
      const stillOpen = await new Promise<boolean>(resolve=>{const socket=createConnection({host:"127.0.0.1",port});socket.once("connect",()=>{socket.destroy();resolve(true);});socket.once("error",()=>{socket.destroy();resolve(false);});});
      expect(stillOpen, "owned production server must stop").toBe(false);
    }
  } finally { await rm(project,{recursive:true,force:true}); }
}, 120_000);
