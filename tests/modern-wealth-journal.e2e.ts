import { expect, test, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import type { VallHealthSnapshot } from "../src/lib/vallHealthSnapshot";
const vallSnapshot = JSON.parse(readFileSync(new URL("../src/data/vall-health.json", import.meta.url), "utf8")) as VallHealthSnapshot;
import type { Goal, Quote, Transaction } from "../src/lib/types";

const viewport = { width: 390, height: 844 };
const routes = {
  overview: ["/", ".ovb2"],
  annualReport: ["/annual-report", ".ar-page .ar-controls"],
  transactions: ["/transactions", ".tx-ledger-workspace"],
  settings: ["/settings", ".set2"],
  simulation: ["/simulation", ".sim-primary-result"],
  timeline: ["/timeline", ".ct-head"],
  goals: ["/goals", ".goals-hero"],
  notfallmappe: ["/notfallmappe", ".nfm"],
} as const;
const themes = ["light", "dark", "premium"] as const;

// Keep the intercepted quotes authoritative even after reloading the seeded ledger.
test.use({ serviceWorkers: "block" });

// Isolated browser fixture. No records are added to the app's initialization.
const vwce = "IE00BK5BQT80";
const vall = "IE000VAHT5T0";
const stamp = "2026-11-19T10:00:00.000Z";
// Illustrative, internally consistent VALL units at roughly €4.33 per unit.
// This fixture is never used to initialize production portfolios.
const sampleVallUnits = 120 / 4.33;
const transactions = ["2026-08-02", "2026-09-02", "2026-10-02", "2026-11-02", "2026-11-16"].map((date, index): Transaction => ({
  id: `test-buy-${index}`,
  date,
  type: index < 3 ? "buy_vwce" : "buy_security",
  instrumentIsin: index < 3 ? vwce : vall,
  amount: 120,
  quantity: index < 3 ? 1 : sampleVallUnits,
  unitPrice: index < 3 ? 120 : 4.33,
  fee: 0,
  notes: "",
  tax: 0,
  createdAt: index === 4 ? stamp : `${date}T10:00:00.000Z`,
  updatedAt: index === 4 ? stamp : `${date}T10:00:00.000Z`,
  source: "manual",
}));
const quotes = [
  { instrumentIsin: vwce, price: 118.69 },
  { instrumentIsin: vall, price: 235.88 / (2 * sampleVallUnits) },
].map(({ instrumentIsin, price }): Quote => ({
  id: `quote_${instrumentIsin}_EUR`,
  instrumentIsin,
  price,
  currency: "EUR",
  venue: "XETRA",
  asOf: "2026-11-19",
  source: "manual",
  createdAt: stamp,
  updatedAt: stamp,
}));
const goal: Goal = {
  id: "test-goal",
  name: "Mục tiêu học tập",
  dueDate: "2034-06-30",
  amount: 1000,
  mode: "nominal",
  baseYear: 2026,
  inflationRate: 0,
  bufferPct: 0,
  urgency: "hard",
  protectedAmount: 250,
  notes: "",
  createdAt: stamp,
  updatedAt: stamp,
};

async function seedLedger(page: Page, ledger = transactions, prices = quotes) {
  await page.evaluate(({ transactions, quotes, goal }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("quy_vwce_cho_be");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const write = db.transaction(["transactions", "quotes", "goals"], "readwrite");
      write.oncomplete = () => { db.close(); resolve(); };
      write.onabort = () => { db.close(); reject(write.error); };
      for (const transaction of transactions) write.objectStore("transactions").put(transaction);
      for (const quote of quotes) write.objectStore("quotes").put(quote);
      write.objectStore("goals").put(goal);
    };
  }), { transactions: ledger, quotes: prices, goal });
}

async function assertFits(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
}

