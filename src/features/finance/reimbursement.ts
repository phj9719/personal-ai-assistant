import {z} from "zod";
import {validDate,validMonth} from "../utilities/model.ts";
import {adjustmentKinds,paymentState} from "../settlements/model.ts";
import type {Monthly} from "./model.ts";

export const receiptMethods={cash:"현금",deposit:"계좌이체",other:"기타"} as const;
const money=z.number().int().positive().max(999999999999);
const date=z.string().refine(validDate);
const id=z.string().min(1).max(100);
export const reimbursementRule=z.strictObject({
  person:z.string().trim().min(1).max(100),amount:money,
  day:z.number().int().min(1).max(31).nullable(),method:z.enum(["cash","deposit","other"]),
  automatic:z.boolean(),note:z.string().max(1000),
});
export const reimbursementReceipt=z.strictObject({
  id,date,amount:money,method:z.enum(["cash","deposit","other"]),accountId:id.nullable(),entryId:id.nullable(),note:z.string().max(1000),
}).refine(row=>row.method==="deposit" || row.method==="cash" || row.accountId===null);
export const reimbursementAdjustment=z.strictObject({
  id,date,amount:money,kind:z.enum(Object.keys(adjustmentKinds) as [keyof typeof adjustmentKinds,...(keyof typeof adjustmentKinds)[]]),note:z.string().max(1000),
});
export const reimbursementMonth=reimbursementRule.extend({
  tracking:z.boolean(),receipts:z.array(reimbursementReceipt).max(500),adjustments:z.array(reimbursementAdjustment).max(500),
});
export type ReimbursementRule=z.infer<typeof reimbursementRule>;
export type ReimbursementMonth=z.infer<typeof reimbursementMonth>;
export type ReimbursementReceipt=z.infer<typeof reimbursementReceipt>;
export type ReimbursementAdjustment=z.infer<typeof reimbursementAdjustment>;

export function reimbursementSummary(row:Monthly,asOf?:string) {
  const data=row.reimbursement;
  if (!data) return null;
  const received=data.receipts.reduce((sum,item)=>sum+(!asOf || item.date<=asOf ? item.amount : 0),0);
  const adjusted=data.adjustments.reduce((sum,item)=>sum+(!asOf || item.date<=asOf ? item.amount : 0),0);
  const own=row.paidAmount===null ? null : Math.max(0,row.paidAmount-data.amount);
  const balance=data.tracking && row.paidOn && (!asOf || row.paidOn<=asOf) ? Math.max(0,data.amount-received-adjusted) : 0;
  const status=!data.tracking ? "정산 미생성" : !row.paidOn ? "결제 예정" :
    balance===0 && adjusted ? "정산 종결" : paymentState(received,balance);
  return {received,adjusted,own,balance,status};
}

export function reimbursementError(row:Monthly) {
  const data=row.reimbursement;
  if (!data) return row.purpose==="reimbursement" ? "대납 정산 정보를 입력해 주세요." : "";
  if (row.purpose!=="reimbursement") return "대납 유형에서만 정산을 연결할 수 있습니다.";
  const history=[...data.receipts,...data.adjustments];
  const summary=reimbursementSummary(row)!;
  if (history.length && (!data.tracking || !row.paidOn || history.some(item=>item.date<row.paidOn!) ||
      new Set(history.map(item=>item.id)).size!==history.length)) return "실제 결제 이후 정산에만 서로 다른 수령·조정 기록을 추가할 수 있습니다.";
  if ((row.paidAmount!==null && (!Number.isInteger(row.paidAmount) || data.amount>row.paidAmount)) ||
      summary.received+summary.adjusted>data.amount) return "실제 결제액과 정산 예정액, 수령·조정 합계를 확인해 주세요.";
  return "";
}

export function reimbursementDue(row:Monthly) {
  const day=row.reimbursement?.day;
  if (!day || !validMonth(row.month)) return null;
  const [year,month]=row.month.split("-").map(Number);
  const last=new Date(Date.UTC(year,month,0)).getUTCDate();
  return row.month+"-"+String(Math.min(day,last)).padStart(2,"0");
}

export function fixedReceivables(rows:Monthly[],month:string,asOf?:string) {
  return rows.reduce((totals,row)=>{
    const summary=reimbursementSummary(row,asOf);
    if (!summary) return totals;
    const due=reimbursementDue(row);
    return {
      balance:totals.balance+summary.balance,
      scheduled:totals.scheduled+(due?.startsWith(month) ? summary.balance : 0),
    };
  },{balance:0,scheduled:0});
}
