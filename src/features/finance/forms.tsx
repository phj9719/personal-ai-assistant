"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { conflictingPayments, paymentMatches } from "./account-management";
import type { Entry } from "../modules";
import {receiptMethods,reimbursementRule,reimbursementError} from "./reimbursement";
import { normalLedgerEntry } from "./ledger/model";
import { parseNumber, validDate } from "../utilities/model";
import {
  accountDetails, accountLabel, accountTextLimit, methods, modes, purposes, schedules, links, validateRule, readPeriod,
  type Account, type FinanceState, type Method, type Rule, type Payment, type Transfer, type Monthly, type Quote,
} from "./model";

function options(labels:Record<string,string>) {
  return Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>);
}

function FormDialog({title,onClose,onSubmit,children}:{title:string;onClose:()=>void;onSubmit:(data:FormData)=>void|Promise<void>;children:ReactNode}) {
  const [error,setError] = useState("");
  return <dialog className="dialog utility-dialog" ref={node=>{if (node && !node.open) node.showModal();}} onCancel={onClose} aria-labelledby="finance-dialog-title">
    <form onSubmit={async event=>{
      event.preventDefault();
      try { setError(""); await onSubmit(new FormData(event.currentTarget)); }
      catch (failure) { setError((failure as Error).message); }
    }}>
      <h2 id="finance-dialog-title">{title}</h2>
      <div className="finance-fields">{children}</div>
      {error && <p role="alert">{error}</p>}
      <div className="row-actions"><Button variant="outline" type="button" onClick={onClose}>취소</Button><Button type="submit">저장</Button></div>
    </form>
  </dialog>;
}

const field = (data:FormData,key:string)=>String(data.get(key) ?? "").trim();
const currency = (data:FormData,key:string)=>parseNumber(field(data,key),"원");
function paymentFrom(data:FormData,accounts:Account[],previous?:Payment,historical=false):Payment {
  const accountId = field(data,"accountId") || null;
  const method = field(data,"method") as Payment["method"];
  const account = accounts.find(item=>item.id===accountId);
  const unchanged = previous?.accountId===accountId && previous?.method===method;
  if (accountId && (!account || (account.archived && !unchanged) || (!paymentMatches(account,method) && !(historical && unchanged)))) {
    throw new Error("카드결제는 카드, 직접이체·자동출금은 은행 계좌를 선택해 주세요.");
  }
  return {accountId,method};
}

function PaymentFields({payment,accounts,historical=false}:{payment?:Payment;accounts:Account[];historical?:boolean}) {
  const [method,setMethod] = useState<Payment["method"]>(payment?.method ?? "transfer");
  const [id,setId] = useState(payment?.accountId ?? "");
  return <>
    <label>납부 방식<select name="method" value={method} onChange={event=>{setMethod(event.target.value as Payment["method"]);setId("");}}>{options(methods)}</select></label>
    <label>결제수단<select name="accountId" value={id} onChange={event=>setId(event.target.value)}>
      <option value="">미지정</option>
      {accounts.filter(account=>(!account.archived || account.id===id) && (paymentMatches(account,method) || (historical && account.id===id && payment?.method===method))).map(account=>
        <option value={account.id} key={account.id}>{accountLabel(account)}{account.archived ? " (보관)" : ""}</option>)}
    </select></label>
  </>;
}