for (const theme of themes) {
  test(`Modern Wealth Journal mobile routes and ledger · ${theme}`, async ({ page, browserName }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date("2026-11-20T12:00:00Z"));
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("vwce-theme", selectedTheme);
      localStorage.setItem("vwce-locale", "vi");
    }, theme);
    await page.route("**/data/quotes.json", (route) => route.abort());
    await page.route("**/data/price-history/*.json", (route) => route.fulfill({
      json: {
        schemaVersion: 1,
        isin: route.request().url().endsWith(`${vwce}.json`) ? vwce : vall,
        currency: "EUR",
        points: route.request().url().endsWith(`${vwce}.json`) ? [
          { date: "2026-08-31", price: 118 },
          { date: "2026-10-30", price: 119 },
        ] : [],
      },
    }));
    await page.goto("./");
    const start = page.getByRole("button", { name: "Bắt đầu", exact: true });
    const signIn = page.getByRole("heading", { name: "Đăng nhập", exact: true });
    const noConfig = page.getByRole("heading", { name: "Chưa cấu hình đăng nhập", exact: true });
    await expect(start.or(signIn).or(noConfig)).toBeVisible();
    test.skip(!(await start.isVisible()), "requires a local-only preview build");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator(".bottom-dock")).toHaveCount(0);
    await assertFits(page);
    await expect(page.getByRole("heading", { name: "Tài sản của bạn. Luôn rõ ràng." })).toBeVisible();
    await expect(start).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath("onboarding.png"), animations: "disabled" });

    await start.click();
    await expect(page.locator(".ovb2")).toBeVisible();
    await expect(page.locator(".ovb2-chart")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("overview-empty.png"), animations: "disabled" });
    await page.goto("./#/transactions");
    await expect(page.locator(".txv2-empty")).toBeVisible();
    await expect(page.getByRole("button", { name: /Thêm giao dịch đầu tiên/ })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath("transactions-empty.png"), animations: "disabled" });
    await page.goto("./#/goals");
    await expect(page.getByText("Chưa có mục tiêu.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Thêm mục tiêu đầu tiên" })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath("goals-empty.png"), animations: "disabled" });

    await seedLedger(page);
    await page.reload();
    for (const [name, [route, ready]] of Object.entries(routes)) {
      await page.goto(`./#${route}`);
      await expect(page.locator(ready)).toBeVisible();
      await expect(start).toHaveCount(0);
      await expect(page.locator(".bottom-dock .pb")).toHaveCount(4);
      await expect(page.locator(".bottom-dock")).toContainText("Tổng quan");
      await expect(page.locator(".bottom-dock")).toContainText("Dòng thời gian");
      await expect(page.locator(".bottom-dock")).toContainText("Thêm");
      await assertFits(page);
      const shell = page.locator(".mwj-layout > .app-shell");
      const dock = page.locator(".bottom-dock");
      await expect.poll(async () => {
        const [shellRect, dockRect] = await Promise.all([shell.boundingBox(), dock.boundingBox()]);
        return Math.abs(shellRect!.y + shellRect!.height - dockRect!.y);
      }).toBeLessThan(1);
      if (name === "overview") {
        await expect(page.locator(".ovb2-big")).toHaveText(/591,95\s*€/);
        await expect(page.locator(".mwj-hero-pill")).toHaveText(/−8,05\s*€\s*−1,34%/);
        await expect(page.locator(".mwj-hero-hello")).toHaveText(/Chào buổi chiều/);
        await expect(page.locator(".mwj-hero-sub")).toHaveText("Tài sản của bạn. Luôn rõ ràng.");
        await expect(page.locator(".mwj-hero-bell")).toHaveAttribute("href", "#/timeline");
        const stats = page.locator(".mwj-portfolio-stats");
        await expect(stats).toContainText(/Bạn đã góp\s*600,00\s*€/);
        await expect(stats).toContainText(/Giá trị hiện tại\s*591,95\s*€/);
        await expect(stats).toContainText(/Lãi \/ lỗ thực\s*−8,05\s*€/);
        const chart = page.locator(".ovb2-chart");
        await expect(chart).toBeVisible();
        // September has only a carry-forward price. August remains an isolated point.
        // Dots mark every drawn segment end, including a resumed segment's start (October).
        await expect(chart.locator("[data-month]")).toHaveCount(3);
        await expect(chart.locator('[data-month="2026-08"]')).toHaveCount(1);
        await expect(chart.locator('[data-month="2026-10"]')).toHaveCount(1);
        await expect(chart.locator('[data-month="2026-11"]')).toHaveCount(1);
        await expect(chart.locator('[data-series="portfolio-value"]')).toHaveAttribute("d", /^M[0-9.,]+ L[0-9.,]+$/);
        await expect(page.getByText(/Khoảng trống trên đường giá trị/)).toBeVisible();
      }
      if (name === "annualReport") {
        await expect(page.getByRole("heading",{name:"Báo cáo năm (Jahresbericht)"})).toBeVisible();
        await expect(page.getByText("Hiệu suất kỳ (Jahresrendite · TWR)",{exact:true})).toBeVisible();
        await expect(page.getByText("Hiệu suất cá nhân (XIRR · quy năm)",{exact:true})).toBeVisible();
        const exportButton=page.getByRole("button",{name:"Xuất báo cáo PDF"});
        await expect(exportButton).toBeVisible();
        const downloadPromise=page.waitForEvent("download");
        await exportButton.click();
        const pdf=await downloadPromise;
        expect(pdf.suggestedFilename()).toBe("vwce-annual-report-2026.pdf");
        await pdf.saveAs(testInfo.outputPath("annual-report-synthetic.pdf"));
        const bytes=readFileSync(testInfo.outputPath("annual-report-synthetic.pdf"));
        expect(bytes.subarray(0,8).toString()).toBe("%PDF-1.4");
        expect(bytes.includes(Buffer.from("%%EOF"))).toBe(true);
        await expect(page.getByRole("button",{name:"TXT",exact:true})).toBeVisible();
      }
      if (name === "transactions") {
        await expect(page.locator(".tx-ledger-month-group")).toHaveCount(4);
        const firstRow = await page.locator(".tx-ledger-row").first().boundingBox();
        expect(firstRow!.y + firstRow!.height).toBeLessThan(520);
        const activity = page.getByRole("group", { name: "Dòng tiền" });
        await expect(activity.getByRole("button", { name: "Chi ra" })).toBeInViewport();
        const search = page.getByRole("textbox", { name: "Tìm kiếm giao dịch" });
        await search.fill("a".repeat(100));
        const chip = page.locator(".tx-active-filter-chips button");
        await expect(chip).toBeVisible();
        expect(await chip.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        await assertFits(page);
        await chip.click();
        const november = page.locator('[data-month-key="2026-11"] .tx-ledger-row');
        await expect(november).toHaveCount(2);
        await expect(november.filter({ hasText: "VALL" })).toHaveCount(2);
        await expect(november.locator('[data-fund="vall"]')).toHaveCount(2);
        await expect(november.locator(".txv2-date")).toHaveText([/16\/11\/2026.*SL: 27,7/, /02\/11\/2026.*SL: 27,7/]);
        await expect(page.locator('.tx-ledger-row [data-fund="vwce"]')).toHaveCount(3);
        for (const month of ["08", "09", "10"]) {
          await expect(page.locator(`[data-month-key="2026-${month}"] .tx-ledger-row`)).toHaveText(/VWCE/);
        }
        await expect(page.locator(".tx-ledger-row .txv2-amt")).toHaveText(Array(5).fill(/120,00\s*€/));
      }
      if (name === "settings") {
        await expect(page.locator(".set2")).not.toContainText("2042");
      }
      if (name === "timeline") {
        const journey = page.getByRole("region", { name: "Hành trình đầu tư" });
        await expect(journey.getByText("Mua VALL")).toHaveCount(2);
        await expect(journey.locator(".ct-trade-month")).toHaveCount(4);
        await expect(journey.getByText("Giao dịch chứng khoán đầu tiên")).toBeVisible();
        await expect(journey.getByText("Mua VWCE")).toHaveCount(3);
        await expect(journey.locator(".ct-trade-day time")).toHaveText([
          "16/11/2026", "02/11/2026", "02/10/2026", "02/09/2026", "02/08/2026",
        ]);
        await expect(journey.locator(".ct-event-value")).toHaveText(Array(5).fill(/120,00\s*€/));
      }
      if (name === "notfallmappe") {
        await expect(page.locator(".nfm-snap-v")).toHaveText([/591,95\s*€/, "3", /118,69\s*€/, "5"]);
      }
      if (name === "goals") {
        await expect(page.getByRole("meter")).toHaveAttribute("value", "25");
        await expect(page.locator(".mwj-goal-progress strong")).toHaveText(/250,00\s*€/);
      }
      let currentPlanMonthly = "";
      if (name === "simulation") {
        await page.getByTestId("simulation-etf-details").locator("summary").first().click();
        await page.getByTestId("simulation-projection-details").locator("summary").first().click();
        const allocation = page.getByTestId("simulation-etf-allocation");
        await expect(allocation).toBeVisible();
        currentPlanMonthly=await allocation.locator("#sim-quick-monthly").inputValue();
        await expect(allocation.getByRole("button",{name:"VALL",exact:true})).toHaveAttribute("aria-pressed","true");
        await page.getByRole("button", { name: "Thử ví dụ từ 0 €" }).click();
        await allocation.getByRole("button",{name:"VWCE",exact:true}).click();
        const monthlyRate = 1.05 ** (1 / 12) - 1;
        const yearGrowth = (1 + monthlyRate) ** 12;
        const afterTer = 1 - 0.0014;
        const annualContributions = 120 * (yearGrowth - 1) / monthlyRate * afterTer;
        const annualFactor = yearGrowth * afterTer;
        const projected = annualContributions * (annualFactor ** 30 - 1) / (annualFactor - 1);
        const rounded = (value: number) => Math.round(value).toLocaleString("vi-VN");
        await expect(page.getByTestId("simulation-hero-amount")).toContainText(rounded(projected));
        const stress = page.getByRole("region", {name:"Giảm mạnh trước khi dùng tiền"});
        const stressRows = stress.locator(".sim-stress-values > div");
        await expect(stressRows).toHaveCount(3);
        await expect(stressRows.nth(0)).toContainText("Không giảm");
        await expect(stressRows.nth(0).locator("strong")).toContainText(rounded(projected));
        await expect(stressRows.nth(1).locator("strong")).toContainText(rounded(projected*.7));
        await expect(stressRows.nth(1).locator("p")).toContainText("Mất "+rounded(projected*.3));
        await expect(stressRows.nth(2).locator("strong")).toContainText(rounded(projected*.6));
        await expect(stressRows.nth(2).locator("p")).toContainText("Mất "+rounded(projected*.4));
        await expect(stress).toContainText("không đảm bảo lợi nhuận");

        await page.getByTestId("simulation-hero-details").locator("summary").click();
        await expect(page.locator(".summary-strip")).toContainText(rounded(120 * 12 * 30));
        await expect(page.locator(".summary-strip")).toContainText(rounded(projected - 120 * 12 * 30));
        await expect(page.locator(".sim-assumptions")).toContainText(/Phí góp mới\s*0,14\s*%/);
        await expect(page.locator(".sim-assumptions")).toContainText(/Lợi suất \/ năm\s*5\s*%/);
        await expect(page.getByTestId("simulation-hero-details").locator(".sim-results")).toBeVisible();
        const chart = page.getByTestId("simulation-growth-chart");
        await expect(chart.locator(".sim-chart-values strong")).toContainText(rounded(projected));
        await expect(chart.locator("svg")).toBeVisible();
        expect(await chart.locator("svg").evaluate((svg) => {
          const { width, height } = (svg as SVGSVGElement).viewBox.baseVal;
          return [...svg.querySelectorAll("text")].every((label) => {
            const { x, y, width: labelWidth, height: labelHeight } = label.getBBox();
            return x >= 0 && y >= 0 && x + labelWidth <= width && y + labelHeight <= height;
          });
        })).toBe(true);
        await allocation.getByRole("button",{name:"VALL",exact:true}).click();
        const vallFee=(vallSnapshot.history.at(-1)?.ongoingChargesPercent ?? .07)/100;
        const factor=1.05*(1-vallFee);
        const vallEnd=(amount:number)=>amount*(yearGrowth-1)/monthlyRate*(1-vallFee)*(factor**30-1)/(factor-1);
        await expect(chart.locator(".sim-chart-values strong")).toContainText(rounded(vallEnd(120)));
        await allocation.getByRole("button",{name:"200 €",exact:true}).click();
        await expect(chart.locator(".sim-chart-values strong")).toContainText(rounded(vallEnd(200)));
        await expect(page.locator(".summary-strip")).toContainText(rounded(200*12*30));
        await allocation.getByRole("button",{name:"50 / 50",exact:true}).click();
        await expect(chart.locator(".sim-chart-values strong")).toContainText(rounded((vallEnd(200)+projected*200/120)/2));
        await allocation.getByRole("button",{name:"Theo sổ thực"}).click();
        await allocation.getByRole("button",{name:"120 €",exact:true}).click();
        await assertFits(page);
        await expect(stressRows).toHaveCount(3);
        await expect(stressRows.nth(1).locator("p")).toContainText("Mất");
        await expect(stressRows.nth(2).locator("p")).toContainText("Mất");
        await stress.screenshot({path:testInfo.outputPath("simulation-stress.png"),animations:"disabled"});
        await page.locator(".sim-screen").evaluate(el=>el.scrollIntoView({block:"start"}));

      }
      await page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: "disabled" });
      if (name === "simulation") {
        await page.getByTestId("simulation-exit-details").locator("summary").first().click();
        const plan = page.getByTestId("simulation-exit-plan");
        await expect(plan).toBeVisible();
        // The fixture's Goal is present, but MUST NOT be selected automatically.
        await expect(page.locator("#exit-plan-goal")).toHaveValue("");
        await expect(plan.locator("table")).toHaveCount(0);
        await expect(plan).toContainText("Hãy tưởng tượng quỹ này như một ống heo:");
        await expect(plan).toContainText(/591,95/);
        if(Number(currentPlanMonthly)>0) await expect(plan).toContainText(Number(currentPlanMonthly).toLocaleString("vi-VN",{minimumFractionDigits:2,maximumFractionDigits:2}));
        await expect(plan.locator(".exit-plan-steps > li")).toHaveCount(3);
        await plan.evaluate((element) => element.scrollIntoView({ block: "start" }));
        await page.screenshot({ path: testInfo.outputPath("simulation-exit-plan-empty.png"), animations: "disabled" });

        // Only an explicit owner action reveals the illustrative schedule.
        await page.locator("#exit-plan-goal").selectOption("test-goal");
        await expect(plan.locator("table")).toHaveCount(0);
        await page.locator("#exit-plan-budget").fill("600,00");
        await expect(plan.locator("tbody tr")).toHaveCount(6);
        await expect(plan.locator("tbody tr").last()).toContainText(/0,00/);
        await expect.poll(() => plan.locator(".exit-plan-table-wrap").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        await assertFits(page);
        await page.locator(".exit-plan-table").evaluate((element) => element.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: testInfo.outputPath("simulation-exit-plan-schedule.png"), animations: "disabled" });
        await page.getByTestId("simulation-ai-details").locator("summary").first().click();
        const ai = page.getByTestId("gemini-vault-explainer");
        await expect(ai).toBeVisible();
        await expect(ai).toContainText("Từ Vault · không trừ lượt");
        await expect(ai).toContainText("600,00");
        await expect(ai).toContainText("591,95");
        await expect(ai).toContainText("AI chưa sẵn sàng");
        await expect(ai.getByRole("button", { name: "Hỏi Gemini" })).toBeDisabled();
        await ai.evaluate(el => el.scrollIntoView({ block: "start" }));
        await page.screenshot({ path: testInfo.outputPath(`gemini-vault-vi-${theme}-top.png`), animations: "disabled" });
        await ai.locator(".gemini-vault-consent").scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath(`gemini-vault-vi-${theme}-consent.png`), animations: "disabled" });
        await assertFits(page);
      }

      if (name === "overview") {
        await page.locator(".ovb2-chart-card").scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath("overview-chart.png"), animations: "disabled" });
        await page.locator(".ovb2-hero").scrollIntoViewIfNeeded();
        await page.getByRole("button", { name: "Thêm", exact: true }).click();
        const sheet = page.getByRole("dialog", { name: "Thêm" });
        await expect(sheet.getByRole("link", { name: "Mô phỏng" })).toBeVisible();
        await expect(sheet.getByRole("link", { name: "Mục tiêu" })).toBeVisible();
        await expect(sheet.getByRole("link", { name: "Hồ sơ khẩn cấp" })).toBeVisible();
        await expect(sheet.getByRole("link", { name: "Cài đặt" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
      }
      if (name === "timeline") {
        const confidence = page.locator(".ct-confidence");
        await confidence.locator("summary").first().click();
        await expect(confidence.getByText("Snapshot giá · VWCE")).toBeVisible();
        await expect(confidence.locator(".ct-day").first()).toHaveAttribute("open", "");
        await confidence.locator("summary").first().evaluate((summary) => summary.scrollIntoView({ block: "start" }));
        await page.screenshot({ path: testInfo.outputPath("timeline-confidence.png"), animations: "disabled" });
      }
      if (name === "goals") {
        await page.locator(".mwj-goal-entry button").first().click();
        await page.getByText("Sửa", { exact: true }).click();
        await expect(page.locator("#g-prot")).toHaveValue("250");
        await page.locator("#g-name").fill("Mục tiêu học tập mới");
        await page.getByRole("button", { name: "Lưu", exact: true }).click();
        const savedGoal = page.getByRole("heading", { name: "Mục tiêu học tập mới" });
        await expect(savedGoal).toBeVisible();
        await page.reload();
        await expect(savedGoal).toBeVisible();
        await expect(page.getByRole("meter")).toHaveAttribute("value", "25");
      }
      if (name === "settings") {
        const themeNames = { light: "Sáng", dark: "Tối", premium: "Aurora" };
        const otherTheme = theme === "dark" ? "light" : "dark";
        const themeRow = page.getByRole("button", { name: /^Giao diện/ });
        await themeRow.click();
        const themeDialog = page.getByRole("dialog", { name: "Giao diện" });
        await expect(themeDialog.getByRole("button", { name: themeNames[theme] })).toHaveAttribute("aria-pressed", "true");
        await themeDialog.getByRole("button", { name: themeNames[otherTheme] }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", otherTheme);
        await themeRow.click();
        await themeDialog.getByRole("button", { name: themeNames[theme] }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const trigger = page.getByRole("button", { name: /Xóa toàn bộ dữ liệu trên thiết bị/ });
        await trigger.click();
        const token = page.getByLabel(/Gõ XOA để xác nhận/);
        const confirm = page.getByRole("button", { name: "Xác nhận xóa" });
        await expect(token).toBeFocused();
        await expect(confirm).toBeDisabled();
        await token.fill("XO");
        await expect(confirm).toBeDisabled();
        await token.fill("XOA");
        await expect(confirm).toBeEnabled();
        await page.screenshot({ path: testInfo.outputPath("settings-delete.png"), animations: "disabled" });
        await token.press("Escape");
        await expect(trigger).toBeFocused();
        await trigger.click();
        await expect(token).toHaveValue("");
        await page.getByRole("button", { name: "Hủy", exact: true }).click();
        await expect(confirm).toHaveCount(0);
      }
      if (name === "notfallmappe") {
        await page.locator(".nfm-sec-static").evaluate((section) => section.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: testInfo.outputPath("notfallmappe-assets.png"), animations: "disabled" });
        await page.evaluate(() => {
          const observer = new MutationObserver(() => {
            const frame = document.querySelector<HTMLIFrameElement>('iframe[aria-hidden="true"]');
            if (!frame?.contentWindow) return;
            frame.contentWindow.print = () => {
              frame.dataset.printCalled = "true";
            };
            observer.disconnect();
          });
          observer.observe(document.body, { childList: true });
        });
        await page.getByRole("button", { name: "In / Lưu PDF" }).click();
        await expect(page.locator('iframe[data-print-called="true"]')).toHaveCount(1);
        const printed = page.frameLocator('iframe[data-print-called="true"]');
        await expect(printed.locator(".nfm-snap-v")).toHaveText([/591,95\s*€/, "3", /118,69\s*€/, "5"]);
        await expect(printed.locator("input, textarea, details")).toHaveCount(0);
        await expect(printed.locator("h1")).toHaveText("Hồ sơ khẩn cấp");
        await expect(printed.locator(".nfm-holdings tbody tr").filter({ hasText: /VALL.*55/ })).toHaveCount(1);
        if (browserName === "chromium") {
          const printHtml = await printed.locator("html").evaluate((html) => html.outerHTML);
          const printPage = await page.context().newPage();
          await printPage.setContent(`<!doctype html>${printHtml}`);
          await printPage.pdf({ path: testInfo.outputPath("notfallmappe.pdf"), preferCSSPageSize: true });
          await printPage.close();
        }
      }
      if (name === "simulation") {
        await page.getByTestId("simulation-growth-chart").evaluate((chart) => chart.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: testInfo.outputPath("simulation-chart.png"), animations: "disabled" });
        await page.getByRole("button", { name: "Điều chỉnh giả định" }).click();
        await expect(page.locator(".bottom-dock")).toBeHidden();
        await page.locator("details", { has: page.locator("#sim-starting-balance") }).locator("summary").click();
        // The allocation test explicitly returned to the actual ledger above.
        // Verify both states rather than expecting the earlier zero-start example.
        await expect(page.locator("#sim-starting-balance")).toHaveValue("");
        await expect(page.locator("#sim-starting-balance")).toHaveAttribute("placeholder","591.95");
        await page.locator("#sim-starting-balance").fill("0");
        await expect(page.locator("#sim-starting-balance")).toHaveValue("0");
        await page.locator("#sim-starting-balance").fill("");
        await page.getByRole("button", { name: "Đóng", exact: true }).click();
        await expect(page.locator(".bottom-dock")).toBeVisible();
      }
      if (await shell.evaluate((element) => element.scrollHeight > element.clientHeight + 4)) {
        await shell.evaluate((element) => { element.scrollTop = element.scrollHeight; });
        await expect.poll(() => shell.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThanOrEqual(1);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        await expect(dock).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath(`${name}-bottom.png`), animations: "disabled" });
      }
    }

    if (theme === "light") {
      await page.goto("./#/transactions");
      const ledger = page.locator(".tx-ledger-row");
      await expect(ledger).toHaveCount(5);
      await page.getByRole("button", { name: "Thêm giao dịch", exact: true }).click();
      const form = page.getByRole("dialog").filter({ has: page.locator("#f-date") });
      await form.locator("#f-date").fill("2026-11-20");
      await form.locator("#f-amt").fill("45");
      await form.locator("#f-price").fill("150");
      await form.getByRole("button", { name: "Lưu", exact: true }).click();
      await expect(ledger).toHaveCount(6);
      const created = ledger.filter({ hasText: "20/11/2026" });
      await expect(created).toContainText(/45,00\s*€/);

      await created.click();
      const detail = page.getByRole("dialog", { name: /20\/11\/2026/ });
      await detail.getByRole("button", { name: "Sửa", exact: true }).click();
      await expect(form.locator("#f-amt")).toHaveValue("45");
      await form.locator("#f-amt").fill("999");
      await form.getByRole("button", { name: "Hủy", exact: true }).click();
      await expect(created).toContainText(/45,00\s*€/);

      await created.click();
      await detail.getByRole("button", { name: "Sửa", exact: true }).click();
      const note = "Kiểm thử giao dịch";
      await form.locator("#f-notes").fill(note);
      await form.getByRole("button", { name: "Lưu", exact: true }).click();
      await created.click();
      await expect(detail.getByText(note)).toBeVisible();
      const remove = detail.getByRole("button", { name: "Xóa", exact: true });
      page.once("dialog", (dialog) => dialog.dismiss());
      await remove.click();
      await expect(created).toHaveCount(1);
      page.once("dialog", (dialog) => dialog.accept());
      await remove.click();
      await expect(created).toHaveCount(0);
      await expect(ledger).toHaveCount(5);
    }

    const olderTrades = Array.from({ length: 8 }, (_, index): Transaction => ({
      ...transactions[0],
      id: `test-older-${index}`,
      date: `${2018 + index}-08-02`,
    }));
    await seedLedger(page, [...olderTrades, { ...transactions[4], id: "test-same-day" }]);
    await page.goto("./#/transactions");
    await page.reload();
    const years = page.getByRole("tablist", { name: "Chọn năm xem" });
    await expect(page.getByText("↔ Cuộn ngang để xem thêm")).toBeVisible();
    await assertFits(page);
    await page.screenshot({ path: testInfo.outputPath("transactions-years.png"), animations: "disabled" });
    const oldest = years.getByRole("tab", { name: "2018" });
    await oldest.focus();
    await expect.poll(() => years.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await oldest.press("Enter");
    await expect(oldest).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".tx-ledger-row")).toHaveCount(1);
    await page.goto("./#/timeline");
    const sameDay = page.locator(".ct-trade-day").filter({ has: page.locator('time[datetime="2026-11-16"]') });
    await expect(sameDay).toHaveCount(1);
    await expect(sameDay.getByText("Mua VALL")).toHaveCount(2);
  });
}


