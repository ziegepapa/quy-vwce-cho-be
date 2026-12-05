import { expect, test, type Locator, type Page } from "@playwright/test";

// Only the separate, pinned base checkout may opt into baseline assertions.
const baseline = process.env.SETTINGS_EVIDENCE_BASELINE === "1";
const cases = [
  { locale: "vi", theme: "light", width: 390, height: 844 },
  { locale: "de", theme: "dark", width: 320, height: 568 },
  { locale: "vi", theme: "premium", width: 390, height: 667 },
] as const;
test.use({ serviceWorkers: "block", isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

async function verifySearchContrast(shortcut: Locator) {
  await expect.poll(() => shortcut.evaluate(el => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--surface-sunken)";
    probe.style.color = "var(--text-primary)";
    el.appendChild(probe);
    const a = getComputedStyle(el), b = getComputedStyle(probe);
    const actual = [a.backgroundColor, a.color], expected = [b.backgroundColor, b.color];
    probe.remove();
    return { actual, expected, matches: actual.every((v, i) => v === expected[i]) };
  })).toMatchObject({ matches: true });
}

async function verifySheet(page: Page, dialog: Locator, action: Locator) {
  await expect(dialog).toBeVisible();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await expect(action).toBeInViewport({ ratio: 1 });
  await action.click({ trial: true });
  const surface = await dialog.evaluate(el => {
    const style = getComputedStyle(el);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    return { portal: el.parentElement?.parentElement === document.body, alpha: ctx.getImageData(0,0,1,1).data[3] };
  });
  expect(surface).toEqual({ portal: true, alpha: 255 });
  await expect(page.locator(".bottom-dock")).not.toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

for (const variant of cases) {
  test(`Settings child sheets · ${variant.locale} ${variant.theme} ${variant.width}x${variant.height}`, async ({ page }, info) => {
    const de = variant.locale === "de";
    await page.setViewportSize({ width: variant.width, height: variant.height });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem("vwce-locale", locale);
      localStorage.setItem("vwce-theme", theme);
    }, variant);
    await page.goto("./");
    const start = page.getByRole("button", { name: de ? "Starten" : "Bắt đầu", exact: true });
    // This suite intentionally fails if CI does not build the isolated local app.
    await expect(start).toBeVisible();
    await start.click();
    await expect(page.locator(".ovb2")).toBeVisible();
    await page.goto("./#/settings");
    await expect(page.locator("html")).toHaveAttribute("data-theme", variant.theme);
    await expect(page.locator(".set2")).toBeVisible();
    const center = page.getByTestId("settings-status-center");
    if (baseline) await expect(center).toHaveCount(0);
    else {
      await expect(center).toBeVisible();
      await expect(page.locator(".set2-hero .set2-profile")).toBeVisible();
      await expect(center.locator(".set2-status-icon")).toHaveCount(4);
      const areas = page.getByRole("navigation", { name: de ? "Einstellungsbereiche" : "Nhóm cài đặt" });
      await expect(areas).toBeVisible();
      await areas.getByRole("button", { name: de ? "Daten" : "Dữ liệu", exact: true }).click();
      await expect(page.locator('[data-settings-group="plan"]')).toBeHidden();
      await expect(page.locator('[data-settings-group="data"]')).toBeVisible();
      await expect(page.locator(".set2-hero")).toBeHidden();
      await expect(page.locator('[data-settings-group="data"] .set2-row').first()).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("settings-sheet-data-filter.png"), animations: "disabled", fullPage: true });
      await areas.getByRole("button", { name: de ? "Alle" : "Tất cả", exact: true }).click();
      await expect(page.locator('[data-settings-group="plan"]')).toBeVisible();
      const first = page.locator(".set2-plan-grid .set2-row").first();
      await expect(first).toBeInViewport({ ratio: 1 });
      await first.click({ trial: true });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
    await page.screenshot({ path: info.outputPath(baseline ? "settings-sheet-overview-before.png" : "settings-sheet-overview-after.png"), animations: "disabled", fullPage: true });
    const close = de ? "Schließen" : "Đóng";
    if (!baseline) {
      const search = page.getByRole("searchbox");
      await search.tap();
      const results = page.getByTestId("settings-search-results");
      await expect(results.getByRole("heading", { name: de ? "Schnellzugriff" : "Truy cập nhanh" })).toBeVisible();
      await expect(page.locator(".bottom-dock")).not.toBeVisible();
      if (de) await expect(search).toHaveAttribute("placeholder", "Suchen");
      const shortcut = results.getByRole("button").first();
      // Touch emulation does not guarantee a CSS hover state. Verify keyboard focus
      // on mobile and actual mouse hover separately in the desktop context.
      await page.keyboard.press("Tab");
      await shortcut.focus();
      await expect(shortcut).toBeFocused();
      await expect.poll(() => shortcut.evaluate(el => el.matches(":focus-visible"))).toBe(true);
      await verifySearchContrast(shortcut);
      await search.focus();
      await page.screenshot({ path: info.outputPath("settings-sheet-search-idle.png"), animations: "disabled" });
      await search.fill("mfa");
      await expect(results.getByRole("button", { name: de ? /Zwei-Faktor-Auth/ : /Xác thực 2 lớp/ })).toBeVisible();
      await expect(page.locator('[data-settings-group="plan"]')).toBeHidden();
      await page.screenshot({ path: info.outputPath("settings-sheet-search.png"), animations: "disabled" });
      await results.getByRole("button", { name: de ? /Zwei-Faktor-Auth/ : /Xác thực 2 lớp/ }).tap();
      const child = page.locator(".settings-child-sheet");
      await verifySheet(page, child, child.locator(".settings-child-primary"));
      await child.getByRole("button", { name: close, exact: true }).tap();
      await expect(results).toHaveCount(0);
      await expect(search).toHaveValue("");
      await expect(page.locator(".bottom-dock")).toBeVisible();
      await search.tap();
      await search.fill("noresult1234");
      await expect(results.getByText(de ? "Keine passende Einstellung" : "Không tìm thấy cài đặt", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: de ? "Suche löschen" : "Xóa tìm kiếm" }).tap();
      await expect(results.getByRole("heading", { name: de ? "Schnellzugriff" : "Truy cập nhanh" })).toBeVisible();
      await page.getByRole("button", { name: de ? "Abbrechen" : "Hủy", exact: true }).tap();
      await expect(results).toHaveCount(0);
      await expect(center).toBeVisible();
    }
    if (!baseline) {
      const account = center.getByTestId("settings-status-action-account");
      await account.tap();
      const accountDialog = page.getByRole("dialog", { name: de ? "Vault-Konto" : "Tài khoản Vault" });
      await expect(accountDialog).toBeVisible();
      await accountDialog.getByRole("button", { name: close, exact: true }).tap();
      await center.getByTestId("settings-status-action-sync").tap();
      const syncDialog = page.getByRole("dialog", { name: de ? "Synchronisierung" : "Đồng bộ" });
      await expect(syncDialog).toBeVisible();
      await syncDialog.getByRole("button", { name: close, exact: true }).tap();
      for (const id of ["mfa", "backup"]) {
        await center.getByTestId("settings-status-action-" + id).tap();
        const child = page.locator(".settings-child-sheet");
        await verifySheet(page, child, child.locator(".settings-child-primary"));
        await child.getByRole("button", { name: close, exact: true }).tap();
        await expect(child).toHaveCount(0);
      }
      await center.getByTestId("settings-status-priority").tap();
      const priorityChild = page.locator(".settings-child-sheet");
      await verifySheet(page, priorityChild, priorityChild.locator(".settings-child-primary"));
      await priorityChild.getByRole("button", { name: close, exact: true }).tap();
      await expect(priorityChild).toHaveCount(0);
      await expect(center.getByTestId("settings-status-action-account")).toBeVisible();
      await center.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("settings-sheet-status-actions.png"), animations: "disabled" });
    }
    for (const [row, title, id] of [
      [de ? "Passwort" : "Mật khẩu", de ? "Passwort ändern" : "Đổi mật khẩu", "change"],
      [de ? "Wiederherstellungslink" : "Link khôi phục", de ? "Passwort vergessen" : "Quên mật khẩu", "reset"],
      [de ? "Zwei-Faktor-Auth" : "Xác thực 2 lớp", "", "mfa"],
    ]) {
      await page.locator(".set2-row").filter({ hasText: row }).click();
      const dialog = page.locator(".settings-child-sheet");
      if (title) await expect(dialog).toHaveAccessibleName(title);
      await verifySheet(page, dialog, dialog.locator(".settings-child-primary"));
      await page.screenshot({ path: info.outputPath(`settings-sheet-${id}.png`), animations: "disabled" });
      await dialog.getByRole("button", { name: close, exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator(".bottom-dock")).toBeVisible();
    }
    const transfers = de ? "Sichern & wiederherstellen" : "Sao lưu & khôi phục";
    for (const [label, id] of [[de ? "JSON sichern" : "Sao lưu JSON", "backup"], [de ? "Daten wiederherstellen" : "Khôi phục dữ liệu", "restore"]]) {
      await page.getByRole("button", { name: transfers, exact: true }).click();
      const parent = page.getByRole("dialog", { name: transfers });
      await verifySheet(page, parent, parent.getByRole("button", { name: label }));
      await parent.getByRole("button", { name: label }).click();
      const child = page.locator(".settings-child-sheet");
      await expect(parent).toHaveCount(0);
      await verifySheet(page, child, child.locator(".settings-child-primary"));
      await page.screenshot({ path: info.outputPath(`settings-sheet-${id}.png`), animations: "disabled" });
      await child.getByRole("button", { name: close, exact: true }).click();
      await expect(child).toHaveCount(0);
      await expect(page.locator(".bottom-dock")).toBeVisible();
    }
    // No password email, TOTP enrollment, export or restore action is submitted.
  });
}


