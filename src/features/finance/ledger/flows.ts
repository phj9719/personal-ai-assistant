import {purchaseMode} from "../installments/model.ts";
import {openingReferenceError} from "../opening/model.ts";
import type {Opening} from "../opening/model.ts";
import type {Entry} from "../../modules.ts";
import {baseballExpenses,type Baseball} from "../../baseball/model.ts";
import {linkedIds,type Settlements} from "../../settlements/model.ts";
import {postedExpenses,type Subscriptions} from "../../subscriptions/model.ts";
import {accountLabel,type Account,type FinanceState,type Monthly,type Transfer} from "../model.ts";
import {normalLedgerEntry,type LedgerDetails} from "./model.ts";

type LedgerSource = Pick<Entry,"group"|"amount"|"date"|"ledger"> & Partial<Pick<Entry,"id"|"title"|"detail">>;
export type Actual = {
  id:string; date:string; title:string; detail?:string; group:string; ledger?:LedgerDetails;
  gross:number; income:number; consumption:number; savings:number; investment:number; refunds:number; outflow:number; fixed:number; paymentGross?:number; financialCost?:number; cardCash?:"single"|"installment"|"unallocated";
};
const zero={gross:0,income:0,consumption:0,savings:0,investment:0,refunds:0,outflow:0,fixed:0};
const meta = (method:LedgerDetails["method"],accountId:string|null):LedgerDetails=>
  ({method,accountId,place:"",role:"ordinary",categoryId:null,subcategoryId:null});
export const sumAmounts = (values:number[])=>values.reduce((sum,value)=>sum+Math.round(value*100),0)/100;

export function reservedEntries(settlements:Settlements,baseball:Baseball,subscriptions:Subscriptions,monthly:Monthly[]=[],opening?:Opening) {
  const ids=linkedIds(settlements);
  for (const row of [...baseball.tickets,...subscriptions.payments,...monthly,...(opening?.payments ?? [])]) if (row.entryId) ids.add(row.entryId);
  return ids;
}

export function fixedLinkError(finance:FinanceState,ledger:Entry[],settlements:Settlements,baseball:Baseball,subscriptions:Subscriptions) {
  const reserved=reservedEntries(settlements,baseball,subscriptions);
  const entries=new Map(ledger.map(row=>[row.id,row]));
  for (const row of finance.monthly) {
    if (!row.entryId) continue;
    const record=entries.get(row.entryId);
    if (!record || !normalLedgerEntry(record) || record.group!=="지출" || record.amount!==row.paidAmount ||
      record.date!==row.paidOn || row.purpose!=="consumption" || reserved.has(record.id)) {
      return "납부일과 금액이 같은 미연결 일반 지출만 고정지출 납부에 연결할 수 있습니다.";
    }
    reserved.add(record.id);
  }
  return "";
}

export function financeLinkError(finance:FinanceState,ledger:Entry[],settlements:Settlements,baseball:Baseball,subscriptions:Subscriptions,before?:FinanceState) {
  return fixedLinkError(finance,ledger,settlements,baseball,subscriptions) ||
    openingReferenceError(finance,ledger,reservedEntries(settlements,baseball,subscriptions,finance.monthly),before);
}

