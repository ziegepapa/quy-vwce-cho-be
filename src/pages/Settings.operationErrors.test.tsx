// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppSettings } from "../lib/types";
import { APP_RELEASE_VERSION } from "../lib/appVersion";
import { LOCALE_KEY, LocaleProvider } from "../lib/locale";

const dbMocks = vi.hoisted(() => ({
  clearAllData: vi.fn(),
  countLocalData: vi.fn(),
  db: {
    appMetadata: { get: vi.fn() },
    annualChecklists: { put: vi.fn() },
  },
  exportBackup: vi.fn(),
  getOrCreateChecklist: vi.fn(),
  getSettings: vi.fn(),
  importBackup: vi.fn(),
  listTransactions: vi.fn(),
  saveSettings: vi.fn(),
}));
const syncMocks = vi.hoisted(() => ({
  getSyncMeta: vi.fn(),
  listDeadOutbox: vi.fn(),
  pushOutbox: vi.fn(),
  reviveDeadOutbox: vi.fn(),
}));
const authMocks = vi.hoisted(() => ({
  user: null as { id: string; email: string; last_sign_in_at?: string } | null,
  ready: false,
  mfaReady: false,
  resetPassword: vi.fn(),
  startMfaEnrollment: vi.fn(),
  verifyMfaEnrollment: vi.fn(),
}));

vi.mock("../lib/db", () => dbMocks);
vi.mock("../lib/sync/engine", () => syncMocks);
vi.mock("../lib/auth", () => ({
  useAuth: () => ({ user: authMocks.user, ready: authMocks.ready, mfaReady: authMocks.mfaReady, mfaEnrolled: false, resetPassword: authMocks.resetPassword, startMfaEnrollment: authMocks.startMfaEnrollment, verifyMfaEnrollment: authMocks.verifyMfaEnrollment }),
}));
vi.mock("../lib/recoveryReadOnly", () => ({
  useRecoveryReadOnly: () => ({ readOnly: false, showBlocked: vi.fn() }),
}));
vi.mock("../lib/theme", () => ({
  THEME_OPTIONS: [{ value: "light", label: "Sáng" }, { value: "dark", label: "Tối" }, { value: "premium", label: "Aurora" }],
  persistTheme: vi.fn(),
  readTheme: () => "system",
}));
vi.mock("../components/SettingsPricePanel", () => ({ default: () => null }));
vi.mock("../components/SyncConflictSection", () => ({ default: () => null }));

import SettingsPage from "./Settings";

function loadedSettings(): AppSettings {
  return {
    planName: "Quỹ VWCE",
    childName: "Bé",
    accountType: "parent",
    trackInAppCash: false,
    inflationRate: 0.02,
    bufferPct: 0.1,
    vwceReturn: 0.06,
    safeReturn: 0.025,
    endMode: "hard",
    endDate: "2042-12-31",
    contributionY2: 300,
    planTarget: { targetUseDate: "2036-12-31", needFullAmount: false, partialNeedEuro: 50000 },
  } as unknown as AppSettings;
}

function renderSettings(path = "/settings") {
  return render(
    createElement(
      MemoryRouter,
      { initialEntries: [path] },
      createElement(SettingsPage, { onReload: vi.fn() }),
    ),
  );
}

