import { defineConfig } from "@playwright/test";
import preview from "./playwright.config";
export default defineConfig({ ...preview, testMatch:"**/annual-report-offline.local.ts", outputDir:"test-results-annual-report", timeout:60_000 });
