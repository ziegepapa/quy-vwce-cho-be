// @vitest-environment jsdom

import { createElement, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AppSettings } from "../lib/types";
import SettingsCboWorkspace from "./SettingsCboWorkspace";

const settings = {
  planName: "VWCE Vault",
  childName: "Bé",
  accountType: "parent",
  trackInAppCash: false,
  startDate: "2026-01-01",
  endDate: "2039-10-28",
  planTarget: { targetUseDate: "2039-10-28", needFullAmount: true },
  contributionY1: 100,
  contributionY2: 120,
  vwceReturn: 0.07,
  inflationRate: 0.02,
  safeReturn: 0.02,
  bufferPct: 0.1,
} as AppSettings;

function renderSettings(locale: "vi" | "de" = "vi", overrides: Partial<ComponentProps<typeof SettingsCboWorkspace>> = {}) {
  return render(createElement(SettingsCboWorkspace, {
    activeTab: "general",
    settings,
    locale,
    theme: "premium",
    saveLabel: "Đã lưu",
    syncLabel: "Đang đồng bộ",
    syncing: false,
    lastSync: null,
    pricesPanel: null,
    dataHealthPanel: null,
    syncHealthPanel: null,
    syncConflictPanel: null,
    onPatchSettings: vi.fn(),
    onChangeTarget: vi.fn(),
    onTheme: vi.fn(),
    onLocale: vi.fn(),
    onOpenChild: vi.fn(),
    onSync: vi.fn(),
    onExportCsv: vi.fn(),
    ...overrides,
  }));
}

afterEach(() => cleanup());

describe("SettingsCboWorkspace yearly plan", () => {
  it("shows the full yearly schedule with current, safe-start and target markers", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-23T12:00:00"));
    renderSettings();

    fireEvent.click(screen.getByRole("button", { name: "Kế hoạch từng năm" }));
    const dialog = screen.getByRole("dialog");
    const table = within(dialog).getByTestId("p40-yearly-plan");
    const rows = within(table).getAllByRole("row");

    expect(within(dialog).getByText("Kế hoạch từng năm")).toBeTruthy();
    expect(rows).toHaveLength(15);
    expect(table.textContent).toContain("2026");
    expect(table.textContent).toContain("2034");
    expect(table.textContent).toContain("2039");
    expect(table.textContent).toContain("Hiện tại");
    expect(table.textContent).toContain("Mốc an toàn");
    expect(table.textContent).toContain("Mốc mục tiêu");
    expect(table.textContent).toContain("1.200");
    expect(table.textContent).not.toMatch(/\b(Mua|Bán)\b/);
    expect(screen.queryByRole("button", { name: /^(Mua|Bán)/i })).toBeNull();
  });

  it("keeps the yearly table localized in German", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-23T12:00:00"));
    renderSettings("de", { saveLabel: "Gespeichert" });

    fireEvent.click(screen.getByRole("button", { name: "Jahresplan" }));
    const dialog = screen.getByRole("dialog");
    const table = within(dialog).getByTestId("p40-yearly-plan");

    expect(within(dialog).getByText("Jahresplan")).toBeTruthy();
    expect(table.textContent).toContain("Heute");
    expect(table.textContent).toContain("Sicherheitsbeginn");
    expect(table.textContent).toContain("Zieljahr");
  });
});


describe("Settings status center", () => {
  it("does not claim synced or enabled MFA for unverified local sessions", () => {
    renderSettings("de", { accountReady: true, signedIn: false, mfaEnrolled: true, backupAt: null });
    const center = within(screen.getByTestId("settings-status-center"));
    expect(center.getByText("Nur lokal")).toBeTruthy();
    expect(center.getByText("Nicht geprüft")).toBeTruthy();
    expect(center.getByText("Keine Cloud-Sitzung")).toBeTruthy();
    expect(center.getByText("Kein Export vermerkt")).toBeTruthy();
    const centerElement = screen.getByTestId("settings-status-center");
    expect(centerElement.closest(".set2-hero")?.querySelector(".set2-profile")).toBeTruthy();
    expect(centerElement.querySelectorAll('[data-tone="positive"]')).toHaveLength(0);
    expect(centerElement.querySelectorAll(".set2-status-icon")).toHaveLength(4);
    expect(center.queryByText("Kontoschutz einrichten")).toBeNull();
  });
  it("prioritizes actual conflicts over MFA and backup and opens the existing sync sheet", () => {
    renderSettings("vi", { accountReady: true, signedIn: true, mfaReady: true, online: true, mfaEnrolled: false, syncState: "conflict", syncLabel: "1 xung đột dữ liệu", backupAt: null });
    const center = within(screen.getByTestId("settings-status-center"));
    fireEvent.click(center.getByRole("button", { name: /Kiểm tra đồng bộ/ }));
    expect(screen.getByRole("dialog", { name: "Đồng bộ" })).toBeTruthy();
  });
  it("shows recorded backup and never suggests mutation while read-only", () => {
    renderSettings("de", { accountReady: true, signedIn: true, mfaReady: true, online: true, mfaEnrolled: false, syncState: "pending", backupAt: "2026-08-23T12:00:00Z", readOnly: true });
    const center = within(screen.getByTestId("settings-status-center"));
    expect(center.getByText(/Nur Lesen/)).toBeTruthy();
    expect(center.queryByRole("button")).toBeNull();
    expect(center.queryByText("Kein Export vermerkt")).toBeNull();
  });
});