test.describe("desktop Settings overview", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });
  test("local status, groups and no horizontal overflow", async ({ page }, info) => {
    await page.addInitScript(() => { localStorage.setItem("vwce-locale", "de"); if (!localStorage.getItem("vwce-theme")) localStorage.setItem("vwce-theme", "light"); });
    await page.goto("./");
    await page.getByRole("button", { name: "Starten", exact: true }).click();
    await expect(page.locator(".ovb2")).toBeVisible();
    await page.goto("./#/settings");
    const center = page.getByTestId("settings-status-center");
    if (baseline) {
      await expect(page.locator(".set2")).toBeVisible();
      await expect(center).toHaveCount(0);
    } else {
      await expect(center).toBeVisible();
      await expect(page.getByRole("heading", { name: "ERWEITERT", exact: true })).toBeVisible();
      await expect.poll(() => page.locator(".set2-plan-grid").evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(4);
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(baseline ? "settings-sheet-desktop-before.png" : "settings-sheet-desktop-after.png"), animations: "disabled", fullPage: true });
    if (!baseline) {
      for (const theme of ["light", "dark", "premium"]) {
        await page.evaluate(value => localStorage.setItem("vwce-theme", value), theme);
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const search = page.getByRole("searchbox");
        await search.click();
        const shortcut = page.getByTestId("settings-search-results").getByRole("button").first();
        await shortcut.hover();
        await expect.poll(() => shortcut.evaluate(el => el.matches(":hover"))).toBe(true);
        await verifySearchContrast(shortcut);
        await page.screenshot({ path: info.outputPath("settings-sheet-desktop-search-" + theme + ".png"), animations: "disabled" });
      }
    }
  });
});