export function RuleForm({rule,rules,accounts,today,onSave,onClose}:{rule?:Rule;rules:Rule[];accounts:Account[];today:string;onSave:(rule:Rule)=>void|Promise<void>;onClose:()=>void}) {
  const [purpose,setPurpose]=useState<Rule["purpose"]>(rule?.purpose ?? "consumption");
  const [amount,setAmount]=useState(String(rule?.quote.amount ?? ""));
  const [recovery,setRecovery]=useState(String(rule?.reimbursement?.amount ?? ""));
  const planned=parseNumber(amount,"원");
  const claim=parseNumber(recovery,"원");
  const [mode,setMode] = useState<Quote["mode"]>(rule?.quote.mode ?? "fixed");
  const [timing,setTiming] = useState<Rule["timing"]>(rule?.timing ?? "unspecified");
  return <FormDialog title={rule ? "고정 지출 수정" : "고정 지출 등록"} onClose={onClose} onSubmit={data=>{
    const next:Rule = {
      id:rule?.id ?? crypto.randomUUID(),title:field(data,"title"),purpose:field(data,"purpose") as Rule["purpose"],
      payment:paymentFrom(data,accounts,rule?.payment),quote:{mode,amount:currency(data,"amount"),min:mode==="variable" ? currency(data,"min") : null,max:mode==="variable" ? currency(data,"max") : null},
      timing,day:timing==="unspecified" ? null : Number(field(data,"day")),start:field(data,"start"),end:field(data,"end") || null,
      active:data.has("active"),utility:(field(data,"utility") || null) as Rule["utility"],
      ...(purpose==="reimbursement" && {reimbursement:reimbursementRule.parse({
        person:field(data,"person"),amount:claim,day:Number(field(data,"recoveryDay")) || null,
        method:field(data,"recoveryMethod"),automatic:data.has("automatic"),note:field(data,"note"),
      })}),
    };
    const error = validateRule(next,rules);
    if (error) throw new Error(error);
    return onSave(next);
  }}>
    <label>지출 이름<input name="title" defaultValue={rule?.title} maxLength={100} required/></label>
    <label>용도<select name="purpose" value={purpose} onChange={event=>setPurpose(event.target.value as Rule["purpose"])}>{options(purposes)}</select></label>
    <label>금액 유형<select name="mode" value={mode} onChange={event=>{const next=event.target.value as Quote["mode"];setMode(next);setAmount(next===rule?.quote.mode ? String(rule.quote.amount ?? "") : "");}}>{options(modes)}</select></label>
    <label>{mode==="daily" ? "하루 금액 (원)" : purpose==="reimbursement" ? "전체 예상 결제금액 (원)" : "예상 금액 (원)"}<input key={mode} name="amount" inputMode="decimal" value={amount} onChange={event=>setAmount(event.target.value)} required={mode!=="variable"}/></label>
    {mode==="variable" && <>
      <label>최소 금액 (원)<input name="min" inputMode="decimal" defaultValue={rule?.quote.min ?? ""}/></label>
      <label>최대 금액 (원)<input name="max" inputMode="decimal" defaultValue={rule?.quote.max ?? ""}/></label>
    </>}
    <label>납부일 유형<select name="timing" value={timing} onChange={event=>setTiming(event.target.value as Rule["timing"])}>{options(schedules)}</select></label>
    {timing!=="unspecified" && <label>매월 납부 예정일 (일)<input type="number" name="day" min={1} max={31} defaultValue={rule?.day ?? ""} required/></label>}
    <label>적용 시작일<input name="start" type="date" defaultValue={rule?.start ?? today} required/></label>
    <label>적용 종료일<input name="end" type="date" defaultValue={rule?.end ?? ""}/></label>
    <PaymentFields accounts={accounts} payment={rule?.payment}/>
    {purpose==="consumption" && <label>공과금 연결<select name="utility" defaultValue={rule?.utility ?? ""}><option value="">연결 안 함</option>{options(links)}</select></label>}
    <label><input type="checkbox" name="active" defaultChecked={rule?.active ?? true}/>활성화</label>
    {purpose==="reimbursement" && <>
      <label>정산 대상<input name="person" defaultValue={rule?.reimbursement?.person} maxLength={100} required/></label>
      <label>정산 예정금액 (원)<input name="recovery" type="number" min={1} value={recovery} onChange={event=>setRecovery(event.target.value)} required/></label>
      <p>예상 본인 부담금 {mode!=="daily" && planned!==null && claim!==null && planned>=claim ? (planned-claim).toLocaleString("ko-KR")+"원" : "미정"}</p>
      <label>매월 정산 예정일 (일)<input name="recoveryDay" type="number" min={1} max={31} defaultValue={rule?.reimbursement?.day ?? ""}/></label>
      <label>정산 예정 수단<select name="recoveryMethod" defaultValue={rule?.reimbursement?.method ?? "deposit"}>{options(receiptMethods)}</select></label>
      <label><input type="checkbox" name="automatic" defaultChecked={rule?.reimbursement?.automatic ?? true}/>매월 정산 내역 자동 생성</label>
      <label className="finance-memo">상세 내용 및 메모<textarea name="note" rows={3} maxLength={1000} defaultValue={rule?.reimbursement?.note}/></label>
    </>}
  </FormDialog>;
}

