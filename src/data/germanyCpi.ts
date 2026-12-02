// Destatis, German national CPI (overall, unadjusted), 2020=100; snapshot 17 Nov 2026.
// Source: https://www.destatis.de/DE/Themen/Wirtschaft/Preise/Verbraucherpreisindex/Tabellen/Verbraucherpreise-12Kategorien.html
// Refresh from the same official series. Do not mix rebased indices or extrapolate.
export const CPI_SOURCE="https://www.destatis.de/DE/Themen/Wirtschaft/Preise/Verbraucherpreisindex/Tabellen/Verbraucherpreise-12Kategorien.html";
export const CPI_AS_OF="2026-11-17";
const years: Record<string,number[]> = {
  "2021":[101.0,101.6,102.1,102.4,102.6,102.9,103.4,103.5,103.8,104.3,104.5,104.7],
  "2022":[105.2,106.0,108.1,108.8,109.8,109.8,110.3,110.7,112.7,113.5,113.7,113.2],
  "2023":[114.3,115.2,116.1,116.6,116.5,116.8,117.1,117.5,117.8,117.8,117.3,117.4],
  "2024":[117.6,118.1,118.6,119.2,119.3,119.4,119.8,119.7,119.7,120.2,119.9,120.5],
  "2025":[120.3,120.8,121.2,121.7,121.8,121.8,122.2,122.3,122.6,123.0,122.7,122.7],
  "2026":[122.8,123.1,124.5,125.2,125.0,124.6,125.6,125.8,126.6,126.5]
};
export const CPI_LATEST="2026-10";
export function cpiIndex(month:string):number|undefined {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month)?years[month.slice(0,4)]?.[Number(month.slice(5))-1]:undefined;
}
export function purchasingPowerAt(value:number|null,baseMonth:string,throughMonth:string):number|null {
  const base=cpiIndex(baseMonth),end=cpiIndex(throughMonth);
  return value!==null&&Number.isFinite(value)&&base!==undefined&&end!==undefined&&baseMonth<=throughMonth?Math.round(value*base/end*100)/100:null;
}
