/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { VitePWA } from "vite-plugin-pwa";
import { pdfjsModuleOnly } from "./scripts/pdfjs-module-only.mjs";
import appPackage from "./package.json" with { type: "json" };

const appReleaseVersion = appPackage.version;

export default defineConfig({
  base: "/quy-vwce-cho-be/",
  // Preserve all offline assets. Use standard semantics-preserving compression
  // for both route code and worker builds, with no unsafe or property mangling.
  build: {
    minify: "terser",
    terserOptions: { compress: { passes: 3 }, mangle: true, format: { comments: false } },
  },
  define: {
    __APP_RELEASE_VERSION__: JSON.stringify(appReleaseVersion),
  },
  plugins: [
    pdfjsModuleOnly(),
    react(),
    {
      // The static production CSP intentionally excludes loopback. Only the
      // explicitly enabled, disposable Vite dev rehearsal needs local Auth/REST.
      name: "mu4-local-rehearsal-csp",
      apply: "serve",
      transformIndexHtml(html, context) {
        if (!context.server ||
            process.env.VITE_MU3_LOCAL_REHEARSAL !== "true" ||
            process.env.VITE_SUPABASE_URL !== "http://127.0.0.1:54321") return html;
        const productionConnect = "connect-src 'self' https://*.supabase.co wss://*.supabase.co;";
        if (!html.includes(productionConnect)) throw new Error("MU4 local CSP baseline changed");
        return html.replace(productionConnect,
          "connect-src 'self' https://*.supabase.co wss://*.supabase.co http://127.0.0.1:54321;");
      },
    },
    {
      name: "app-release-version-metadata",
      transformIndexHtml(html) {
        return html.replace(
          "</head>",
          `    <meta name="vwce-app-release-version" content="${appReleaseVersion}">\n  </head>`,
        );
      },
    },
    VitePWA({
      registerType: "prompt",
      injectRegister: "script-defer",
      // Keep 192px and maskable icons offline; the full 512px PNG remains online
    // for installation, but is redundant in the offline precache.
    includeManifestIcons: false,
    includeAssets: ["icons/icon-512.svg", "icons/icon-192.png", "icons/icon-maskable-512.png"],
      manifest: {
        id: "/quy-vwce-cho-be/",
        name: "VWCE Vault",
        short_name: "VWCE Vault",
        description: "Theo dõi danh mục, đặt mục tiêu và mô phỏng kế hoạch đầu tư dài hạn. Dùng được ngoại tuyến.",
        theme_color: "#1e3a5f",
        background_color: "#06060a",
        display: "standalone",
        lang: "vi",
        start_url: "/quy-vwce-cho-be/",
        scope: "/quy-vwce-cho-be/",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          {
            src: "icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          { src: "icons/icon-512.svg", sizes: "512x512", type: "image/svg+xml", purpose: "any" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,webp,ico,woff2,json,webmanifest}"],
        // Price data changes daily and is fetched fresh on every app boot /
        // refresh (fetch uses cache: "no-store"). Precaching it would serve
        // the build-time price until the service worker updates, which is
        // exactly the "app cập nhật chậm" symptom. The app already falls
        // back to local IndexedDB data when offline, so no data file needs
        // to be precached.
        globIgnores: ["**/data/**", "**/icons/icon-192.svg", "**/icons/icon-maskable.svg", "**/icons/icon-512.png", "**/assets/VallHealthPanel-*.js", "**/assets/VallHealthPanel-*.css", "**/assets/overview-mountain-*.webp",
          // Annual return needs online historical closes, which are already excluded.
          // Lazy load the report calculation/presentation; the original offline
          // overview and transaction-count report remain available on load failure.
          "**/assets/annualPortfolioReport-*.js", "**/assets/AnnualReport-*.js", "**/assets/AnnualReport-*.css",
          // Family management, projection and member views are online-only.
          // Keep the offline authorization gate precached;
          // do not make the existing owner offline vault depend on these chunks.
          "**/assets/LocalMemberManagement-*.js", "**/assets/LocalMemberManagement-*.css",
          "**/assets/SharedMemberVault-*.js", "**/assets/SharedMemberVault-*.css", "**/assets/FamilyAccessScreen-*.js", "**/assets/FamilyAccessScreen-*.css", "**/assets/mu4SharedReader-*.js"],
        // Optional annual-report resources are cached only when used online. No private ledger is cached.
        runtimeCaching: [
          { urlPattern: ({url,sameOrigin}) => sameOrigin && /\/assets\/(AnnualReport|annualPortfolioReport)-[^/]+\.(js|css)$/.test(url.pathname), handler:"CacheFirst", options:{cacheName:"vault-annual-route-v1",expiration:{maxEntries:8,maxAgeSeconds:2592000}} },
          { urlPattern: ({url,sameOrigin}) => sameOrigin && /\/data\/(annual-report-(copy\.json|export\.js|font\.ttf)|price-history\/(IE00BK5BQT80|IE000VAHT5T0)\.json)$/.test(url.pathname), handler:"NetworkFirst", options:{cacheName:"vault-annual-public-v1",networkTimeoutSeconds:3,expiration:{maxEntries:5,maxAgeSeconds:2592000}} },
        ],
        navigateFallback: "/quy-vwce-cho-be/index.html",
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        importScripts: [
          "pwa-update-recovery.js",
          "pwa-final-runtime-recovery.js",
          "pwa-p34-update-recovery.js",
        ],
        skipWaiting: false,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  test: {
    environment: "node",
    include: [
      "src/**/*.test.ts",
      "src/lib/auth.recovery.test.ts",
      "src/pages/Auth.recovery.test.tsx",
      "src/App.recoveryGate.test.tsx",
      "src/styles/demoV10VisualRegression.test.js",
      "src/styles/txFilterSheetSafeArea.test.js",
      "src/bootPaint.test.js",
      "src/pages/Goals.loadState.test.tsx",
      "src/pages/Overview.loadState.test.tsx",
      "src/pages/AnnualReport.test.tsx",
      "src/pages/continuitySnapshot.test.ts",
      "src/pages/Settings.pendingSyncImport.test.tsx",
      "src/components/GeminiVaultExplainer.test.tsx",
      "src/components/AppFailureBoundary.test.tsx",
      "src/components/ModalAccessibilityManager.test.tsx",
      "src/components/LocalDiagnosticsPanel.test.tsx",
      "src/components/LocalDataInventoryPanel.test.tsx",
      "src/components/SyncHealthSummary.test.tsx",
      "src/pages/Transactions.loadState.test.tsx",
      "src/pages/Notfallmappe.initialLoad.test.tsx",
      "src/pages/Notfallmappe.saveState.test.tsx",
      "src/pages/SimulationRoute.test.tsx",
      "src/components/QuoteFeedRefresh.test.tsx",
      "src/pages/Settings.initialLoad.test.tsx",
      "src/pages/Settings.operationErrors.test.tsx",
      "src/components/SettingsCboWorkspace.yearlyPlan.test.tsx",
      "src/pages/MigrateWizard.test.tsx",
      "src/pages/ConfidenceTimeline.loadState.test.tsx",
    ],
  },
});