export function actualFlows(monthly:Monthly[],transfers:Transfer[],ledger:LedgerSource[],settlements:Settlements,baseball:Baseball,subscriptions:Subscriptions,opening?:Opening,accounts:Account[]=[]):Actual[] {
  const allocated=linkedIds(settlements);
  const byId=new Map(ledger.map(row=>[row.id,row]));
  const rows:Actual[]=[];
  const ids=new Map(accounts.map(account=>[account.id,account]));
  const names=new Map<string,Account|null>();
  for (const account of accounts) {
    const label=accountLabel(account);
    names.set(label,names.has(label) ? null : account);
  }
  const named=(name:string,method:LedgerDetails["method"])=>{
    const account=names.get(name);
    return meta(method ?? (account?.kind==="card" ? "card" : null),account?.id ?? null);
  };
  for (const row of monthly) {
    if (!row.paidOn || row.paidAmount===null) continue;
    const record=row.entryId ? byId.get(row.entryId) : undefined;
    if (record?.id) allocated.add(record.id);
    rows.push({...zero,id:"fixed:"+row.ruleId+":"+row.month,date:row.paidOn,title:record?.title ?? row.title,detail:record?.detail,group:"지출",
      ledger:record?.ledger ?? meta(row.payment.method,row.payment.accountId),
      gross:row.paidAmount,[row.purpose]:row.paidAmount,fixed:row.paidAmount,outflow:(record?.ledger?.method ?? row.payment.method)==="card" ? 0 : row.paidAmount});
  }
  for (const payment of opening?.payments ?? []) {
    const record=payment.entryId ? byId.get(payment.entryId) : undefined;
    if (record?.id) allocated.add(record.id);
    const card=payment.kind==="card" ? opening?.cards.find(row=>row.id===payment.targetId) : undefined;
    const title=payment.kind==="loan" ? opening?.loans.find(row=>row.id===payment.targetId)?.title :
      payment.kind==="installment" ? byId.get(payment.targetId)?.title : card?.title;
    const cardCash=payment.kind==="installment" || (card?.installments ?? 0)>1 ? "installment" :
      card?.installments===1 || record?.ledger?.singleDebit ? "single" : payment.kind==="card" ? "unallocated" : undefined;
    rows.push({...zero,id:"opening-payment:"+payment.id,date:payment.date,title:title ?? "이전 재무 납부",detail:payment.note,group:"지출",
      ledger:record?.ledger,gross:payment.principal+payment.interest,consumption:payment.kind==="loan" ? payment.interest : 0,
      outflow:payment.principal+payment.interest,financialCost:payment.kind==="loan" ? 0 : payment.interest,cardCash});
  }
  for (const [i,row] of ledger.entries()) {
    if (row.id && allocated.has(row.id)) continue;
    const ordinary=normalLedgerEntry(row);
    const amount=row.amount;
    const income=ordinary && row.group==="수입" ? amount : 0;
    const consumption=ordinary && row.group==="지출" ? amount : 0;
    const outflow=row.group==="지출" && row.ledger?.role!=="internal" && row.ledger?.method!=="card" ? amount : 0;
    rows.push({...zero,id:row.id ?? "manual:"+i,date:row.date,title:row.title ?? row.group,detail:row.detail,group:row.group,
      ledger:row.ledger,gross:amount,income,consumption,outflow,
      cardCash:row.ledger?.role==="cardSettlement" ? (row.ledger.singleDebit ? "single" : "unallocated") : undefined});
  }
  for (const row of transfers) rows.push({...zero,id:"transfer:"+row.id,date:row.date,title:row.title,group:"지출",
    ledger:meta(row.payment.method,row.payment.accountId),gross:row.amount,[row.purpose]:row.amount,outflow:row.amount});
  for (const item of settlements) {
    const paymentMeta=(row:typeof item.payments[number])=> (row.entryId ? byId.get(row.entryId)?.ledger : undefined) ??
      named(row.account,row.method);
    const info=item.payments.length===1 ? paymentMeta(item.payments[0]) : undefined;
    rows.push({...zero,id:"split:"+item.id,date:item.date,title:item.title,group:"지출",ledger:info,
      gross:sumAmounts(item.payments.map(row=>row.amount)),consumption:item.own,paymentGross:0});
    for (const row of item.payments) {
      rows.push({...zero,id:"split-payment:"+row.id,date:row.date,title:row.title,group:"지출",ledger:paymentMeta(row),
        gross:row.amount,outflow:row.method==="card" ? 0 : row.amount});
    }
    for (const row of item.debits) rows.push({...zero,id:"split-debit:"+row.id,date:row.date,title:row.title,group:"지출",
      ledger:(row.entryId ? byId.get(row.entryId)?.ledger : undefined) ?? named(row.account,"debit"),gross:row.amount,outflow:row.amount,
      cardCash:row.entryId && byId.get(row.entryId)?.ledger?.singleDebit ? "single" : "unallocated"});
    if (item.kind==="advance") for (const row of item.adjustments) rows.push({...zero,id:"split-adjust:"+row.id,date:row.date,title:item.title,
      group:"지출",consumption:row.amount});
    for (const row of item.receipts) rows.push({...zero,id:"refund:"+row.id,date:row.date,title:item.title,group:"수입",
      ledger:(row.entryId ? byId.get(row.entryId)?.ledger : undefined) ?? named(row.account,"deposit"),refunds:row.amount,gross:row.amount});
  }
  for (const {row,amount} of postedExpenses(subscriptions,"")) {
    const account=row.accountId ? ids.get(row.accountId) : undefined;
    const method=account?.kind==="card" ? "card" : null;
    rows.push({...zero,id:"sub:"+row.id,date:row.paidOn!,
      title:subscriptions.services.find(item=>item.id===row.serviceId)?.title ?? "구독 결제",group:"지출",ledger:meta(method,row.accountId),
      gross:amount,consumption:amount,outflow:method==="card" ? 0 : amount});
  }
  for (const [i,row] of baseballExpenses(baseball,"",settlements,ledger).entries()) {
    const details=row.accountName ? named(row.accountName,null) : undefined;
    rows.push({...zero,id:"baseball:"+i,date:row.date,title:row.account,group:"지출",ledger:details,
      gross:row.cash,consumption:row.amount,outflow:details?.method==="card" ? 0 : row.cash});
  }
  return rows;
}

export function actualTotals(rows:Actual[]) {
  const totals=(field:keyof Pick<Actual,"income"|"consumption"|"savings"|"investment"|"refunds"|"outflow"|"fixed">)=>
    sumAmounts(rows.map(row=>row[field]));
  const income=totals("income"), refunds=totals("refunds"), outflow=totals("outflow");
  const cardConsumption=(mode:"single"|"installment")=>sumAmounts(rows.filter(row=>purchaseMode(row)===mode).map(row=>row.consumption));
  const cardOutflow=(mode:NonNullable<Actual["cardCash"]>)=>sumAmounts(rows.filter(row=>row.cardCash===mode).map(row=>row.outflow));
  return {income,refunds,inflow:sumAmounts([income,refunds]),outflow,consumption:totals("consumption"),savings:totals("savings"),
    investment:totals("investment"),paid:totals("fixed"),
    financialCost:sumAmounts(rows.map(row=>row.financialCost ?? 0)),
    singleConsumption:cardConsumption("single"),installmentConsumption:cardConsumption("installment"),
    singleOutflow:cardOutflow("single"),installmentOutflow:cardOutflow("installment"),unallocatedCardOutflow:cardOutflow("unallocated"),
    balance:sumAmounts([income,refunds,-outflow])};
}