export function MonthlyForm({row,accounts,today,ledger=[],quoted,onSave,onClose}:{row:Monthly;accounts:Account[];today:string;ledger?:Entry[];quoted?:number|null;onSave:(row:Monthly)=>void|Promise<void>;onClose:()=>void}) {
  const [paid,setPaid] = useState(row.paidOn!==null);
  const [entryId,setEntryId] = useState(row.entryId ?? "");
  const linked = ledger.find(item=>item.id===entryId);
  return <FormDialog title={row.title+" 납부 내역"} onClose={onClose} onSubmit={data=>{
    const paidOn = paid ? field(data,"paidOn") : null;
    const paidAmount = paid ? currency(data,"paidAmount") : null;
    if (paid && (!paidOn || !validDate(paidOn) || paidAmount===null)) throw new Error("실제 납부일과 금액을 입력해 주세요.");
    const periodStart = row.quote.mode==="daily" ? field(data,"periodStart") : row.periodStart;
    const periodEnd = row.quote.mode==="daily" ? field(data,"periodEnd") : row.periodEnd;
    if (row.quote.mode==="daily" && !readPeriod(periodStart,periodEnd)) throw new Error("이자 계산 기간을 확인해 주세요. 시작일과 종료일을 포함해 최대 366일입니다.");
    const next={...row,periodStart,periodEnd,paidOn,paidAmount,entryId:paid ? entryId || null : null,payment:paymentFrom(data,accounts,row.payment,paid && row.paidOn!==null)};
    if (row.reimbursement) {
      const amount=currency(data,"reimbursementAmount");
      if (amount===null || amount<1 || !Number.isInteger(amount)) throw new Error("정산 예정금액을 양의 정수로 입력해 주세요.");
      next.reimbursement={...row.reimbursement,amount,note:field(data,"note")};
      const error=reimbursementError(next);
      if (error) throw new Error(error);
    }
    return onSave(next);
  }}>
    {row.quote.mode==="daily" && <>
      <label>이자 계산 시작일<input name="periodStart" type="date" defaultValue={row.periodStart} required/></label>
      <label>이자 계산 종료일<input name="periodEnd" type="date" defaultValue={row.periodEnd} required/></label>
    </>}
    <PaymentFields accounts={accounts} payment={row.payment} historical={paid && row.paidOn!==null}/>
    <label><input type="checkbox" checked={paid} onChange={event=>setPaid(event.target.checked)}/>납부 완료</label>
    {paid && <>
      {["consumption","reimbursement","movement"].includes(row.purpose) && <label>기존 가계부 거래<select value={entryId} onChange={event=>setEntryId(event.target.value)}>
        <option value="">납부 내역만 기록</option>{ledger.filter(item=>item.group==="지출" && (row.purpose==="movement" ? item.ledger?.role==="internal" : normalLedgerEntry(item))).map(item=>
          <option key={item.id} value={item.id}>{item.date} · {item.title} · {item.amount.toLocaleString("ko-KR")}원</option>)}
      </select></label>}
      <label>실제 납부일<input key={"date:"+entryId} name="paidOn" type="date" defaultValue={linked?.date ?? row.paidOn ?? today} readOnly={!!linked} required/></label>
      <label>실제 납부 금액 (원)<input key={"amount:"+entryId} name="paidAmount" inputMode="decimal" defaultValue={linked?.amount ?? row.paidAmount ?? quoted ?? ""} readOnly={!!linked} required/></label>
    </>}
    {row.reimbursement && <>
      <label>이번 달 정산 예정금액 (원)<input type="number" min={1} name="reimbursementAmount" defaultValue={row.reimbursement.amount} required/></label>
      <label className="finance-memo">상세 내용 및 메모<textarea name="note" rows={3} maxLength={1000} defaultValue={row.reimbursement.note}/></label>
    </>}
  </FormDialog>;
}

