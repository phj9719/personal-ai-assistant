"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {ReimbursementView} from "./reimbursement-view";
import {reimbursementSummary} from "./reimbursement";
import { LedgerView } from "./ledger/view";
import {OpeningView} from "./opening/view";
import { LedgerStatistics } from "./ledger/statistics";
import {fixedLinkError,reservedEntries} from "./ledger/flows";
import {defaultCategories} from "./ledger/model";
import type { Records } from "../modules";
import { validMonth, type UtilityState } from "../utilities/model";
import { monthlyDeletionBlock, monthlyDeletionTargets, monthlyKey, type MonthlyDeletion } from "./monthly-deletion";
import { accountUsage, changeAccount } from "./account-management";
import {MonthlyPicker} from "./monthly-picker";
import { AccountForm, MonthlyForm, RuleForm, TransferForm } from "./forms";
import {
  accountKinds, accountLabel, monthlyGenerationCandidates, estimateTotals, expected, financeStatistics, invoice, links,
  methods, modes, outstanding, purposes, type Account, type FinanceState, type Monthly, type Payment, type Rule, type Transfer,
} from "./model";

import {SubscriptionsView} from "../subscriptions/view";
import {forecasts,paidWon,type Subscriptions} from "../subscriptions/model";
import {type Baseball} from "../baseball/model";
import {SettlementsView} from "../settlements/view";
import {type Settlements} from "../settlements/model";

const tabs = ["수입·지출 내역","고정 지출 관리","저축 및 투자","결제수단 관리","월별 통계","정산·대납 관리","구독 서비스 관리","기초 재무 내역"];
const currency = new Intl.NumberFormat("ko-KR",{maximumFractionDigits:2});
const money = (amount:number|null)=>amount===null ? "미확인" : currency.format(amount)+"원";
const estimate = ({amount,min,max}:ReturnType<typeof expected>)=>amount!==null ? money(amount) :
  min!==null && max!==null ? money(min)+" ~ "+money(max) : "미확인";
const estimateTotal = ({min,max,unknown}:ReturnType<typeof estimateTotals>)=>
  (min===0 && max===0 && unknown ? "" : min===max ? money(min) : money(min)+" ~ "+money(max))+
  (unknown ? (min || max ? " + " : "")+"미확인 "+unknown+"건" : "");

function paymentLabel(payment:Payment,accounts:Account[]) {
  const account = accounts.find(item=>item.id===payment.accountId);
  return methods[payment.method]+(account ? " · "+accountLabel(account) : " · 결제수단 미지정");
}

function replace<T extends {id:string}>(items:T[],next:T) {
  return items.some(item=>item.id===next.id) ? items.map(item=>item.id===next.id ? next : item) : [...items,next];
}

