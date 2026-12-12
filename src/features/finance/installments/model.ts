import {z} from "zod";
import {date,won} from "../../shared/data.ts";
import type {Entry} from "../../modules.ts";
import type {Opening} from "../opening/model.ts";

export const interestTypes={free:"무이자",interest:"유이자",partial:"부분무이자",unknown:"미확인"} as const;
export const cardModes={single:"일시불",installment:"할부"} as const;
export const installmentTerms=z.strictObject({
  months:z.number().int().min(2).max(120),
  interestType:z.enum(["free","interest","partial","unknown"]),
  estimatedInterest:won.nullable(),
  firstDue:date.nullable(),
  archived:z.literal(true).optional(),
}).refine(row=>row.interestType!=="free" || !row.estimatedInterest);
export type Terms=z.infer<typeof installmentTerms>;
type Payment=Opening["payments"][number];

export function purchaseMode(row:Pick<Entry,"ledger">) {
  if (row.ledger?.method!=="card" || row.ledger.role!=="ordinary") return undefined;
  return row.ledger.installment && !row.ledger.installment.archived ? "installment" as const : "single" as const;
}

export function purchasePlan(row:Entry) {
  const terms=row.ledger?.installment;
  return terms ? {id:row.id,title:row.title,amount:row.amount,date:row.date,accountId:row.ledger?.accountId,terms} : null;
}
export type PurchasePlan=NonNullable<ReturnType<typeof purchasePlan>>;
export const installmentHistory=(payments:Payment[],id:string)=>payments.filter(row=>row.kind==="installment" && row.targetId===id);

export function apportioned(total:number,parts:number,index:number) {
  const base=Math.floor(total/parts);
  return index===parts-1 ? total-base*(parts-1) : base;
}

export function dueAt(first:string,index:number) {
  const value=new Date(first+"T00:00:00Z");
  const day=value.getUTCDate();
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth()+index);
  const last=new Date(value);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  value.setUTCDate(Math.min(day,last.getUTCDate()));
  const result=value.toISOString().slice(0,10);
  return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : null;
}

export function installmentSummary(plan:PurchasePlan,payments:Payment[]) {
  const paid=payments.reduce((sum,row)=>sum+row.principal,0);
  const interest=payments.reduce((sum,row)=>sum+row.interest,0);
  const remaining=Math.max(0,plan.amount-paid);
  const completed=remaining===0 ? plan.terms.months : payments.reduce((sum,row)=>sum+(row.installments ?? 0),0);
  return {paid,interest,cash:paid+interest,remaining,completed,roundsLeft:Math.max(0,plan.terms.months-completed)};
}

export function installmentSchedule(plan:PurchasePlan,payments:Payment[]) {
  if (plan.terms.archived) return [];
  const summary=installmentSummary(plan,payments);
  const estimate=plan.terms.interestType==="free" ? 0 : plan.terms.estimatedInterest;
  const interestRemaining=estimate===null ? null : Math.max(0,estimate-summary.interest);
  return Array.from({length:summary.roundsLeft},(_,index)=>{
    const offset=summary.completed+index;
    return {round:offset+1,due:plan.terms.firstDue ? dueAt(plan.terms.firstDue,offset) : null,
      principal:apportioned(summary.remaining,summary.roundsLeft,index),
      interest:interestRemaining===null ? null : apportioned(interestRemaining,summary.roundsLeft,index)};
  });
}

export function installmentPaymentError(plan:PurchasePlan,payments:Payment[]) {
  const paid=payments.reduce((sum,row)=>sum+row.principal,0);
  const completed=payments.reduce((sum,row)=>sum+(row.installments ?? 0),0);
  if (payments.some(row=>row.date<plan.date)) return "할부 납부일은 구매일 이후로 입력해 주세요.";
  if (paid>plan.amount || completed>plan.terms.months || (completed===plan.terms.months && paid!==plan.amount)) {
    return "할부 납부 원금과 회차를 확인해 주세요. 마지막 회차를 완료하려면 남은 원금을 모두 납부해야 합니다.";
  }
  return "";
}

export function installmentChangeError(next:Entry[],before:Entry[],payments:Payment[]) {
  const recorded=new Set(payments.filter(row=>row.kind==="installment").map(row=>row.targetId));
  if (!recorded.size) return "";
  const updated=new Map(next.map(row=>[row.id,row]));
  for (const old of before) {
    if (!recorded.has(old.id)) continue;
    const row=updated.get(old.id);
    if (!row?.ledger?.installment || row.amount!==old.amount || row.date!==old.date || row.ledger.accountId!==old.ledger?.accountId) {
      return "할부 납부 이력이 있어 구매 거래의 삭제, 결제수단·원금·구매일 변경이 제한됩니다. 할부 관리에서 납부 이력을 먼저 확인해 주세요.";
    }
  }
  return "";
}