test("manual ETF prices from Overview and annual valuation, 390px", async ({page},info) => {
  test.skip(baseline, "new manual entry does not exist in historical baseline");
  await page.setViewportSize({width:390,height:844});
  await page.clock.setFixedTime(new Date("2026-12-05T12:00:00Z"));
  await page.addInitScript(()=>{localStorage.setItem("vwce-locale","de");localStorage.setItem("vwce-theme","light");});
  // No external market data. Synthetic rows exist only in this isolated browser.
  await page.route("**/data/quotes.json",route=>route.fulfill({status:404,body:"not published"}));
  await page.route("**/data/price-history/*.json",route=>route.fulfill({status:404,body:"not published"}));
  await page.goto("./");
  await page.getByRole("button",{name:"Starten",exact:true}).click();
  await expect(page.locator(".ovb2")).toBeVisible();
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const req=indexedDB.open("quy_vwce_cho_be");
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction(["instruments","transactions"],"readwrite");
      tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
      const stamp="2026-11-02T10:00:00Z";
      for(const [isin,ticker,price,quantity] of [["IE00BK5BQT80","VWCE",100,1],["IE000VAHT5T0","VALL",5,20]] as const){
        tx.objectStore("instruments").put({isin,ticker,name:ticker,currency:"EUR",venue:"XETRA",createdAt:stamp,updatedAt:stamp});
        tx.objectStore("transactions").put({id:"manual-test-"+ticker,date:"2026-11-02",type:ticker==="VWCE"?"buy_vwce":"buy_security",instrumentIsin:isin,amount:price*quantity,unitPrice:price,quantity,fee:0,tax:0,notes:"Synthetic test",source:"manual",createdAt:stamp,updatedAt:stamp});
      }
    };
  }));
  await page.reload();
  const entry=page.getByTestId("open-manual-prices");
  await expect(entry).toBeInViewport();
  await page.screenshot({path:info.outputPath("settings-sheet-manual-entry.png"),animations:"disabled"});
  await entry.click();
  const sheet=page.getByRole("dialog",{name:"Kurse manuell eingeben"});
  const vwce=sheet.getByTestId("manual-price-IE00BK5BQT80"),vall=sheet.getByTestId("manual-price-IE000VAHT5T0");
  await expect(sheet).toBeVisible();
  await expect(vwce.getByLabel("Manueller Kurs (EUR)")).toBeVisible();
  await expect(vall.getByLabel("Manueller Kurs (EUR)")).toBeVisible();
  await expect(vwce.getByRole("button",{name:"Speichern",exact:true})).toBeDisabled();
  await expect(vwce.getByText("Bitte einen gültigen Kurs größer als 0 eingeben.")).toBeVisible();
  await vwce.getByLabel("Manueller Kurs (EUR)").fill("171,23");
  await vwce.getByLabel("Kursdatum").fill("2026-12-04");
  await vall.getByLabel("Manueller Kurs (EUR)").fill("4,567");
  await vall.getByLabel("Kursdatum").fill("2026-12-04");
  await expect(vwce.getByRole("button",{name:"Speichern",exact:true})).toBeEnabled();
  await vwce.getByRole("button",{name:"Speichern",exact:true}).click();
  await expect(vwce.getByTestId("effective-price")).toContainText("171,23");
  await expect(vwce.getByTestId("effective-price")).toContainText("Manuell · 04.12.2026");
  // Saving one instrument must not overwrite an unfinished edit of the other.
  await expect(vall.getByLabel("Manueller Kurs (EUR)")).toHaveValue("4,567");
  await vall.getByRole("button",{name:"Speichern",exact:true}).click();
  await expect(vall.getByTestId("effective-price")).toContainText("4,567");
  await expect(vall.getByTestId("effective-price")).toContainText("Manuell · 04.12.2026");
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=390)).toBe(true);
  await sheet.locator(".p40-sheet-body").evaluate(el=>el.scrollTop=0);
  await page.screenshot({path:info.outputPath("settings-sheet-manual-saved.png"),animations:"disabled"});
  await sheet.getByRole("button",{name:"Schließen",exact:true}).click();
  await page.goto("./#/annual-report");
  await expect(page.getByRole("button",{name:"Bericht exportieren PDF"})).toBeVisible();
  const closing=page.locator(".ar-metrics div").filter({has:page.getByText("Endwert",{exact:true})}).locator("dd");
  await expect(closing).toHaveText(/262,57\s*€/);
  await page.reload();
  await expect(closing).toHaveText(/262,57\s*€/);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=390)).toBe(true);
  await closing.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("settings-sheet-manual-annual-report.png"),animations:"disabled",fullPage:true});
});