// The approved visual reference uses German. Capture the same isolated
// portfolio with the German locale; do not compare German mockups with
// Vietnamese-only screenshots.
for (const germanTheme of ["light", "dark"] as const) {
test(`German reference screenshots · 390x844 · ${germanTheme}`, async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize(viewport);
  await page.clock.setFixedTime(new Date("2026-11-20T12:00:00Z"));
  await page.addInitScript((theme) => {
    localStorage.setItem("vwce-theme", theme);
    localStorage.setItem("vwce-locale", "de");
  }, germanTheme);
  await page.route("**/data/quotes.json", (route) => route.abort());
  await page.route("**/data/price-history/*.json", (route) => route.fulfill({
    json: { points: route.request().url().endsWith(`${vwce}.json`) ? [
      { date: "2026-08-31", price: 118 },
      { date: "2026-10-30", price: 119 },
    ] : [] },
  }));
  await page.goto("./");
  const start = page.getByRole("button", { name: "Starten", exact: true });
  const signIn = page.getByRole("heading", { name: "Anmelden", exact: true });
  const noConfig = page.getByRole("heading", { name: /Anmeldung.*konfiguriert|nicht konfiguriert/i });
  await expect(start.or(signIn).or(noConfig)).toBeVisible();
  test.skip(!(await start.isVisible()), "requires a local-only preview build");
  await assertFits(page);
  await expect(start).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("onboarding-de.png"), animations: "disabled" });
  await start.click();
  await seedLedger(page);
  await page.reload();
  for (const [name, [route, ready]] of Object.entries(routes)) {
    await page.goto(`./#${route}`);
    await expect(page.locator(ready)).toBeVisible();
    if (name === "settings") {
      await page.getByRole("button", { name: "VALL Health Monitor" }).click();
      const health = page.getByTestId("vall-health");
      await expect(health).toBeVisible();
      await expect(health).toContainText("FTSE Global All Cap Index");
      const current = vallSnapshot.history.at(-1)!;
      const previous = vallSnapshot.history.at(-2)!;
      const nf = new Intl.NumberFormat("de-DE");
      await expect(health).toContainText(nf.format(current.totalAssetsUsdMillions));
      await expect(health).toContainText(current.asOf.split("-").reverse().join("."));
      await expect(health).toContainText("2.573");
      await expect(health).toContainText(new Intl.NumberFormat("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2}).format(current.ongoingChargesPercent!)+"%");
      await expect(health).toContainText("VALL-spezifischer Status ungeprüft");
      const change = (current.totalAssetsUsdMillions-previous.totalAssetsUsdMillions)/previous.totalAssetsUsdMillions*100;
      await expect(health.getByTestId("vall-aum-change")).toContainText((change>0?"+":"")+Math.round(change)+"%");
      await expect(health.getByTestId("vall-countdown")).toBeVisible();
      await health.getByTestId("vall-replication").locator("summary").first().click();
      await expect(health.getByTestId("vall-replication")).toContainText(nf.format(vallSnapshot.replicationSnapshot.holdings.benchmark));
      await health.scrollIntoViewIfNeeded();
      await assertFits(page);
      await page.screenshot({ path: testInfo.outputPath(`vall-health-de-${germanTheme}.png`), animations: "disabled" });
      await page.getByRole("button", { name: "Schließen" }).click();
    }
    if (name === "simulation") {
      // Same zero-start 120 €/month, 5 %, 30 years, TER fixture as the approved mockup.
      await page.getByTestId("simulation-etf-details").locator("summary").first().click();
      await page.getByTestId("simulation-projection-details").locator("summary").first().click();
      await page.getByRole("button", { name: /Beispiel ab 0 € laden/ }).click();
      await page.getByTestId("simulation-etf-allocation").getByRole("button",{name:"VWCE",exact:true}).click();
      await expect(page.locator(".sim-chart-values strong")).toContainText(/95\.277/);
      await page.getByTestId("simulation-exit-details").locator("summary").first().click();
      const plan = page.getByTestId("simulation-exit-plan");
      await expect(plan).toContainText("Stellen Sie sich Ihr Depot wie ein Sparschwein vor:");
      await expect(plan.locator(".exit-plan-steps > li")).toHaveCount(3);
      await expect(page.locator("#exit-plan-goal")).toHaveValue("");
      await expect(plan.locator("table")).toHaveCount(0);
      await plan.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath("simulation-exit-plan-de-empty.png"), animations: "disabled" });
      await page.locator("#exit-plan-goal").selectOption("test-goal");
      await page.locator("#exit-plan-budget").fill("140,25");
      await expect(plan.locator("tbody tr")).toHaveCount(6);
      await expect.poll(() => plan.locator(".exit-plan-table-wrap").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await assertFits(page);
      await plan.locator(".exit-plan-table").scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath("simulation-exit-plan-de-schedule.png"), animations: "disabled" });
      await page.getByTestId("simulation-ai-details").locator("summary").first().click();
      const ai = page.getByTestId("gemini-vault-explainer");
      await expect(ai).toBeVisible();
      await expect(ai).toContainText("Vault · ohne KI-Limit");
      await expect(ai).toContainText("600,00");
      await expect(ai).toContainText("591,95");
      await expect(ai).toContainText("KI nicht bereit");
      await expect(ai.getByRole("button", { name: "KI fragen" })).toBeDisabled();
      await ai.evaluate(el => el.scrollIntoView({ block: "start" }));
      await page.screenshot({ path: testInfo.outputPath(`gemini-vault-de-${germanTheme}-top.png`), animations: "disabled" });
      await ai.locator(".gemini-vault-consent").scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath(`gemini-vault-de-${germanTheme}-consent.png`), animations: "disabled" });
      await assertFits(page);
    }
    await assertFits(page);
    await page.screenshot({ path: testInfo.outputPath(`${name}-de.png`), animations: "disabled" });
  }
});
}


