import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";

const css = readFileSync(resolve("src/styles/demo-v10-transactions.css"), "utf8");
const dockComponent = readFileSync(resolve("src/components/BottomDock.tsx"), "utf8");
const tokens = readFileSync(resolve("src/styles/tokens.css"), "utf8");
const tx = readFileSync(resolve("src/pages/Transactions.tsx"), "utf8");
const overview = readFileSync(resolve("src/components/demo-v10/OverviewFrame.tsx"), "utf8");

describe("tx filter sheet safe-area regression", () => {
  it("renders the filter sheet above the bottom dock z-index", () => {
    expect(tokens).toMatch(/--z-dock:\s*40/);
    expect(tokens).toMatch(/--z-sheet:\s*80/);
    expect(css).toMatch(/\.tx-filter-backdrop\s*\{[^}]*z-index:\s*var\(--z-sheet/);
  });
  it("keeps footer actions sticky and reachable above the home indicator", () => {
    expect(css).toMatch(/\.tx-filter-actions\s*\{[^}]*position:\s*sticky/);
    expect(css).toMatch(/safe-area-inset-bottom/);
    expect(css).toMatch(/\.tx-filter-sheet-body\s*\{[^}]*overflow-y:\s*auto/);
    expect(tx).toMatch(/data-testid="tx-filter-actions"/);
  });
  it("makes the bottom navigation inert and visually hidden while the filter sheet is open", () => {
    expect(tx).toMatch(/tx-filter-open/);
    // Any open sheet (filter, import, or detail) hides the dock; the
    // filter sheet is one of the conditions feeding anySheetOpen.
    expect(tx).toMatch(/const anySheetOpen = filterSheetOpen \|\| pdfToolsOpen \|\| detailOpen/);
    expect(tx).toMatch(/classList\.toggle\("is-hidden", anySheetOpen\)/);
    expect(tx).toMatch(/toggleAttribute\("inert", anySheetOpen\)/);
    expect(dockComponent).toMatch(/className="pill bottom-dock"/);
    expect(css).toMatch(/html\.tx-filter-open \.bottom-dock[\s\S]*visibility:\s*hidden/);
    expect(css).toMatch(/body\.tx-filter-open\s*\{\s*overflow:\s*hidden/);
  });
  it("uses a bounded dynamic viewport sheet with a sticky safe-area footer", () => {
    expect(css).toMatch(/max-height:\s*min\(80dvh/);
    expect(css).toMatch(/\.tx-filter-actions\s*\{[\s\S]*safe-area-inset-bottom/);
  });
  it("keeps saved views inside the primary filter sheet and PDF import outside of it", () => {
    const filterMarkup = tx.slice(tx.indexOf('id="tx-filter-sheet"'), tx.indexOf('data-testid="tx-filter-actions"'));
    expect(filterMarkup).toContain("tx-saved-views-entry");
    expect(filterMarkup).not.toContain("TradeRepublicPdfImport");
    expect(tx).toMatch(/tx-saved-views-entry/);
    expect(tx).toMatch(/tx-import-tools/);
  });
});

describe("data review exact wording contract", () => {
  it("does not ask for optional notes on Overview and does not repeat price snapshots", () => {
    expect(overview).not.toMatch(/ghi chú còn thiếu|yearReviewMissingNotes/);
    expect(overview).not.toMatch(/Snapshot giá/);
    // Bản 2: footer năm chỉ còn thống kê (số giao dịch + phí) — giá gần nhất
    // đã có ở hero, không lặp lại ở đây.
    expect(overview).not.toMatch(/Giá gần nhất/);
  });
});
