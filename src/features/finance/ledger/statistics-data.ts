import {matchesLedger,type LedgerFilters} from "./model.ts";
import {sumAmounts,type Actual} from "./flows.ts";

export type DetailItem={row:Actual;amount:number};
export type BreakdownRow={key:string;label:string;amount:number;count:number;items:DetailItem[]};
export const consumptionAmount=(row:Actual)=>row.consumption;
export const paymentAmount=(row:Actual)=>row.ledger?.role==="internal" ? 0 : row.paymentGross ?? (row.gross || row.outflow);

export function grouped(rows:Actual[],group:(row:Actual)=>[string,string],value:(row:Actual)=>number):BreakdownRow[] {
  const groups=new Map<string,{label:string;items:DetailItem[]}>();
  for (const row of rows) {
    const amount=value(row);
    if (!amount) continue;
    const [key,label]=group(row);
    const current=groups.get(key) ?? {label,items:[]};
    current.items.push({row,amount});
    groups.set(key,current);
  }
  return Array.from(groups,([key,{label,items}])=>({
    key,label,items,amount:sumAmounts(items.map(item=>item.amount)),count:items.length,
  })).sort((a,b)=>b.amount-a.amount || a.label.localeCompare(b.label,"ko"));
}

export function monthlyCalendar(month:string) {
  const [year,value]=month.split("-").map(Number);
  const first=new Date(Date.UTC(year,value-1,1)).getUTCDay();
  const days=new Date(Date.UTC(year,value,0)).getUTCDate();
  return {first,days,dates:Array.from({length:days},(_,i)=>month+"-"+String(i+1).padStart(2,"0"))};
}

export function inSpendingScope(row:Actual,scope:"all"|"fixed"|"variable",metric:"consumption"|"outflow") {
  if (scope==="all") return true;
  const fixed=metric==="consumption" ? !!row.fixedConsumption : row.fixed>0;
  return row[metric]>0 && (scope==="fixed" ? fixed : !fixed);
}

export function calendarGroups(entries:Actual[],filters:LedgerFilters,scope:"all"|"fixed"|"variable",month:string,metric:"consumption"|"outflow") {
  return grouped(entries.filter(row=>row.date.startsWith(month+"-") && inSpendingScope(row,scope,metric) &&
    matchesLedger(row,{...filters,year:month.slice(0,4),month:month.slice(5)})),row=>[row.date,row.date],row=>row[metric]);
}
