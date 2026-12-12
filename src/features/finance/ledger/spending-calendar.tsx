"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import {shiftMonth,validMonth} from "../../utilities/model";
import {type LedgerFilters} from "./model";
import {sumAmounts,type Actual} from "./flows";
import {calendarGroups,monthlyCalendar,type BreakdownRow} from "./statistics-data";
import {ledgerWon} from "./view";

export function SpendingCalendar({entries,filters,scope,today,selected,onDay}:{entries:Actual[];filters:LedgerFilters;
  scope:"all"|"fixed"|"variable";today:string;selected:string|null;
  onDay:(group:BreakdownRow,month:string,metric:"consumption"|"outflow")=>void;
}) {
  const thisMonth=today.slice(0,7);
  const defaultMonth=filters.year+"-"+filters.month;
  const [month,setMonth]=useState(validMonth(defaultMonth) ? defaultMonth : thisMonth);
  const [metric,setMetric]=useState<"consumption"|"outflow">("consumption");
  const {first,days,dates}=monthlyCalendar(month);
  const values=calendarGroups(entries,filters,scope,month,metric);
  const byDate=new Map(values.map(value=>[value.key,value]));
  const total=sumAmounts(values.map(value=>value.amount));
  const max=Math.max(1,...values.map(value=>value.amount));
  const move=(shift:number)=>{const value=shiftMonth(month,shift);if (validMonth(value)) setMonth(value);};
  return <section className="panel" aria-label="월간 지출 달력">
    <div className="finance-heading"><h2>월간 지출 달력</h2><div className="row-actions">
      <Button type="button" variant="outline" onClick={()=>move(-1)}>이전 달</Button>
      <Button type="button" variant="outline" onClick={()=>setMonth(thisMonth)}>이번 달</Button>
      <Button type="button" variant="outline" onClick={()=>move(1)}>다음 달</Button>
    </div></div>
    <div className="utility-filters">
      <label>달력 조회 월<input type="month" value={month} onChange={event=>{
        if (validMonth(event.target.value)) setMonth(event.target.value);
      }}/></label>
      <label>달력 집계 기준<select value={metric} onChange={event=>setMetric(event.target.value==="outflow" ? "outflow" : "consumption")}>
        <option value="consumption">본인 소비 지출</option><option value="outflow">실제 자금 출금</option>
      </select></label>
    </div>
    <p className="muted">통계의 소비 범위와 분류·결제수단 필터를 적용합니다. 미납 예정액은 제외합니다.</p>
    <p>월 합계 <strong>{ledgerWon(total)}</strong> · 일평균 <strong>{ledgerWon(total/days)}</strong> · 지출 발생 <strong>{values.length}일</strong></p>
    <div className="ledger-calendar-grid">
      {["일","월","화","수","목","금","토"].map(day=><span key={day} className="ledger-calendar-weekday">{day}</span>)}
      {Array.from({length:first},(_,index)=><span key={index} aria-hidden="true"/>)}
      {dates.map(date=>{
        const value=byDate.get(date);
        const intensity=value ? Math.max(1,Math.ceil(value.amount/max*3)) : 0;
        return <button type="button" key={date} data-intensity={intensity} aria-current={date===today ? "date" : undefined}
          aria-pressed={date===selected} aria-label={date+(value ? " · "+ledgerWon(value.amount) : "")}
          onClick={()=>onDay(value ?? {key:date,label:date,amount:0,count:0,items:[]},month,metric)}>
          <span>{Number(date.slice(8))}</span>{value && <strong>{ledgerWon(value.amount)}</strong>}
        </button>;
      })}
    </div>
  </section>;
}
