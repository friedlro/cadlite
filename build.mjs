import * as esbuild from "esbuild";
import fs from "node:fs";
fs.mkdirSync("dist", { recursive: true });
await esbuild.build({
  entryPoints: ["src/ui.js"], bundle: true, outfile: "dist/renderer.js", format: "esm", platform: "browser",
  target: "chrome120", minify: !process.argv.includes("--dev"), sourcemap: false, logLevel: "warning",
  external: ["node:*", "fs", "path", "module", "url", "crypto", "worker_threads", "os"],
});
for (const f of ["index.html", "style.css"]) fs.copyFileSync("src/" + f, "dist/" + f);
fs.copyFileSync("node_modules/replicad-opencascadejs/dist/replicad_single.wasm", "dist/replicad_single.wasm");
console.log("build ok");