// Matched before/after evidence: exactly the same synthetic ledger, settings,
// fixed date and 390x844 viewport in the original and new builds.
test("Simulation compact mobile evidence", async ({ page }, testInfo) => {
  test.skip(process.env.SIM_COMPACT_EVIDENCE !== "1", "dedicated matched local-only evidence");
  test.setTimeout(120_000);
  await page.setViewportSize(viewport);
  await page.clock.setFixedTime(new Date("2026-12-02T12:00:00Z"));
  await page.addInitScript(() => {
    localStorage.setItem("vwce-theme", "premium");
    localStorage.setItem("vwce-locale", "vi");
  });
  await page.route("**/data/quotes.json", route=>route.abort());
  await page.goto("./");
  const start = page.getByRole("button",{name:"Bắt đầu",exact:true});
  await expect(start).toBeVisible();
  await start.click();
  await expect(page.locator(".ovb2")).toBeVisible();
  // Synthetic prices chosen to reproduce the requested rounded screen values
  // with the unmodified engine at 120 EUR/month, 5%, 360/277 months.
  // Never reuse them as actual holdings or market quotes.
  const visualPrices=quotes.map(q=>({...q,price:q.instrumentIsin===vwce ? 317.05/3 : 369.96/(2*sampleVallUnits)}));
  await seedLedger(page, transactions, visualPrices);
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const req=indexedDB.open("quy_vwce_cho_be");
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      const tx=db.transaction("settings","readwrite");
      tx.oncomplete=()=>{db.close();resolve();};
      tx.onabort=()=>{db.close();reject(tx.error);};
      const store=tx.objectStore("settings");
      const get=store.get("settings");
      get.onsuccess=()=>{
        if(!get.result){tx.abort();return;}
        store.put({...get.result, contributionY1:120,contributionY2:120,
          startDate:"2026-08-02",vwceReturn:.05,planTarget:{targetUseDate:"2050-01-28",needFullAmount:true}});
      };
    };
  }));
  await page.reload();
  await page.goto("./#/simulation");
  const hero=page.getByTestId("simulation-hero-amount");
  const stress=page.getByRole("region",{name:"Giảm mạnh trước khi dùng tiền"});
  await expect(stress).toContainText("2050-01-28");
  await expect(page.locator(".sh-sub")).toContainText("30 năm");
  await expect(page.locator(".sim-assumptions")).toContainText(/120,00\s*€/);
  await expect(stress.locator(".sim-stress-values > div")).toHaveCount(3);
  await expect(hero).toContainText("99.431");
  await expect(stress.locator(".sim-stress-base strong")).toContainText("62.848");
  await expect(stress.locator(".sim-stress-values > div").nth(1).locator("p")).toContainText("18.854");
  await expect(stress.locator(".sim-stress-values > div").nth(2).locator("p")).toContainText("25.139");
  const isBefore=process.env.SIM_COMPACT_BASELINE==="1";
  if(!isBefore){
    await expect(hero).toBeVisible();
    await expect(page.getByTestId("simulation-hero-details").locator(".sim-assumptions")).not.toBeVisible();
    await expect(page.locator(".sim-headline .sim-assumptions,.sim-headline .summary-strip")).toHaveCount(0);
    const visual=await page.evaluate(()=>{
      const h=document.querySelector(".sim-wrap h1")!,a=document.querySelector(".sim-hero-amount")!;
      const buttons=[...document.querySelectorAll(".mode-tabs .mtab")];
      return {titleFont:getComputedStyle(h).fontFamily,amountFont:getComputedStyle(a).fontFamily,
        background:getComputedStyle(document.querySelector(".sim-screen")!).backgroundColor,
        singleLine:buttons.every(el=>{const span=el.querySelector("span")!;const rect=span.getBoundingClientRect();return rect.width<=el.clientWidth+1&&rect.height<=parseFloat(getComputedStyle(span).lineHeight)+1;})};
    });
    expect(visual.titleFont).not.toMatch(/Georgia|Times New Roman/);
    expect(visual.amountFont).not.toMatch(/Georgia|Times New Roman/);
    expect(visual.background).toBe("rgb(255, 255, 255)");
    expect(visual.singleLine).toBe(true);
    console.log("SIMULATION_MODERN_STYLE "+JSON.stringify(visual));
    await expect(page.getByTestId("simulation-stress-horizon")).toContainText("277 tháng");
    await expect(page.locator(".sim-mode-badge")).toContainText("360 tháng");
    await expect(page.locator(".sim-disclosure[open]")).toHaveCount(0);
    await expect(page.getByTestId("simulation-growth-chart")).not.toBeVisible();
    await expect(page.getByTestId("simulation-etf-allocation")).not.toBeVisible();
  }
  await assertFits(page);
  await page.locator(".mwj-layout > .app-shell").evaluate(el=>{el.scrollTop=0;});
  await page.screenshot({path:testInfo.outputPath("simulation-top.png"),animations:"disabled"});
  const metrics=await page.evaluate(()=>{
    const shell=document.querySelector(".mwj-layout > .app-shell")!;
    const wrap=document.querySelector(".sim-wrap")!;
    const texts=(selector:string)=>Array.from(document.querySelectorAll(selector),el=>(el.textContent??"").replace(/\s/g,""));
    return {
      viewport:[innerWidth,innerHeight],
      contentHeight:Math.round(wrap.getBoundingClientRect().height),
      scrollHeight:shell.scrollHeight, clientHeight:shell.clientHeight,
      scrollDistance:Math.max(0,shell.scrollHeight-shell.clientHeight),
      visibleBlocks:Array.from(wrap.children).filter(el=>el.getBoundingClientRect().height>0).length,
      values:{hero:texts(".sim-hero-amount"),stress:texts(".sim-stress-values > div dd strong"),losses:texts(".sim-stress-values > div dd p"),
        capitalAndGain:texts(".summary-strip dd strong").slice(-2),chart:texts(".sim-chart-values strong"),
        scenarios:texts(".scenario-chip-value")},
    };
  });
  expect(metrics.viewport).toEqual([390,844]);
  expect(metrics.values.hero).toHaveLength(1);
  expect(metrics.values.stress).toHaveLength(3);
  expect(metrics.values.capitalAndGain).toHaveLength(2);
  expect(metrics.values.chart).toHaveLength(1);
  expect(metrics.values.scenarios).toHaveLength(3);
  writeFileSync(testInfo.outputPath("simulation-metrics.json"),JSON.stringify(metrics,null,2));
  console.log("SIMULATION_COMPACT_METRICS "+JSON.stringify(metrics));
  await page.locator(".mwj-layout > .app-shell").evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await page.screenshot({path:testInfo.outputPath("simulation-bottom.png"),animations:"disabled"});
  if(!isBefore){
    const detail=page.getByTestId("simulation-hero-details");
    await detail.locator("summary").click();
    await expect(detail.locator(".sim-assumptions")).toBeVisible();
    await expect(detail.locator(".summary-strip")).toBeVisible();
    await detail.scrollIntoViewIfNeeded();
    await page.screenshot({path:testInfo.outputPath("simulation-details.png"),animations:"disabled"});
  }

  // A/B/C proposals are test-only browser styling; no variant selector or new
  // visualization code is bundled in the PWA. All disclosures are real app DOM.
  if (!isBefore && process.env.SIM_DESIGN_CHOICES === "1") {
    await page.addStyleTag({content:readFileSync(new URL("./simulation-design-choices.css",import.meta.url),"utf8")});
    const ids=["simulation-hero-details","simulation-etf-details","simulation-projection-details","simulation-exit-details","simulation-ai-details"];
    const shell=page.locator(".mwj-layout > .app-shell");
    const snap=async(name:string)=>{
      await page.screenshot({path:testInfo.outputPath(name+".png"),animations:"disabled",scale:"css"});
    };
    const getValues=()=>page.evaluate(()=>{
      const texts=(selector:string)=>Array.from(document.querySelectorAll(selector),el=>(el.textContent??"").replace(/\s/g,""));
      return {hero:texts(".sim-hero-amount"),stress:texts(".sim-stress-values > div dd strong"),losses:texts(".sim-stress-values > div dd p"),capitalAndGain:texts(".summary-strip dd strong").slice(-2),chart:texts(".sim-chart-values strong"),scenarios:texts(".scenario-chip-value")};
    });
    const output=[];
    for(const choice of ["A","B","C"] as const){
      await page.evaluate(({choice,ids})=>{
        const main=document.querySelector<HTMLElement>(".sim-screen")!;
        main.dataset.designChoice=choice;
        main.querySelectorAll("[data-choice-decoration]").forEach(el=>el.remove());
        ids.forEach(id=>{const el=main.querySelector<HTMLDetailsElement>('[data-testid="'+id+'"]')!;el.open=false;});
        const numberText=(selector:string)=>main.querySelector(selector)?.textContent?.trim()??"";
        const capital=numberText(".summary-strip > div:nth-last-child(2) strong");
        const gain=numberText(".summary-strip > div:last-child strong");
        const parse=(v:string)=>Number(v.replace(/\./g,"").replace(",",".").replace(/[^\d.-]/g,""));
        const make=(tag:string,cls:string,parent:Element,text?:string)=>{
          const n=document.createElement(tag);n.className=cls;n.dataset.choiceDecoration="1";if(text)n.textContent=text;parent.append(n);return n;
        };
        const hero=main.querySelector(".sim-primary-result")!;
        if(choice==="B"){
          const composition=make("div","choice-composition",hero);
          const bar=make("div","choice-bar",composition);bar.setAttribute("aria-label","Tỷ trọng vốn mô phỏng và lãi/lỗ");
          const fill=make("i","",bar);fill.style.width=(100*parse(capital)/(parse(capital)+parse(gain)))+"%";
          const legend=make("div","choice-legend",composition);
          for(const [label,value] of [["Vốn mô phỏng",capital],["Lãi / lỗ",gain]]){
            const item=make("div","",legend);make("span","",item,label);make("strong","",item,value);
          }
          const base=parse(numberText(".sim-stress-base dd strong"));
          main.querySelectorAll(".sim-stress-values>div:not(:first-child) dd").forEach(dd=>{
            const remaining=parse(dd.querySelector("strong")?.textContent??"");
            const track=make("span","choice-risk-bar",dd);
            const fill=make("i","",track);fill.style.width=(100*remaining/base)+"%";
          });
        }
        if(choice==="C"){
          const strip=make("div","choice-key-metrics",hero);
          const values=[["Góp / tháng",numberText(".sim-assumptions>div:first-child dd")],["Lợi suất / năm",numberText(".sim-assumptions>div:nth-child(3) dd")]];
          for(const [label,value] of values){const item=make("div","",strip);make("span","",item,label);make("strong","",item,value);}
          const rows=main.querySelector(".sim-stress-values")!;
          // A separate table header sits outside the dl to retain original rows
          // and semantic labels; losses are not recomputed for the mockup.
          const header=make("div","choice-risk-head",rows);
          header.setAttribute("aria-hidden","true");
          for(const label of ["Giảm","Còn lại","Số tiền mất"])make("span","",header,label);
          // Keep the original no-drawdown figure first, then the two risk rows.
          rows.children[1].before(header);
        }
      },{choice,ids});
      await assertFits(page);
      await expect(page.getByTestId("simulation-hero-amount")).toContainText("99.431");
      await expect(page.getByTestId("simulation-hero-details").locator(".sim-assumptions")).not.toBeVisible();
      const visual=await page.evaluate(()=>{
        const h=document.querySelector<HTMLElement>(".sim-wrap h1")!;
        const etf=document.querySelector<HTMLElement>('[data-testid="simulation-etf-details"] summary')!;
        return {viewport:[innerWidth,innerHeight],titleColor:getComputedStyle(h).color,titleFont:getComputedStyle(h).fontFamily,etfHeight:etf.getBoundingClientRect().height,etfFits:etf.scrollWidth<=etf.clientWidth+1,scrollWidth:document.documentElement.scrollWidth};
      });
      expect(visual.viewport).toEqual([390,844]);
      expect(visual.titleColor).toBe("rgb(21, 28, 35)");
      expect(visual.etfFits).toBe(true);
      expect(visual.etfHeight).toBeGreaterThanOrEqual(48);
      expect(await getValues()).toEqual(metrics.values);
      await shell.evaluate(el=>{el.scrollTop=0;});
      await snap("simulation-"+choice+"-collapsed");
      await shell.evaluate(el=>{el.scrollTop=el.scrollHeight;});
      await snap("simulation-"+choice+"-collapsed-bottom");
      for(const id of ids){
        const detail=page.getByTestId(id);
        await detail.locator("summary").first().click();
        await expect(detail).toHaveAttribute("open","");
      }
      // All five actual sections are expanded simultaneously. Include the
      // existing year table, estimate information and stress assumptions too.
      await page.locator(".sim-year-disclosure>summary").click();
      await page.locator(".sim-stress-detail>summary").click();
      await page.getByRole("button",{name:"Giải thích về ước tính"}).click();
      await expect(page.getByTestId("simulation-etf-allocation")).toBeVisible();
      await expect(page.getByTestId("simulation-growth-chart")).toBeVisible();
      await expect(page.getByTestId("simulation-exit-plan")).toBeVisible();
      await expect(page.getByTestId("gemini-vault-explainer")).toBeVisible();
      const input=page.locator("#sim-quick-monthly");
      await expect(input).toHaveValue("120");
      expect(await input.evaluate(el=>({color:getComputedStyle(el).color,fill:getComputedStyle(el).webkitTextFillColor}))).toEqual({color:"rgb(21, 28, 35)",fill:"rgb(21, 28, 35)"});
      await assertFits(page);
      expect(await getValues()).toEqual(metrics.values);
      await shell.evaluate(el=>{el.scrollTop=0;});
      await snap("simulation-"+choice+"-expanded");
      // Every image is a real 390x844 viewport, including the bottom of long
      // expanded sections. Capture in order so nothing is hidden by the dock.
      const dims=await shell.evaluate(el=>({max:el.scrollHeight-el.clientHeight,step:Math.max(300,el.clientHeight-160)}));
      const positions=Array.from({length:Math.ceil(dims.max/dims.step)+1},(_,i)=>Math.min(i*dims.step,dims.max));
      for(let i=0;i<positions.length;i++){
        await shell.evaluate((el,y)=>{el.scrollTop=y;},positions[i]);
        await snap("simulation-"+choice+"-expanded-"+String(i).padStart(2,"0"));
      }
      output.push({choice,...visual,expandedPages:positions.length,values:await getValues()});
      // Restore nested disclosure states so each proposal starts identically.
      await page.locator(".sim-year-disclosure>summary").click();
      await page.locator(".sim-stress-detail>summary").click();
      await page.getByRole("button",{name:"Giải thích về ước tính"}).click();
    }
    writeFileSync(testInfo.outputPath("design-choices.json"),JSON.stringify(output,null,2));
    console.log("SIMULATION_DESIGN_CHOICES "+JSON.stringify(output));
  }
});