export function AccountForm({account,finance,onSave,onClose,initialKind}:{account?:Account;finance:FinanceState;initialKind?:Account["kind"];
  onSave:(account:Account,method:Method)=>Promise<boolean>;onClose:()=>void;
}) {
  const [kind,setKind] = useState<Account["kind"]>(account?.kind ?? initialKind ?? "bank");
  const conflicts = account && account.kind!==kind ? conflictingPayments(finance,{...account,kind}) : [];
  return <FormDialog title={account ? "결제수단 수정" : "결제수단 등록"} onClose={onClose} onSubmit={async data=>{
    const parsed = accountDetails.safeParse({name:field(data,"name"),institution:field(data,"institution"),kind:field(data,"kind")});
    if (!parsed.success) throw new Error("유형과 은행 또는 카드사를 확인해 주세요. 기관명과 별칭은 100자까지 입력할 수 있습니다.");
    if (conflicts.length && !data.has("confirmMethod")) throw new Error("연결된 납부 방식 변경을 확인해 주세요.");
    const method = kind==="card" ? "card" : field(data,"replacementMethod")==="debit" ? "debit" : "transfer";
    if (!await onSave({...account,...parsed.data,id:account?.id ?? crypto.randomUUID()},method)) {
      throw new Error("저장하지 못했습니다. 최신 내역을 확인한 뒤 다시 시도해 주세요.");
    }
  }}>
    <label>유형<select name="kind" value={kind} onChange={event=>setKind(event.target.value as Account["kind"])} required>
      <option value="bank">은행 계좌</option><option value="card">카드</option>
    </select></label>
    <label>은행 또는 카드사<input name="institution" defaultValue={account?.institution} maxLength={accountTextLimit} required/></label>
    <label>결제수단 별칭 (선택)<input name="name" defaultValue={account?.name} maxLength={accountTextLimit}/></label>
    {conflicts.length>0 && <div className="account-change" key={kind}>
      <p>연결된 고정 지출 설정·미납 내역 {conflicts.length}건의 납부 방식을 함께 변경합니다. 과거 납부 방식은 유지됩니다.</p>
      {kind==="bank" && <label>변경할 납부 방식<select name="replacementMethod">{options({transfer:methods.transfer,debit:methods.debit})}</select></label>}
      <label><input type="checkbox" name="confirmMethod" required/>{kind==="card" ? "연결된 납부 방식을 카드결제로 변경합니다." : "연결된 내역을 선택한 납부 방식으로 변경합니다."}</label>
    </div>}
  </FormDialog>;
}

export function TransferForm({transfer,today,accounts,onSave,onClose}:{transfer?:Transfer;today:string;accounts:Account[];onSave:(transfer:Transfer)=>void;onClose:()=>void}) {
  return <FormDialog title={transfer ? "저축·투자 수정" : "저축·투자 등록"} onClose={onClose} onSubmit={data=>{
    const title = field(data,"title"), date = field(data,"date"), amount = currency(data,"amount");
    if (!title || !validDate(date) || amount===null || amount<=0) throw new Error("이름, 날짜, 0원보다 큰 금액을 입력해 주세요.");
    onSave({id:transfer?.id ?? crypto.randomUUID(),title,date,amount,purpose:field(data,"purpose") as Transfer["purpose"],payment:paymentFrom(data,accounts,transfer?.payment,!!transfer)});
  }}>
    <label>이름<input name="title" defaultValue={transfer?.title} maxLength={100} required/></label>
    <label>용도<select name="purpose" defaultValue={transfer?.purpose}>{options({savings:purposes.savings,investment:purposes.investment})}</select></label>
    <label>거래일<input type="date" name="date" defaultValue={transfer?.date ?? today} required/></label>
    <label>금액 (원)<input name="amount" inputMode="decimal" defaultValue={transfer?.amount} required/></label>
    <PaymentFields accounts={accounts} payment={transfer?.payment} historical={!!transfer}/>
  </FormDialog>;
}
