import { defineConfig } from "@playwright/test";

// Two targets: the full version (Angular + FastAPI) and the static demo that GitHub Pages
// serves (Angular only, search in the browser over demo/data.json).
export default defineConfig({
  testDir: "./tests",
  use: { screenshot: "only-on-failure" },
  projects: [
    {
      name: "api",
      testMatch: /journey\.spec\.ts/,
      use: { baseURL: "http://127.0.0.1:4200" },
    },
    {
      name: "demo",
      testMatch: /demo\.spec\.ts/,
      use: { baseURL: "http://127.0.0.1:4300" },
    },
  ],
  webServer: [
    {
      command: "uv run python scripts/test_server.py",
      cwd: "..",
      url: "http://127.0.0.1:8000/health/ready",
      reuseExistingServer: !process.env["CI"],
    },
    {
      command: "npm start",
      url: "http://127.0.0.1:4200",
      reuseExistingServer: !process.env["CI"],
    },
    {
      // demo/data.json comes from scripts/export_demo.py (npm run demo-data).
      command: "npm run start:demo",
      url: "http://127.0.0.1:4300",
      reuseExistingServer: !process.env["CI"],
    },
  ],
});