describe("Settings control hub navigation", () => {
  it("filters real action groups and restores all without changing settings", () => {
    const onPatchSettings = vi.fn();
    renderSettings("de", { onPatchSettings });
    const nav = within(screen.getByRole("navigation", { name: "Einstellungsbereiche" }));
    fireEvent.click(nav.getByRole("button", { name: "Daten" }));
    expect(nav.getByRole("button", { name: "Daten" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: "DATEN" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "PLAN" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sichern & wiederherstellen" })).toBeTruthy();
    fireEvent.click(nav.getByRole("button", { name: "Alle" }));
    expect(screen.getByRole("heading", { name: "PLAN" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "ERWEITERT" })).toBeTruthy();
    expect(onPatchSettings).not.toHaveBeenCalled();
  });
});

describe("Actionable Vault status tiles", () => {
  it("opens account and sync details and routes security and backup to the existing child views", () => {
    const onOpenChild = vi.fn();
    renderSettings("vi", { accountReady: true, signedIn: true, mfaReady: true, online: true, mfaEnrolled: false, syncState: "synced", syncSummaryLabel: "Đã đồng bộ", backupAt: null, onOpenChild });
    fireEvent.click(screen.getByTestId("settings-status-action-account"));
    expect(screen.getByRole("dialog", { name: "Tài khoản Vault" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Đóng" }));
    fireEvent.click(screen.getByTestId("settings-status-action-sync"));
    expect(screen.getByRole("dialog", { name: "Đồng bộ" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Đóng" }));
    fireEvent.click(screen.getByTestId("settings-status-action-mfa"));
    fireEvent.click(screen.getByTestId("settings-status-action-backup"));
    fireEvent.click(screen.getByTestId("settings-status-priority"));
    expect(onOpenChild.mock.calls).toEqual([["mfa"], ["backup"], ["mfa"]]);
  });
});

describe("Settings workspace search", () => {
  it("finds Vietnamese without accents and opens only the selected action", () => {
    const onPatchSettings = vi.fn(), onOpenChild = vi.fn();
    renderSettings("vi", { onPatchSettings, onOpenChild });
    const search = screen.getByRole("searchbox", { name: "Tìm cài đặt" });
    fireEvent.focus(search);
    expect(within(screen.getByTestId("settings-search-results")).getByRole("heading", { name: "Truy cập nhanh" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "bao mat" } });
    const results = within(screen.getByTestId("settings-search-results"));
    expect(results.getByText("Xác thực 2 lớp")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "KẾ HOẠCH" })).toBeNull();
    fireEvent.click(results.getByRole("button", { name: /Xác thực 2 lớp/ }));
    expect(onOpenChild.mock.calls).toEqual([["mfa"]]);
    expect(onPatchSettings).not.toHaveBeenCalled();
    expect(screen.queryByTestId("settings-search-results")).toBeNull();
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: "khongco123" } });
    expect(within(screen.getByTestId("settings-search-results")).getByText(/Không tìm thấy/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xóa tìm kiếm" }));
    expect(within(screen.getByTestId("settings-search-results")).getByRole("heading", { name: "Truy cập nhanh" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hủy", exact: true }));
    expect(screen.queryByTestId("settings-search-results")).toBeNull();
    expect(screen.getByTestId("settings-status-center")).toBeTruthy();
  });
  it("matches German aliases and opens the existing backup sheet", () => {
    renderSettings("de");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Datensicherung" } });
    fireEvent.click(within(screen.getByTestId("settings-search-results")).getByRole("button", { name: /Sichern & wiederherstellen/ }));
    expect(screen.getByRole("dialog", { name: "Sichern & wiederherstellen" })).toBeTruthy();
  });
  it("does not expose search actions in recovery read-only mode", () => {
    renderSettings("de", { readOnly: true });
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("Focused settings search", () => {
  it("ranks exact labels first, tolerates a one-letter typo and cancels to the original group", () => {
    renderSettings("de");
    fireEvent.click(within(screen.getByRole("navigation", { name: "Einstellungsbereiche" })).getByRole("button", { name: "Daten" }));
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "Passwort" } });
    expect(within(screen.getByTestId("settings-search-results")).getAllByRole("button")[0].textContent).toMatch(/^Passwort/);
    fireEvent.change(search, { target: { value: "Passwrot" } });
    expect(within(screen.getByTestId("settings-search-results")).getByRole("button", { name: /Passwort/ })).toBeTruthy();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(screen.queryByTestId("settings-search-results")).toBeNull();
    expect(screen.getByRole("heading", { name: "DATEN" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "PLAN" })).toBeNull();
  });
});
