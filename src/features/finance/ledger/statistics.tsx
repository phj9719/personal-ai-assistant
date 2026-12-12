"use client";

import {useMemo,useState} from "react";
import type {Entry} from "../../modules";
import type {Settlements} from "../../settlements/model";
import type {Baseball} from "../../baseball/model";
import type {Subscriptions} from "../../subscriptions/model";
import {Cards} from "../../shared/panel";
import {Button} from "@/components/ui/button";
import {validMonth,shiftMonth} from "../../utilities/model";
import {reimbursementSummary} from "../reimbursement";
import {receivableStats} from "../../settlements/model";
import type {FinanceState} from "../model";
import {actualFlows,actualTotals,sumAmounts,type Actual} from "./flows";
import {blankFilters,categoryLabels,defaultCategories,ledgerAccount,matchesLedger,methodLabels,type LedgerFilters} from "./model";
import {LedgerFilterFields,ledgerWon} from "./view";

type Props={state:FinanceState;ledger:Entry[];settlements:Settlements;baseball:Baseball;subscriptions:Subscriptions;month:string;
  onDrilldown?:(filters:LedgerFilters)=>void};
type BreakdownRow={key:string;label:string;amount:number;count:number};
function grouped(rows:Actual[],group:(row:Actual)=>[string,string],value:(row:Actual)=>number) {
  const map=new Map<string,BreakdownRow>();
  for (const row of rows) {
    const amount=value(row);
    if (!amount) continue;
    const [key,label]=group(row);
    const current=map.get(key) ?? {key,label,amount:0,count:0};
    current.amount=sumAmounts([current.amount,amount]);current.count++;
    map.set(key,current);
  }
  return [...map.values()].sort((a,b)=>b.amount-a.amount || a.label.localeCompare(b.label,"ko"));
}
const ratios=(value:number)=>value.toLocaleString("ko-KR",{maximumFractionDigits:1})+"%";
function Breakdown({title,rows,total,onClick}:{title:string;rows:BreakdownRow[];total?:number;onClick?:(key:string)=>void}) {
  return <section className="panel"><h2>{title}</h2>{rows.length===0 && <p className="empty">표시할 거래가 없습니다.</p>}
    <ul className="ledger-breakdown">{rows.map(row=><li key={row.key}>
      <div className="finance-heading">{onClick ? <Button variant="outline" onClick={()=>onClick(row.key)}>{row.label}</Button> : <span>{row.label}</span>}
        <strong>{ledgerWon(row.amount)}</strong></div>
      {total!==undefined && total>0 && <progress aria-label={row.label+" 지출 비중"} value={row.amount} max={total}/>}
      <small>{row.count}건 · 평균 {ledgerWon(row.amount/row.count)}{total ? " · "+ratios(row.amount/total*100) : ""}</small>
    </li>)}</ul>
  </section>;
}
function monthlyDayCount(year:string,month:string) {
  return new Date(Date.UTC(Number(year),Number(month),0)).getUTCDate();
}
function reportDays(filters:LedgerFilters,rows:Actual[]) {
  const dates=rows.map(row=>row.date).sort();
  if (filters.from || filters.to || !filters.year) {
    const from=filters.from || dates[0], to=filters.to || dates.at(-1);
    return from && to && from<=to ? Math.round((Date.parse(to)-Date.parse(from))/86400000)+1 : 0;
  }
  return filters.month ? monthlyDayCount(filters.year,filters.month)
    : Math.round((Date.UTC(Number(filters.year)+1,0,1)-Date.UTC(Number(filters.year),0,1))/86400000);
}

export function LedgerStatistics(props:Props) {
  return <ScopedStatistics key={props.month} {...props}/>;
}

