import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const rootDir = dirname(fileURLToPath(import.meta.url));
const VALID_LEAGUES = new Set(["nfl", "mlb", "nba", "nhl", "wnba"]);

/**
 * Localhost-only endpoint used by src/js/dev/devPanel.js so you can run the
 * Python scraper for a single ZIP straight from the browser during `npm run dev`.
 * Never included in production builds (`vite build` / GitHub Pages).
 */
function devScraperPlugin() {
  return {
    name: "sp-dev-scraper",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__dev/scrape", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
          return;
        }
        let raw = "";
        req.on("data", (chunk) => {
          raw += chunk;
        });
        req.on("end", () => {
          let payload = {};
          try {
            payload = JSON.parse(raw || "{}");
          } catch {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ ok: false, error: "Invalid JSON body" }));
            return;
          }
          const league = String(payload.league || "nfl").toLowerCase();
          const zip = String(payload.zip || "").trim();
          if (!VALID_LEAGUES.has(league) || !/^\d{5}$/.test(zip)) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ ok: false, error: "Expected valid league and 5-digit zip" }));
            return;
          }
          const child = spawn(
            "python3",
            ["scripts/listings/build.py", "--league", league, "--zip", zip],
            { cwd: rootDir, shell: false },
          );
          let output = "";
          child.stdout.on("data", (d) => {
            output += d.toString();
          });
          child.stderr.on("data", (d) => {
            output += d.toString();
          });
          child.on("close", (code) => {
            res.statusCode = code === 0 ? 200 : 500;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ ok: code === 0, code, output }));
          });
        });
      });
    },
  };
}

export default defineConfig({
  base: "/",
  root: resolve(rootDir, "src"),
  publicDir: resolve(rootDir, "public"),
  plugins: [devScraperPlugin()],
  build: {
    outDir: resolve(rootDir, "dist"),
    emptyOutDir: true,
  },
  server: { host: "127.0.0.1", port: 5173 },
});