function renderGermanSettings(path = "/settings") {
  window.localStorage.setItem(LOCALE_KEY, "de");
  return render(
    createElement(
      MemoryRouter,
      { initialEntries: [path] },
      createElement(LocaleProvider, null, createElement(SettingsPage, { onReload: vi.fn() })),
    ),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authMocks.user = null;
  authMocks.ready = false;
  authMocks.mfaReady = false;
  dbMocks.getSettings.mockResolvedValue(loadedSettings());
  dbMocks.countLocalData.mockResolvedValue({ settings: 1, goals: 0, transactions: 0, annualChecklists: 0, monthlySnapshots: 0, quotes: 0 });
  dbMocks.db.appMetadata.get.mockResolvedValue({ lastBackupAt: "" });
  dbMocks.getOrCreateChecklist.mockResolvedValue({
    year: new Date().getFullYear(),
    items: [{ key: "review", label: "Kiểm tra hồ sơ", done: false }],
    updatedAt: new Date().toISOString(),
  });
  dbMocks.db.annualChecklists.put.mockResolvedValue(undefined);
  dbMocks.exportBackup.mockResolvedValue({
    exportedAt: "2026-08-14T06:00:00Z",
    schemaVersion: 3,
  });
  dbMocks.importBackup.mockResolvedValue(undefined);
  dbMocks.listTransactions.mockResolvedValue([]);
  dbMocks.saveSettings.mockResolvedValue(undefined);
  syncMocks.listDeadOutbox.mockResolvedValue([]);
  syncMocks.getSyncMeta.mockResolvedValue({ lastPulledAt: "", lastPushedAt: "" });
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:test"),
  });
  HTMLAnchorElement.prototype.click = vi.fn();
  window.alert = vi.fn();
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(LOCALE_KEY);
});

