import { getHolidayPreset } from "@hyunbinseo/holidays-kr";
import { validDate } from "../utilities/model.ts";

export type Holidays = Record<string,string[]>;
export const holidayYearPattern = /^(?:19|20|21)\d{2}$/;
const updateInterval = 24 * 60 * 60 * 1000;
const retryInterval = 30 * 60 * 1000;

function validatedHolidays(value:unknown,year:string):Holidays {
  if (!value || typeof value!=="object" || Array.isArray(value)) throw new Error("Invalid holiday data");
  const entries = Object.entries(value);
  if (!entries.length || entries.length>366 || entries.some(([date,names])=>
    !date.startsWith(year+"-") || !validDate(date) || !Array.isArray(names) || !names.length || names.length>10 ||
    names.some(name=>typeof name!=="string" || !name.trim() || name.length>80)
  )) throw new Error("Invalid holiday dates or names");
  return Object.fromEntries(entries.map(([date,names])=>[date,[...new Set((names as string[]).map(name=>name.trim()))]]));
}

async function remoteHolidays(year:string):Promise<unknown> {
  const response = await fetch("https://raw.githubusercontent.com/hyunbinseo/holidays-kr/main/public/"+year+".json",{
    cache:"no-store",signal:AbortSignal.timeout(3000),redirect:"error",
  });
  if (!response.ok) throw new Error("Holiday data unavailable");
  return response.json();
}

export function createHolidayLookup(refresh=remoteHolidays,now=Date.now) {
  const cache = new Map<string,{data:Holidays|null;until:number}>();
  const pending = new Map<string,Promise<Holidays|null>>();
  async function load(year:string,previous:Holidays|null) {
    let data:Holidays|null;
    let duration = updateInterval;
    try {
      data = validatedHolidays(await refresh(year),year);
    } catch {
      duration = retryInterval;
      data = previous;
      if (!data) {
        try { data = validatedHolidays(await getHolidayPreset(year),year); }
        catch { data = null; }
      }
    }
    cache.set(year,{data,until:now()+duration});
    return data;
  }

  return async function holidaysFor(year:string) {
    if (!holidayYearPattern.test(year)) return null;
    const stored = cache.get(year);
    if (stored && now()<stored.until) return stored.data;
    const inFlight = pending.get(year);
    if (inFlight) return inFlight;
    const loading = load(year,stored?.data ?? null).finally(()=>pending.delete(year));
    pending.set(year,loading);
    return loading;
  };
}

export const holidaysFor = createHolidayLookup();