function ScopedStatistics({state,ledger,settlements,baseball,subscriptions,month,onDrilldown}:Props) {
  const [filters,setFilters]=useState<LedgerFilters>(()=>({...blankFilters,year:month.slice(0,4),month:month.slice(5,7)}));
  const [scope,setScope]=useState<"all"|"fixed"|"variable">("all");
  const [selected,setSelected]=useState<{key:keyof LedgerFilters;value:string}|null>(null);
  const categories=state.categories ?? defaultCategories;
  const entries=useMemo(()=>actualFlows(state.monthly,state.transfers,ledger,settlements,baseball,subscriptions,state.opening,state.accounts),[state,ledger,settlements,baseball,subscriptions]);
  const years=[...new Set([month.slice(0,4),...entries.map(row=>row.date.slice(0,4))])].filter(Boolean).sort().reverse();
  const inScope=(row:Actual)=>scope==="all" || (row.consumption>0 && (scope==="fixed" ? !!row.fixedConsumption : !row.fixedConsumption));
  const scoped=entries.filter(row=>inScope(row) && matchesLedger(row,filters));
  const end=filters.to || (filters.year ? filters.year+"-"+(filters.month || "12")+"-"+String(monthlyDayCount(filters.year,filters.month || "12")) : "");
  const byId=new Map(entries.map(row=>[row.id,row]));
  const receiptsScope=state.monthly.filter(row=>row.paidOn && matchesLedger({date:row.paidOn,group:"지출",title:row.title,
    ledger:byId.get("fixed:"+row.ruleId+":"+row.month)?.ledger},{...filters,year:"",month:"",from:"",to:""}));
  const openFixed=receiptsScope.reduce((sum,row)=>sum+(reimbursementSummary(row,end || undefined)?.balance ?? 0),0);
  const openOther=receivableStats(settlements,month,end || month+"-01").balance;
  const report=actualTotals(scoped);
  const days=reportDays(filters,scoped);
  const byCategory=grouped(scoped,row=>[row.ledger?.categoryId ?? "none",categoryLabels(row.ledger,categories)[0]],row=>row.consumption);
  const bySubcategory=grouped(scoped,row=>{
    const [parent,child]=categoryLabels(row.ledger,categories);
    return [row.ledger?.subcategoryId ?? "none",child ? parent+" · "+child : "미분류"];
  },row=>row.consumption);
  const paymentAmount=(row:Actual)=>row.ledger?.role==="internal" ? 0 : row.paymentGross ?? (row.gross || row.outflow);
  const byAccount=grouped(scoped,row=>[row.ledger?.accountId ?? (row.ledger?.method==="cash" ? "cash" : "none"),ledgerAccount(row.ledger,state.accounts)],paymentAmount);
  const consumptionByAccount=grouped(scoped,row=>[row.ledger?.accountId ?? (row.ledger?.method==="cash" ? "cash" : "none"),ledgerAccount(row.ledger,state.accounts)],row=>row.consumption);
  const byMethod=grouped(scoped,row=>[row.ledger?.method ?? "none",row.ledger?.method ? methodLabels[row.ledger.method] : "미지정"],paymentAmount);
  const places=grouped(scoped.filter(row=>row.ledger?.place),row=>[row.ledger!.place,row.ledger!.place],row=>row.consumption);
  const daily=grouped(scoped,row=>[row.date,row.date],row=>row.consumption).sort((a,b)=>a.key.localeCompare(b.key));
  const yearScope={...filters,year:filters.year,month:""};
  const trend=entries.filter(row=>inScope(row) && matchesLedger(row,yearScope));
  const byPeriod=new Map<string,Actual[]>();
  for (const row of trend) {
    const period=row.date.slice(0,7);
    const list=byPeriod.get(period) ?? [];list.push(row);byPeriod.set(period,list);
  }
  const periods=[...byPeriod].sort(([a],[b])=>a.localeCompare(b)).map(([period,rows])=>({period,totals:actualTotals(rows)}));
  const yearPeriods=years.map(year=>({period:year,totals:actualTotals(entries.filter(row=>inScope(row) && matchesLedger(row,{...filters,year,from:"",to:"",month:""})))}));
  const chosenMonth=filters.year+"-"+filters.month;
  function comparison(shift:number) {
    function move(date:string) {
      if (!date) return "";
      const period=shiftMonth(date.slice(0,7),shift);
      return period+"-"+String(Math.min(Number(date.slice(8)),monthlyDayCount(period.slice(0,4),period.slice(5)))).padStart(2,"0");
    }
    const previous=validMonth(chosenMonth) ? shiftMonth(chosenMonth,shift) : "";
    const historical={...filters,year:previous.slice(0,4),month:previous.slice(5),from:move(filters.from),to:move(filters.to)};
    const prior=entries.filter(row=>inScope(row) && matchesLedger(row,historical));
    if (!prior.length) return "비교 데이터 없음";
    const amount=actualTotals(prior).consumption;
    const delta=sumAmounts([report.consumption,-amount]);
    return (delta>0 ? "+" : "")+ledgerWon(delta)+" · "+(amount===0 ? "증감률 미집계" : ratios(delta/amount*100));
  }
  const drill=(key:keyof LedgerFilters,value:string)=>setSelected({key,value});
  const focusFilter=selected && (selected.key==="account" && selected.value==="cash"
    ? {...filters,account:"cash",method:"cash"}
    : selected.key==="from" ? {...filters,from:selected.value,to:selected.value}
    : selected.key==="month" ? {...filters,year:selected.value.slice(0,4),month:selected.value.slice(5),from:"",to:""}
    : {...filters,[selected.key]:selected.value});
  const focus=focusFilter ? entries.filter(row=>inScope(row) && matchesLedger(row,focusFilter)) : [];
  return <>
    <section className="panel" aria-label="통계 조회 조건"><h2>월별·연간 통계</h2>
      <LedgerFilterFields filters={filters} setFilters={value=>{setFilters(value);setSelected(null);}} accounts={state.accounts} categories={categories} years={years} compact/>
      <label>소비 범위<select value={scope} onChange={event=>{setScope(event.target.value as typeof scope);setSelected(null);}}>
        <option value="all">전체 소비 (고정지출 포함)</option><option value="fixed">고정 소비만</option><option value="variable">변동 소비만 (고정지출 제외)</option>
      </select></label>
    </section>
    <Cards items={[["총수입",ledgerWon(report.income)],["일반 소비 지출",ledgerWon(report.consumption)],["저축",ledgerWon(report.savings)],
      ["투자",ledgerWon(report.investment)],["실제 자금 유입",ledgerWon(report.inflow)],["실제 자금 유출",ledgerWon(report.outflow)],
      ["수입·소비 차액",ledgerWon(report.income-report.consumption)],["실제 자금 차액",ledgerWon(report.balance)],["일평균 소비",days ? ledgerWon(report.consumption/days) : "—"],
      ["정산·대납 회수금",ledgerWon(report.refunds)],["고정 소비",ledgerWon(report.fixedConsumption)],["변동 소비",ledgerWon(report.variableConsumption)],
      ["고정·변동 소비 비율",report.consumption ? ratios(report.fixedConsumption/report.consumption*100)+" / "+ratios(report.variableConsumption/report.consumption*100) : "미집계"],
      ["대납액",ledgerWon(report.advances)],["계좌·자산 간 이동",ledgerWon(report.movement)],
      ["반복 대납 미수금",ledgerWon(openFixed)],["기타 정산·대납 현재 미수금",ledgerWon(openOther)]]}/>
    <section aria-label="카드 결제 통계"><h2>카드 결제 및 금융비용</h2>
      <Cards items={[["카드 사용 승인액",ledgerWon(report.cardPurchases)],[ "일시불 구매 소비",ledgerWon(report.singleConsumption) ],[ "할부 구매 소비",ledgerWon(report.installmentConsumption) ],
        [ "일시불 실제 출금",ledgerWon(report.singleOutflow) ],[ "할부 실제 납부",ledgerWon(report.installmentOutflow) ],
        [ "미분류 카드 출금",ledgerWon(report.unallocatedCardOutflow) ],[ "실제 카드 이자·금융비용",ledgerWon(report.financialCost) ]]}/>
    </section>
    {((filters.from && filters.to) || (!filters.from && !filters.to && validMonth(chosenMonth))) && <Cards items={[["전월 대비 소비",comparison(-1)],["전년 동월 대비 소비",comparison(-12)]]}/>}
    <div className="finance-breakdown">
      <Breakdown title="대분류별 지출" rows={byCategory} total={report.consumption} onClick={value=>drill("category",value)}/>
      <Breakdown title="세부 분류별 지출" rows={bySubcategory} total={report.consumption} onClick={value=>drill("subcategory",value)}/>
      <Breakdown title="결제수단별 소비" rows={consumptionByAccount} total={report.consumption} onClick={value=>drill("account",value)}/>
      <Breakdown title="결제수단별 거래" rows={byAccount} onClick={value=>drill("account",value)}/>
      <Breakdown title="결제 방식별 거래" rows={byMethod} onClick={value=>drill("method",value)}/>
      <Breakdown title="사용처별 지출 순위" rows={places} onClick={value=>drill("place",value)}/>
      <Breakdown title="자주 이용한 사용처" rows={[...places].sort((a,b)=>b.count-a.count)} onClick={value=>drill("place",value)}/>
    </div>
    <Breakdown title="일별 지출 추이" rows={daily} total={report.consumption} onClick={value=>drill("from",value)}/>
    <Trend title="월별 수입·소비 및 고정지출 추이" periods={periods} click={value=>drill("month",value)}/>
    <Trend title="연간 수입·지출" periods={yearPeriods}/>
    <section className="panel"><h2>대분류별 월간 소비 변화</h2>
      {!byPeriod.size && <p className="empty">표시할 거래가 없습니다.</p>}
      <ul className="rows finance-rows">{[...byPeriod].sort(([a],[b])=>a.localeCompare(b)).map(([period,rows])=><li key={period}>
        <strong>{period}</strong><span>{grouped(rows,row=>[row.ledger?.categoryId ?? "none",categoryLabels(row.ledger,categories)[0]],row=>row.consumption)
          .map(row=>row.label+" "+ledgerWon(row.amount)).join(" · ") || "—"}</span>
      </li>)}</ul>
    </section>
    {selected && focusFilter && <section className="panel" aria-label="통계 관련 거래">
      <div className="finance-heading"><h2>관련 거래</h2>{onDrilldown && <Button variant="outline" onClick={()=>onDrilldown(focusFilter)}>원본 거래 목록에서 보기</Button>}</div>
      {!focus.length && <p className="empty">해당 기간에 거래가 없습니다.</p>}
      <ul className="rows">{focus.map(row=><li key={row.id}><span>{row.date} · {row.title}</span><strong>{ledgerWon(paymentAmount(row))}</strong></li>)}</ul>
    </section>}
  </>;
}

function Trend({title,periods,click}:{title:string;periods:{period:string;totals:ReturnType<typeof actualTotals>}[];click?:(period:string)=>void}) {
  const max=Math.max(1,...periods.flatMap(row=>[row.totals.income,row.totals.consumption,row.totals.paid]));
  return <section className="panel"><h2>{title}</h2>
    {!periods.length && <p className="empty">표시할 거래가 없습니다.</p>}
    <ul className="ledger-breakdown">{periods.map(({period,totals})=><li key={period}>
      {click ? <Button variant="outline" onClick={()=>click(period)}>{period}</Button> : <strong>{period}</strong>}
      <div className="ledger-trend">
        <label>수입 {ledgerWon(totals.income)}<progress max={max} value={totals.income}/></label>
        <label>소비 {ledgerWon(totals.consumption)}<progress max={max} value={totals.consumption}/></label>
        <label>고정 납부 {ledgerWon(totals.paid)}<progress max={max} value={totals.paid}/></label>
      </div>
    </li>)}</ul>
  </section>;
}