describe("German Settings and mobile Advanced hierarchy", () => {
  it("uses the CBO German hierarchy, localized preference labels and stable tabs", async () => {
    renderGermanSettings();

    expect(await screen.findByRole("heading", { name: "Einstellungen" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "PLAN" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "SICHERHEIT" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Passwort" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Wiederherstellungslink" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sprache/ })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Darstellung/ }));
    const themeDialog = await screen.findByRole("dialog", { name: "Darstellung" });
    expect(within(themeDialog).getByText("Dunkel")).toBeTruthy();
    expect(screen.queryByText("Tối")).toBeNull();
    fireEvent.click(within(themeDialog).getByRole("button", { name: "Schließen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Sichern & wiederherstellen" }));
    const transfersDialog = await screen.findByRole("dialog", { name: "Sichern & wiederherstellen" });
    dbMocks.exportBackup.mockRejectedValueOnce(new Error("EXPORT_SECRET_CANARY"));
    fireEvent.click(within(transfersDialog).getByRole("button", { name: /JSON sichern/ }));
    const germanBackupSheet = await screen.findByRole("dialog", { name: "Datensicherung" });
    fireEvent.click(germanBackupSheet.querySelector("button.settings-child-primary") as HTMLButtonElement);
    await waitFor(() => expect(dbMocks.exportBackup).toHaveBeenCalledTimes(1));
    const exportAlert = await screen.findByRole("alert");
    expect(exportAlert.textContent).toContain("JSON-Sicherung konnte nicht exportiert werden");
    expect(document.body.textContent).not.toMatch(/Không|Dữ liệu|Cài đặt|Đồng bộ|Giá/);
  });

  it("renders immediate localized feedback for successful JSON export", async () => {
    renderSettings("/settings?tab=data");
    await screen.findByRole("dialog", { name: "Đồng bộ" });
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(await screen.findByRole("button", { name: "Sao lưu & khôi phục" }));
    const transfersDialog = await screen.findByRole("dialog", { name: "Sao lưu & khôi phục" });
    fireEvent.click(within(transfersDialog).getByRole("button", { name: /Sao lưu JSON/ }));
    const vietnameseBackupSheet = await screen.findByRole("dialog", { name: "Sao lưu dữ liệu" });
    fireEvent.click(vietnameseBackupSheet.querySelector("button.settings-child-primary") as HTMLButtonElement);

    await waitFor(() => expect(dbMocks.exportBackup).toHaveBeenCalledTimes(1));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Đã tải xuống bản sao JSON.");
  });

  it("sends a password link only after explicit confirmation and never renders token material", async () => {
    authMocks.user = { id: "security-test", email: "security-test@example.invalid", last_sign_in_at: "2026-08-22T09:00:00Z" };
    authMocks.resetPassword.mockResolvedValue({});
    renderSettings();

    fireEvent.click(await screen.findByRole("button", { name: /^Mật khẩu/ }));
    const dialog = screen.getByRole("dialog", { name: "Đổi mật khẩu" });
    expect(dialog.textContent).toContain("security-test@example.invalid");
    fireEvent.click(screen.getByRole("button", { name: "Gửi link" }));

    await waitFor(() => expect(authMocks.resetPassword).toHaveBeenCalledWith("security-test@example.invalid"));
    expect(screen.getByText("Đã gửi link mật khẩu.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/access_token|refresh_token|code=/i);
  });

  it("keeps password-link provider failures localized and retryable", async () => {
    authMocks.user = { id: "security-error", email: "security-error@example.invalid" };
    authMocks.resetPassword.mockResolvedValue({ error: "PROVIDER_SECRET_CANARY" });
    renderSettings();

    fireEvent.click(await screen.findByRole("button", { name: /^Mật khẩu/ }));
    fireEvent.click(screen.getByRole("button", { name: "Gửi link" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Không gửi được link mật khẩu. Vui lòng thử lại.");
    expect(document.body.textContent).not.toContain("PROVIDER_SECRET_CANARY");
  });

  it("keeps malformed and unsupported German backup imports fail-closed", async () => {
    renderGermanSettings("/settings?tab=data");
    await screen.findByRole("dialog", { name: "Synchronisierung" });
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Sichern & wiederherstellen" }));
    await screen.findByRole("dialog", { name: "Sichern & wiederherstellen" });
    const restoreBtn = await screen.findByText("Daten wiederherstellen");
    fireEvent.click(restoreBtn.closest("button") as HTMLButtonElement);
    await screen.findByRole("dialog", { name: "Daten wiederherstellen" });

    const malformed = new File(["not-json"], "kaputt.json", { type: "application/json" });
    Object.defineProperty(malformed, "text", { value: () => Promise.resolve("not-json") });
    const labelEl = await screen.findByText("Sicherung importieren");
    const fileInput = labelEl.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    fireEvent.change(fileInput, { target: { files: [malformed] } });
    fireEvent.click(await screen.findByRole("button", { name: "Import bestätigen" }));
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Ungültige JSON-Datei."));
    expect(dbMocks.importBackup).not.toHaveBeenCalled();

    // doImport đóng dialog restore -> mở lại qua transfers sheet
    fireEvent.click(await screen.findByRole("button", { name: "Sichern & wiederherstellen" }));
    await screen.findByRole("dialog", { name: "Sichern & wiederherstellen" });
    const restoreBtn2 = await screen.findByText("Daten wiederherstellen");
    fireEvent.click(restoreBtn2.closest("button") as HTMLButtonElement);
    await screen.findByRole("dialog", { name: "Daten wiederherstellen" });

    const unsupportedJson = JSON.stringify({ schemaVersion: 999, exportedAt: "2026-08-14T06:00:00Z" });
    const unsupported = new File([unsupportedJson], "alt.json", { type: "application/json" });
    Object.defineProperty(unsupported, "text", { value: () => Promise.resolve(unsupportedJson) });
    const labelEl2 = await screen.findByText("Sicherung importieren");
    const input2 = labelEl2.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input2).toBeTruthy();
    fireEvent.change(input2, { target: { files: [unsupported] } });
    fireEvent.click(await screen.findByRole("button", { name: "Import bestätigen" }));
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Diese Sicherungsversion wird nicht unterstützt."));
    expect(dbMocks.exportBackup).not.toHaveBeenCalled();
    expect(dbMocks.importBackup).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/Không|Dữ liệu|Cài đặt|Đồng bộ|Giá/);
  });

  it("aborts German import when the mandatory pre-import backup cannot be created", async () => {
    dbMocks.exportBackup.mockRejectedValueOnce(new Error("PREBACKUP_SECRET_CANARY"));
    const { container } = renderGermanSettings("/settings?tab=data");
    await screen.findByRole("dialog", { name: "Synchronisierung" });
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Sichern & wiederherstellen" }));
    await screen.findByRole("dialog", { name: "Sichern & wiederherstellen" });
    const restoreBtn = await screen.findByText("Daten wiederherstellen");
    fireEvent.click(restoreBtn.closest("button") as HTMLButtonElement);
    await screen.findByRole("dialog", { name: "Daten wiederherstellen" });
    const input = screen.getByRole("dialog", { name: "Daten wiederherstellen" }).querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    const validJson = JSON.stringify({ schemaVersion: 3, exportedAt: "2026-08-14T06:00:00Z" });
    const backup = new File([validJson], "backup.json", { type: "application/json" });
    Object.defineProperty(backup, "text", { value: () => Promise.resolve(validJson) });
    fireEvent.change(input, { target: { files: [backup] } });
    fireEvent.click(await screen.findByRole("button", { name: "Import bestätigen" }));

    await waitFor(() => expect(window.alert).toHaveBeenCalledWith(
      "Sicherung vor dem Import konnte nicht erstellt werden. Ihre Daten wurden nicht verändert.",
    ));
    expect(dbMocks.importBackup).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain("PREBACKUP_SECRET_CANARY");
  });

  it("uses one accessible child sheet, locks the actual dock and restores it on Escape", async () => {
    const dock = document.createElement("nav");
    dock.className = "bottom-dock";
    document.body.append(dock);
    renderSettings();

    fireEvent.click(await screen.findByRole("button", { name: /^Mật khẩu/ }));
    expect(screen.getByRole("dialog", { name: "Đổi mật khẩu" })).toBeTruthy();
    expect(dock.classList.contains("is-hidden")).toBe(true);
    expect(dock.hasAttribute("inert")).toBe(true);

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(dock.classList.contains("is-hidden")).toBe(false);
    expect(dock.hasAttribute("inert")).toBe(false);
    dock.remove();
  });

  it("calls real Sync callback with loading and success feedback", async () => {
    const onSyncNow = vi.fn().mockResolvedValue({ tone: "success", message: "Đã đồng bộ" });
    render(createElement(MemoryRouter, { initialEntries: ["/settings?tab=data"] }, createElement(SettingsPage, { onReload: vi.fn(), onSyncNow })));
    const button = await screen.findByRole("button", { name: /Đồng bộ ngay/ });
    fireEvent.click(button);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect((await screen.findAllByText("Đã đồng bộ")).length).toBeGreaterThan(0);
    expect(onSyncNow).toHaveBeenCalledTimes(1);
  });

  it("starts MFA from the stable General tab through its child view", async () => {
    authMocks.startMfaEnrollment.mockResolvedValue({ error: "MFA_FAIL" });
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: /Xác thực 2 lớp/ }));
    const mfaDialog = await screen.findByRole("dialog", { name: "MFA / TOTP" });
    expect(mfaDialog).toBeTruthy();
    fireEvent.click(mfaDialog.querySelector("button.settings-child-primary") as HTMLButtonElement);
    await waitFor(() => expect(authMocks.startMfaEnrollment).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("opens MFA from the signed-in Vault priority without starting enrollment", async () => {
    authMocks.user = { id: "synthetic-status", email: "status@example.invalid" };
    authMocks.ready = true;
    authMocks.mfaReady = true;
    renderSettings();
    const priority = await screen.findByTestId("settings-status-priority");
    expect(priority.textContent).toContain("Thiết lập bảo vệ tài khoản");
    fireEvent.click(priority);
    const dialog = await screen.findByRole("dialog", { name: "MFA / TOTP" });
    expect(dialog.querySelector("button.settings-child-primary")).toBeTruthy();
    expect(authMocks.startMfaEnrollment).not.toHaveBeenCalled();
  });

  it("opens the durable Data tab for the legacy tab=data deep link used by Sync conflict navigation", async () => {
    renderGermanSettings("/settings?tab=data");
    const syncDialog = await screen.findByRole("dialog", { name: "Synchronisierung" });
    expect(syncDialog).toBeTruthy();
  });
});

describe("Settings operation errors", () => {
  it("keeps the draft and retries a failed autosave without exposing the exception", async () => {
    dbMocks.saveSettings
      .mockRejectedValueOnce(new Error("SETTINGS_SECRET_CANARY"))
      .mockResolvedValueOnce(undefined);
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Kế hoạch từng năm" }));
    const input = await screen.findByLabelText("Năm / ngày cần tiền") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "2043-12-31" } });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Không lưu được Cài đặt");
    expect(screen.queryByText("SETTINGS_SECRET_CANARY")).toBeNull();
    expect(input.value).toBe("2043-12-31");

    fireEvent.click(screen.getByRole("button", { name: "Thử lưu lại" }));

    await waitFor(() => expect(dbMocks.saveSettings).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(input.value).toBe("2043-12-31");
  });


  it("reports JSON export failure without changing data", async () => {
    dbMocks.exportBackup.mockRejectedValueOnce(new Error("EXPORT_SECRET_CANARY"));
    renderSettings("/settings?tab=data");
    await screen.findByRole("dialog", { name: "Đồng bộ" });
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Sao lưu & khôi phục" }));
    const transfersDialogVi = await screen.findByRole("dialog", { name: "Sao lưu & khôi phục" });
    fireEvent.click(within(transfersDialogVi).getByRole("button", { name: /Sao lưu JSON/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Xuất JSON/ }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Không xuất được bản sao lưu JSON");
    expect(screen.queryByText("EXPORT_SECRET_CANARY")).toBeNull();
  });

  it("aborts import when the mandatory pre-import backup cannot be created", async () => {
    dbMocks.exportBackup.mockRejectedValueOnce(new Error("PREBACKUP_SECRET_CANARY"));
    renderSettings("/settings?tab=data");
    await screen.findByRole("dialog", { name: "Đồng bộ" });
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Sao lưu & khôi phục" }));
    const transfersDialogVi2 = await screen.findByRole("dialog", { name: "Sao lưu & khôi phục" });
    fireEvent.click(within(transfersDialogVi2).getByRole("button", { name: /Khôi phục dữ liệu/ }));
    await screen.findByText("Nhập sao lưu");
    const input = screen.getByRole("dialog", { name: "Khôi phục dữ liệu" }).querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    const file = new File([JSON.stringify({ schemaVersion: 3, exportedAt: "2026-08-14T06:00:00Z" })], "backup.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: () => Promise.resolve(JSON.stringify({ schemaVersion: 3, exportedAt: "2026-08-14T06:00:00Z" })) });
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByText(/Thay dữ liệu bằng file backup\.json\?/);

    fireEvent.click(screen.getByRole("button", { name: "Xác nhận nhập" }));

    await waitFor(() => expect(window.alert).toHaveBeenCalledWith(
      "Không tạo được bản sao lưu trước khi nhập. Dữ liệu chưa bị thay đổi.",
    ));
    expect(dbMocks.importBackup).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain("PREBACKUP_SECRET_CANARY");
  });

  it("keeps data when deletion fails and leaves the confirmation available", async () => {
    dbMocks.clearAllData.mockRejectedValueOnce(new Error("DELETE_SECRET_CANARY"));
    renderSettings("/settings?tab=data");
    await screen.findByRole("dialog", { name: "Đồng bộ" });
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByRole("heading", { name: "DỮ LIỆU" })).toBeTruthy();
    const deleteButton = await waitFor(() => {
      const button = [...document.querySelectorAll("button")].find((candidate) => candidate.textContent?.includes("Xóa toàn bộ dữ liệu trên thiết bị"));
      expect(button).toBeTruthy();
      return button as HTMLButtonElement;
    });
    fireEvent.click(deleteButton);
    fireEvent.change(document.querySelector('input[placeholder="XOA"]') as HTMLInputElement, { target: { value: "XOA" } });

    fireEvent.click(screen.getByRole("button", { name: "Xác nhận xóa" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Không xóa được dữ liệu");
    expect(screen.queryByText("DELETE_SECRET_CANARY")).toBeNull();
    expect(screen.getByRole("button", { name: "Xác nhận xóa" })).toBeTruthy();
  });
});
