import assert from "node:assert/strict";
import test from "node:test";
import { createHolidayLookup } from "../src/features/calendar/holidays.ts";
import { emptyData } from "../src/features/workspace/data.ts";
import { parseDocument } from "../src/services/workspace-validation.ts";

test("ships gazette holidays for fixed, lunar, substitute and temporary dates in Korea",async ()=>{
  const holidaysFor = createHolidayLookup(async ()=>{throw new Error("offline");});
  const y2026 = await holidaysFor("2026");
  assert.deepEqual(y2026?.["2026-01-01"],["1월 1일"]);
  assert.deepEqual(y2026?.["2026-02-17"],["설날"]);
  assert.deepEqual(y2026?.["2026-05-24"],["부처님 오신 날"]);
  assert.deepEqual(y2026?.["2026-09-25"],["추석"]);
  assert.deepEqual(y2026?.["2026-08-17"],["대체공휴일(광복절)"]);
  assert.equal(y2026?.["2026-08-16"],undefined);
  const y2025 = await holidaysFor("2025");
  assert.deepEqual(y2025?.["2025-01-27"],["임시공휴일"]);
  assert.deepEqual(y2025?.["2025-05-05"],["어린이날","부처님 오신 날"]);
  assert.deepEqual((await holidaysFor("2027"))?.["2027-02-07"],["설날"]);
  assert.equal(await holidaysFor("2100"),null);
});

test("caches refreshes by year, coalesces requests and preserves the last valid data",async ()=>{
  let timestamp=0, calls=0;
  const holidaysFor = createHolidayLookup(async year=>{
    calls++;
    if (timestamp>=24*60*60*1000) return {"2026-11-31":["잘못된 날짜"]};
    return {[year+"-01-01"]:["새해"], [year+"-01-02"]:["임시공휴일"]};
  },()=>timestamp);
  const [a,b] = await Promise.all([holidaysFor("2026"),holidaysFor("2026")]);
  assert.deepEqual(a,b);
  assert.equal(calls,1);
  await holidaysFor("2027");
  assert.equal(calls,2);
  assert.equal(await holidaysFor("../bad"),null);
  assert.equal(calls,2);
  timestamp=24*60*60*1000;
  assert.deepEqual(await holidaysFor("2026"),a);
  assert.equal(calls,3);
  assert.deepEqual(await holidaysFor("2026"),a);
  assert.equal(calls,3);
});

test("calendar preference defaults to enabled and validates boolean writes",()=>{
  assert.equal(emptyData.calendar.showHolidays,true);
  assert.ok(parseDocument("calendar",{showHolidays:false}).success);
  assert.equal(parseDocument("calendar",{showHolidays:"false"}).success,false);
});