function StatCards({items}:{items:[string,string][]}) {
  return <div className="stats">{items.map(([label,value])=><div className="panel stat" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>;
}

function MonthlyList({rows,accounts,utilities,onEdit,onDelete,onReimbursement}:{rows:Monthly[];accounts:Account[];utilities:UtilityState;onEdit:(row:Monthly)=>void;onDelete:(row:Monthly)=>void;onReimbursement:(row:Monthly)=>void}) {
  return <>{rows.length ? <ul className="rows finance-rows">{rows.map(row=><li key={row.ruleId}>
    <div>
      <strong>{row.title}</strong>
      <p>{purposes[row.purpose]} · {row.paidOn ? "납부 완료" : "미납"} · {paymentLabel(row.payment,accounts)}</p>
      <p>예정일 {row.due ? (row.timing==="approximate" ? "약 " : "")+row.due : "미지정"} · 예상 {estimate(expected(row))}</p>
      {row.quote.mode==="daily" && <p>이자 계산 기간 {row.periodStart} ~ {row.periodEnd}</p>}
      {row.utility && <p>{links[row.utility]} 고지액 {money(invoice(row,utilities))}</p>}
      {row.paidOn && <p>실제 납부 {row.paidOn} · {money(row.paidAmount)}</p>}
      {row.reimbursement && <p>{reimbursementSummary(row)!.status} · 본인 부담 {money(reimbursementSummary(row)!.own)} · 미수 {money(reimbursementSummary(row)!.balance)}</p>}
    </div>
    <div className="row-actions">
      {row.reimbursement && <Button variant="outline" onClick={()=>onReimbursement(row)}>정산 상세</Button>}
      <Button variant="outline" onClick={()=>onEdit(row)} aria-label={row.title+" 납부 내역 수정"}>납부 내역</Button>
      <Button variant="ghost" onClick={()=>onDelete(row)} aria-label={row.title+" 월별 내역 삭제"}>삭제</Button>
    </div>
  </li>)}</ul> : <p className="empty">생성된 월별 내역이 없습니다.</p>}</>;
}

function MonthlyStatistics({month,state,records,utilities,settlements,baseball,subscriptions}:{
  month:string;state:FinanceState;records:Records;utilities:UtilityState;settlements:Settlements;baseball:Baseball;subscriptions:Subscriptions;
}) {
  const {monthly,transfers,opening}=state;
  const stats = financeStatistics(month,monthly,transfers,records.finance,utilities,settlements,baseball,subscriptions,opening,state.accounts);
  const dates = new Map<string,ReturnType<typeof expected>[]>();
  const [year,part]=month.split("-").map(Number);
  const upcoming=forecasts(subscriptions,month+"-01",month+"-"+new Date(Date.UTC(year,part,0)).getUTCDate());
  const represented=new Set(subscriptions.services.map(row=>row.ruleId).filter(Boolean));
  for (const row of upcoming.filter(row=>!row.payment || row.payment.state==="pending")) {
    if (monthly.some(fixed=>fixed.month===month && fixed.ruleId===row.service.ruleId && fixed.paidOn && upcoming.filter(item=>item.service.id===row.service.id).length===1)) continue;
    dates.set(row.due,[...(dates.get(row.due) ?? []),{amount:row.amount,min:null,max:null}]);
  }
  for (const row of monthly.filter(row=>row.month===month && row.paidOn===null && !represented.has(row.ruleId))) {
    const label = row.due ? row.due+(row.timing==="approximate" ? "경" : "") : "미지정";
    dates.set(label,[...(dates.get(label) ?? []),outstanding(row,utilities)]);
  }

  return <>
    <StatCards items={[
      ["예상 고정 지출",estimateTotal(stats.planned)],["실제 고정 지출 납부액",money(stats.paid)],
      ["남은 납부 예정액",estimateTotal(stats.remaining)],
    ]}/>
    <p className="muted finance-stat-note">예정액은 청구월, 실제 납부액은 납부일 기준입니다.</p>
      <section className="panel"><h2>결제일별 남은 예정액</h2>
        {dates.size ? <ul className="rows">{[...dates].sort(([a],[b])=>a.localeCompare(b)).map(([date,amounts])=><li key={date}><span>{date}</span><strong>{estimateTotal(estimateTotals(amounts))}</strong></li>)}</ul> : <p className="empty">남은 예정 내역이 없습니다.</p>}
      </section>
  </>;
}

type Editor = {kind:"rule";rule?:Rule} | {kind:"account";account?:Account} | {kind:"transfer";transfer?:Transfer} | {kind:"monthly";row:Monthly};
type Removal = {kind:"rule"|"account"|"transfer";id:string};

export function FinanceView({state,save,records,updateRecords,utilities,today,settlements,saveSettlements,baseball,subscriptions,saveSubscriptions,initialTab,allowedTabs,tabNames}:{initialTab?:number;allowedTabs?:number[];tabNames?:Record<number,string|undefined>;
  subscriptions:Subscriptions;saveSubscriptions:(state:Subscriptions)=>Promise<boolean>;state:FinanceState;save:(state:FinanceState,deletion?:MonthlyDeletion)=>Promise<boolean>;baseball:Baseball;settlements:Settlements;saveSettlements:(value:Settlements)=>Promise<boolean>;records:Records;updateRecords:(records:Records)=>Promise<boolean>; utilities:UtilityState; today:string;
}) {
  const [selectedTab,setTab] = useState(initialTab ?? 0);
  const available=allowedTabs ?? tabs.map((_,index)=>index);
  const tab=available.includes(selectedTab) ? selectedTab : available[0] ?? 0;
  const [month,setMonth] = useState(today.slice(0,7));
  const [editing,setEditing] = useState<Editor|null>(null);
  const [removing,setRemoving] = useState<Removal|null>(null);
  const [monthlyPicker,setMonthlyPicker] = useState<"create"|"delete"|null>(null);
  const [deletingMonthly,setDeletingMonthly] = useState(false);
  const [deletionError,setDeletionError] = useState("");
  const [removingMonthly,setRemovingMonthly] = useState<MonthlyDeletion|null>(null);
  const removedAccount = removing?.kind==="account" ? state.accounts.find(row=>row.id===removing.id) : undefined;
  const usage = removedAccount ? accountUsage(state,subscriptions,removedAccount.id,records.finance,settlements) : undefined;
  const [status,setStatus] = useState("");
  const rows = state.monthly.filter(row=>row.month===month);
  const bulkTarget:MonthlyDeletion = {mode:"unpaid",month};
  const unpaid = monthlyDeletionTargets(rows,bulkTarget);
  const selectedForRemoval = removingMonthly ? monthlyDeletionTargets(state.monthly,removingMonthly) : [];
  const single = removingMonthly?.mode==="single" ? selectedForRemoval[0] : undefined;
  const paid = !!single && single.paidOn!==null;
  const ids=removingMonthly?.mode==="single" ? undefined : removingMonthly?.ruleIds;
  const block = ids && ids.length!==selectedForRemoval.length ? "삭제 대상이 변경되었습니다. 월별 내역을 다시 확인해 주세요." :
    selectedForRemoval.map(row=>monthlyDeletionBlock(row,subscriptions)).find(Boolean) ?? "";
  const confirmRemoval=(target:MonthlyDeletion|null)=>{
    setDeletionError("");
    setRemovingMonthly(target);
  };
  const transfers = state.transfers.filter(row=>row.date.startsWith(month));
  const settledSaving = state.monthly.filter(row=>["savings","investment"].includes(row.purpose) && row.paidOn?.slice(0,7)===month);
  const close = ()=>setEditing(null);
  const reserved=reservedEntries(settlements,baseball,subscriptions,state.monthly,state.opening);
  const categories=state.categories ?? defaultCategories;
  const [focused,setFocused]=useState<string|null>(null);
  const reimbursements=<ReimbursementView rows={state.monthly} month={month} today={today} accounts={state.accounts} ledger={records.finance}
    reserved={reserved} focus={focused} save={row=>save({...state,monthly:state.monthly.map(item=>monthlyKey(item)===monthlyKey(row) ? row : item)})}/>;
  const monthlySummary=rows.map(row=>({row,summary:reimbursementSummary(row)}));
  const monthlyTotals=tab===1 ? financeStatistics(month,state.monthly,state.transfers,records.finance,utilities,settlements,baseball,subscriptions,state.opening,state.accounts) : null;


  return <>
    <div className="finance-tabs" role="tablist" aria-label="가계부">
      {tabs.map((title,index)=>available.includes(index) && <button type="button" id={"finance-tab-"+index} role="tab" aria-selected={tab===index}
        aria-controls="finance-panel" tabIndex={tab===index ? 0 : -1} key={title} onClick={()=>{setTab(index);setStatus("");}}
        onKeyDown={event=>{
          const current=available.indexOf(index);
          const keys:Record<string,number> = {ArrowLeft:available[(current+available.length-1)%available.length],ArrowRight:available[(current+1)%available.length],Home:available[0],End:available.at(-1)!};
          const next = keys[event.key];
          if (next===undefined) return;
          event.preventDefault();
          setTab(next);
          setStatus("");
          document.getElementById("finance-tab-"+next)?.focus();
        }}>{index===0 ? title : tabNames?.[index] ?? title}</button>)}
    </div>
    <section role="tabpanel" id="finance-panel" aria-labelledby={"finance-tab-"+tab}>
      {tab===0 ? <>
        <LedgerView rows={records.finance} accounts={state.accounts} categories={categories} today={today} locked={reserved}
          save={finance=>updateRecords({...records,finance})}
          saveCategories={categories=>save({...state,categories})} finance={state}
          saveAccount={(account,method)=>save(changeAccount(state,account,method))}/>
        {subscriptions.payments.some(row=>row.posted) && <section className="panel"><h2>구독에서 확정한 지출</h2><ul className="rows">{subscriptions.payments.filter(row=>row.posted)
          .sort((a,b)=>(b.paidOn ?? "").localeCompare(a.paidOn ?? "")).map(row=><li key={row.id}><span>{row.paidOn} · {subscriptions.services.find(item=>item.id===row.serviceId)?.title}</span>
            <strong>{money(paidWon(row))}</strong></li>)}</ul></section>}
        <p className="muted">이 탭에는 원본 거래금액이 표시됩니다. 본인 소비와 실제 자금 유출은 월별 통계에서 확인할 수 있습니다.</p>
      </> : tab===5 ? <><div className="finance-heading"><label>반복 대납 조회 월<input type="month" value={month} onChange={event=>{setMonth(event.target.value);setFocused(null);}}/></label></div>
        {available.includes(1) && reimbursements}<SettlementsView cases={settlements} save={saveSettlements} ledger={records.finance}
        accounts={state.accounts} today={today}/></> : tab===6 ? <SubscriptionsView data={subscriptions} save={saveSubscriptions} finance={state}
          ledger={records.finance} settlements={settlements} baseball={baseball} today={today}/> : tab===7 ?
          <OpeningView state={state} ledger={records.finance} settlements={settlements} baseball={baseball} subscriptions={subscriptions}
            utilities={utilities} today={today} save={save} onSettlements={available.includes(5) ? ()=>setTab(5) : undefined}/> : <>
        <div className="page-title finance-title">
          <h1>{tabs[tab]}</h1>
          {tab!==3 && <label>조회 월<input aria-label="조회 월" type="month" value={month} onChange={event=>setMonth(event.target.value)}/></label>}
        </div>
        {status && <p role="status" className="utility-status">{status}</p>}
        {tab===1 && monthlyTotals && <>
          <StatCards items={[
            ["전체 고정 결제 예정",estimateTotal(monthlyTotals.planned)],["실제 고정 결제",money(monthlyTotals.paid)],
            ["소비성 고정지출·본인 부담",money(monthlyTotals.fixedConsumption)],
            ["납부 완료 저축",money(monthlyTotals.fixedSavings)],["납부 완료 투자",money(monthlyTotals.fixedInvestment)],
            ["실제 대납 원금",money(monthlyTotals.recurringAdvances)],["회차별 정산 예정",money(monthlySummary.reduce((sum,{row})=>sum+(row.reimbursement?.amount ?? 0),0))],
            ["회차별 수령",money(monthlySummary.reduce((sum,{summary})=>sum+(summary?.received ?? 0),0))],
            ["회차별 미수",money(monthlySummary.reduce((sum,{summary})=>sum+(summary?.balance ?? 0),0))],
          ]}/>
          <section className="panel">
            <div className="finance-heading"><h2>월별 예정·납부 내역</h2><div className="row-actions">
              <Button disabled={!validMonth(month)} onClick={()=>setMonthlyPicker("create")}>이 달 예정 내역 생성</Button>
              <Button variant="outline" disabled={!unpaid.length} onClick={()=>setMonthlyPicker("delete")}>예정 내역 선택 삭제</Button>
              <Button variant="outline" disabled={!unpaid.length} onClick={()=>confirmRemoval({...bulkTarget,ruleIds:unpaid.map(row=>row.ruleId)})}>이달 예정 내역 삭제</Button>
            </div></div>
            <MonthlyList rows={rows} accounts={state.accounts} utilities={utilities} onEdit={row=>setEditing({kind:"monthly",row})}
              onReimbursement={row=>{setFocused(monthlyKey(row));if (available.includes(5)) setTab(5);}}
              onDelete={row=>confirmRemoval({mode:"single",month:row.month,ruleId:row.ruleId})}/>
          </section>
          {focused && reimbursements}
          <section className="panel">
            <div className="finance-heading"><h2>반복 지출 설정</h2><Button onClick={()=>setEditing({kind:"rule"})}>고정 지출 등록</Button></div>
            <ul className="rows finance-rows">{state.rules.filter(rule=>!rule.archived).map(rule=><li key={rule.id}>
              <div><strong>{rule.title}</strong><p>{purposes[rule.purpose]} · {modes[rule.quote.mode]} · {rule.active ? "활성" : "비활성"}</p>
                <p>{rule.start} ~ {rule.end ?? "종료일 없음"} · {paymentLabel(rule.payment,state.accounts)}</p>
                {rule.utility && <p>{links[rule.utility]} 연결</p>}{subscriptions.services.some(row=>row.ruleId===rule.id) && <p>예정 내역은 구독 서비스에서 관리합니다.</p>}</div>
              <div className="row-actions"><Button variant="outline" aria-label={rule.title+" 설정 수정"} onClick={()=>setEditing({kind:"rule",rule})}>수정</Button>
                <Button variant="ghost" aria-label={rule.title+" 설정 삭제"} onClick={()=>setRemoving({kind:"rule",id:rule.id})}>삭제</Button></div>
            </li>)}</ul>
          </section>
        </>}
        {tab===2 && <section className="panel">
          <div className="finance-heading"><h2>저축·투자 이체</h2><Button onClick={()=>setEditing({kind:"transfer"})}>저축·투자 등록</Button></div>
          <p className="muted">고정 지출에서 납부한 저축·투자와 직접 등록한 이체는 전체 자금 유출에 포함됩니다.</p>
          {transfers.length || settledSaving.length ? <ul className="rows finance-rows">
            {settledSaving.map(row=><li key={row.ruleId+row.month}><div><strong>{row.title}</strong><p>{purposes[row.purpose]} · {row.paidOn} · {money(row.paidAmount)} · 고정 지출</p></div>
              <Button variant="outline" onClick={()=>setEditing({kind:"monthly",row})}>납부 내역</Button></li>)}
            {transfers.map(transfer=><li key={transfer.id}><div><strong>{transfer.title}</strong>
              <p>{purposes[transfer.purpose]} · {transfer.date} · {money(transfer.amount)}</p><p>{paymentLabel(transfer.payment,state.accounts)}</p></div>
              <div className="row-actions"><Button variant="outline" aria-label={transfer.title+" 수정"} onClick={()=>setEditing({kind:"transfer",transfer})}>수정</Button>
                <Button variant="ghost" aria-label={transfer.title+" 삭제"} onClick={()=>setRemoving({kind:"transfer",id:transfer.id})}>삭제</Button></div>
            </li>)}
          </ul> : <p className="empty">이 달의 저축·투자 이체가 없습니다.</p>}
        </section>}
        {tab===3 && <section className="panel">
          <div className="finance-heading"><h2>은행 계좌, 카드 및 현금</h2><Button onClick={()=>setEditing({kind:"account"})}>결제수단 등록</Button></div>
          <ul className="rows finance-rows">{state.accounts.filter(account=>!account.archived).map(account=>{
            const label = accountLabel(account);
            return <li key={account.id}>
              <div><strong>{label}</strong><p>{accountKinds[account.kind]}</p></div>
              <div className="row-actions"><Button variant="outline" aria-label={label+" 수정"} onClick={()=>setEditing({kind:"account",account})}>수정</Button>
                <Button variant="ghost" aria-label={label+" 삭제"} onClick={()=>setRemoving({kind:"account",id:account.id})}>삭제</Button></div>
            </li>;
          })}</ul>
        </section>}
        {tab===4 && <>
          <LedgerStatistics state={state} ledger={records.finance} settlements={settlements} baseball={baseball} subscriptions={subscriptions}
            month={month} today={today} actions={{locked:reserved,save:finance=>updateRecords({...records,finance}),
              saveAccount:(account,method)=>save(changeAccount(state,account,method))}}/>
          {validMonth(month) && <MonthlyStatistics month={month} state={state} records={records} utilities={utilities} settlements={settlements} baseball={baseball} subscriptions={subscriptions}/>}
        </>}
      </>}
    </section>
    {editing?.kind==="rule" && <RuleForm rule={editing.rule} rules={state.rules} accounts={state.accounts} today={today} onClose={close} onSave={async rule=>{
      if (await save({...state,rules:replace(state.rules,rule)})) close();
    }}/>}
    {editing?.kind==="account" && <AccountForm account={editing.account} finance={state} onClose={close} onSave={async (account,method)=>{
      const saved = await save(changeAccount(state,account,method));
      if (saved) {close();setStatus("결제수단을 저장했습니다.");}
      return saved;
    }}/>}
    {editing?.kind==="transfer" && <TransferForm transfer={editing.transfer} today={today} accounts={state.accounts} onClose={close} onSave={async transfer=>{
      if (await save({...state,transfers:replace(state.transfers,transfer)})) {setMonth(transfer.date.slice(0,7));close();}
    }}/>}
    {editing?.kind==="monthly" && <MonthlyForm row={editing.row} accounts={state.accounts} today={today} quoted={invoice(editing.row,utilities)}
      ledger={records.finance.filter(item=>!reserved.has(item.id) || item.id===editing.row.entryId)}
      onClose={close} onSave={async row=>{
      const next={...state,monthly:state.monthly.map(item=>item.ruleId===row.ruleId && item.month===row.month ? row : item)};
      const issue=fixedLinkError(next,records.finance,settlements,baseball,subscriptions);
      if (issue) throw new Error(issue);
      if (await save(next)) close();
    }}/>}
    {monthlyPicker && <MonthlyPicker key={monthlyPicker+month} month={month} mode={monthlyPicker} close={()=>setMonthlyPicker(null)}
      items={monthlyPicker==="create" ? [
        ...monthlyGenerationCandidates(state,subscriptions,month).map(row=>({row})),
        ...rows.map(row=>({row,disabledReason:row.paidOn ? "생성 완료 · 납부 완료" : "생성 완료"})),
      ] : rows.map(row=>({row,disabledReason:row.paidOn ? "납부 완료" : monthlyDeletionBlock(row,subscriptions)}))}
      describe={row=><>예상 {estimate(expected(row))} · 예정일 {row.due ? (row.timing==="approximate" ? "약 " : "")+row.due : "미지정"}
        <br/>{paymentLabel(row.payment,state.accounts)}</>}
      apply={async selected=>{
        if (monthlyPicker==="delete") {
          confirmRemoval({mode:"selected",month,ruleIds:selected.map(row=>row.ruleId)});
        } else {
          if (!await save({...state,monthly:[...state.monthly,...selected]})) return false;
          setStatus(selected.length+"건의 예정 내역을 생성했습니다.");
        }
        setMonthlyPicker(null);
        return true;
      }}/>}
    {removingMonthly && <dialog ref={node=>{if (node && !node.open) node.showModal();}} onCancel={event=>{event.preventDefault();if (!deletingMonthly) confirmRemoval(null);}} className="dialog utility-dialog" aria-labelledby="monthly-remove-title">
      <h2 id="monthly-remove-title">{removingMonthly.mode==="unpaid" ? "이달 예정 내역 삭제" : removingMonthly.mode==="selected" ? "선택한 예정 내역 삭제" : "월별 내역 삭제"}</h2>
      <form onSubmit={async event=>{
        event.preventDefault();
        if (!selectedForRemoval.length || block || deletingMonthly) return;
        const confirmPaid = new FormData(event.currentTarget).has("confirmPaid");
        if (paid && !confirmPaid) return;
        const target = removingMonthly.mode==="single" && confirmPaid ? {...removingMonthly,confirmPaid:true as const} : removingMonthly;
        const keys = new Set(selectedForRemoval.map(monthlyKey));
        setDeletingMonthly(true);
        setDeletionError("");
        try {
          if (await save({...state,monthly:state.monthly.filter(row=>!keys.has(monthlyKey(row)))},target)) {
            setStatus(selectedForRemoval.length+"건의 월별 내역을 삭제했습니다.");
            confirmRemoval(null);
          } else setDeletionError("예정 내역을 삭제하지 못했습니다. 최신 내역을 확인해 주세요.");
        } catch {
          setDeletionError("예정 내역을 삭제하지 못했습니다. 다시 시도해 주세요.");
        } finally {
          setDeletingMonthly(false);
        }
      }}>
        {!selectedForRemoval.length ? <p>삭제할 월별 내역이 없습니다.</p> : single
          ? <p>{single.month} · {single.title} 내역을 삭제할까요?</p>
          : <p>{removingMonthly.month} 미납 예정 내역 {selectedForRemoval.length}건을 삭제할까요?</p>}
        {!single && selectedForRemoval.length>0 && <ul className="rows">{selectedForRemoval.map(row=><li key={monthlyKey(row)}>{row.title}</li>)}</ul>}
        {deletionError && <p role="alert">{deletionError}</p>}
        {block ? <p role="alert" className="alert">{block}</p> : <>
          <p className="muted">원본 고정 지출 설정은 유지됩니다.</p>
          {selectedForRemoval.some(row=>row.reimbursement) && <p>연결된 반복 정산 예정액과 미수금도 제거됩니다. 연결된 원본 가계부 거래는 유지되며 일반 거래로 다시 집계됩니다.</p>}
          {single && paid && <label><input type="checkbox" name="confirmPaid" required/>삭제하면 {single.paidOn}에 기록된 {money(single.paidAmount)}이 가계부 실제 지출 집계에서 빠지는 것을 확인했습니다.</label>}
        </>}
        <div className="row-actions">
          <Button type="button" variant="outline" disabled={deletingMonthly} onClick={()=>confirmRemoval(null)}>{block ? "닫기" : "취소"}</Button>
          {!block && <Button type="submit" disabled={deletingMonthly || !selectedForRemoval.length}>삭제</Button>}
        </div>
      </form>
    </dialog>}
    {removing && <dialog ref={node=>{if (node && !node.open) node.showModal();}} onCancel={()=>setRemoving(null)} className="dialog" aria-labelledby="finance-remove-title">
      <h2 id="finance-remove-title">{removing.kind==="account" ? "결제수단 삭제" : "내역 삭제"}</h2>
      {removedAccount && usage ? <>
        <p>{accountLabel(removedAccount)}</p>
        {usage.live.length ? <>
          <p>아래 연결을 해제하거나 다른 결제수단으로 변경한 뒤 삭제할 수 있습니다.</p>
          <ul className="account-references">{usage.live.map((label,index)=><li key={index}>{label}</li>)}</ul>
        </> : usage.history ? <p>이력 {usage.history}건을 보존하기 위해 결제수단을 보관할까요? 신규 선택 목록에서 제외됩니다.</p>
          : <p>연결된 내역이 없습니다. 결제수단을 삭제할까요?</p>}
      </> : <p>{removing.kind==="transfer" ? "선택한 이체 내역을 삭제할까요?" : removing.kind==="rule" ? "이미 생성된 월별 내역과 납부 기록은 보존됩니다." : "삭제할 결제수단이 없습니다."}</p>}
      <div className="row-actions"><Button variant="outline" onClick={()=>setRemoving(null)}>{usage?.live.length ? "닫기" : "취소"}</Button>
      {(removing.kind!=="account" || (usage && !usage.live.length)) && <Button onClick={async ()=>{
        const next = removing.kind==="rule"
          ? {...state,rules:state.rules.map(item=>item.id===removing.id ? {...item,active:false,archived:true} : item)}
          : removing.kind==="account" ? {...state,accounts:usage?.history
            ? state.accounts.map(item=>item.id===removing.id ? {...item,archived:true} : item)
            : state.accounts.filter(item=>item.id!==removing.id)}
          : {...state,transfers:state.transfers.filter(item=>item.id!==removing.id)};
        if (await save(next) && removing.kind==="account") setStatus(usage?.history ? "결제수단을 보관했습니다." : "결제수단을 삭제했습니다.");
        setRemoving(null);
      }}>{usage?.history ? "보관" : "삭제"}</Button>}</div>
    </dialog>}
  </>;
}
