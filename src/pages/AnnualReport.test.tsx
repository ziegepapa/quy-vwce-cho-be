// @vitest-environment jsdom
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import copy from "../../public/data/annual-report-copy.json";
import { defaultSettings } from "../lib/defaults";
import { LocaleProvider, LOCALE_KEY } from "../lib/locale";
const db=vi.hoisted(()=>({getSettings:vi.fn(),listTransactions:vi.fn()}));
vi.mock("../lib/db",()=>db);
vi.mock("./portfolioPriceHistory",()=>({loadPriceHistories:async()=>new Map([["IE00BK5BQT80",[{date:"2026-08-03",price:100},{date:"2026-10-30",price:110}]]])}));
import AnnualReport from "./AnnualReport";
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers();localStorage.removeItem(LOCALE_KEY);});
it("moves export and the real report into a separate German screen",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>({ok:true,json:async()=>copy})));
  vi.setSystemTime(new Date("2026-10-31T12:00:00Z")); localStorage.setItem(LOCALE_KEY,"de");
  db.getSettings.mockResolvedValue(defaultSettings());db.listTransactions.mockResolvedValue([{id:"a",date:"2026-08-03",type:"buy_vwce",amount:100,quantity:1,notes:"",createdAt:"2026-08-03",updatedAt:"2026-08-03"}]);
  render(createElement(MemoryRouter,null,createElement(LocaleProvider,null,createElement(AnnualReport))));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Bericht exportieren PDF"})).toBeTruthy());
  expect(screen.getByRole("heading",{name:/^Jahresbericht$/})).toBeTruthy();
  expect(screen.getByText("Zeitraumrendite · TWR")).toBeTruthy();expect(screen.getByText("XIRR · annualisiert")).toBeTruthy();
  expect(screen.getByText("Inflationsbereinigt")).toBeTruthy();expect(screen.getByRole("heading",{name:"Jahresvergleich"})).toBeTruthy();
  expect(screen.getByRole("link",{name:/Übersicht/}).getAttribute("href")).toBe("/");
});
