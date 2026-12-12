import {z} from "zod";
import {validMonth} from "../utilities/model.ts";
import type {Subscriptions} from "../subscriptions/model.ts";
import type {Monthly} from "./model.ts";

const month = z.string().refine(validMonth);
const ruleId=z.string().min(1).max(100);
const ruleIds=z.array(ruleId).min(1).max(12000).refine(ids=>new Set(ids).size===ids.length);
export const monthlyDeletion = z.discriminatedUnion("mode",[
  z.strictObject({mode:z.literal("single"),month,ruleId,confirmPaid:z.literal(true).optional()}),
  z.strictObject({mode:z.literal("unpaid"),month,ruleIds:ruleIds.optional()}),
  z.strictObject({mode:z.literal("selected"),month,ruleIds}),
]);

export type MonthlyDeletion = z.infer<typeof monthlyDeletion>;

export function monthlyKey(row:Pick<Monthly,"month"|"ruleId">) {
  return row.month+":"+row.ruleId;
}

export function monthlyDeletionTargets(rows:Monthly[],target:MonthlyDeletion) {
  const ids=target.mode==="single" ? null : target.ruleIds && new Set(target.ruleIds);
  return rows.filter(row=>row.month===target.month &&
    (target.mode==="single" ? row.ruleId===target.ruleId : row.paidOn===null && (!ids || ids.has(row.ruleId))));
}

export function monthlyDeletionBlock(row:Monthly,subscriptions:Subscriptions) {
  if (row.reimbursement && (row.reimbursement.receipts.length || row.reimbursement.adjustments.length)) {
    return "수령·조정 이력이 연결된 내역입니다. 정산 상세에서 이력을 확인한 후 삭제해 주세요.";
  }
  return subscriptions.payments.some(payment=>payment.fixedRuleId===row.ruleId && payment.fixedMonth===row.month)
    ? "구독 결제 이력에 연결된 납부 내역입니다. 구독 결제 이력에서 연결을 해제한 후 삭제할 수 있습니다."
    : "";
}

export function validateMonthlyDeletion(previous:Monthly[],next:Monthly[],subscriptions:Subscriptions,target?:MonthlyDeletion) {
  const replacements = new Map(next.map(row=>[monthlyKey(row),row]));
  const rewritten=previous.some(row=>{
    const replacement=replacements.get(monthlyKey(row));
    return row.reimbursement && row.paidOn && replacement && replacement.purpose!==row.purpose;
  });
  if (rewritten) return "실제 납부가 기록된 대납은 정산 이력을 확인한 뒤 별도 삭제 절차를 사용해 주세요.";
  const remaining = new Set(replacements.keys());
  const removed = previous.filter(row=>!remaining.has(monthlyKey(row)));
  if (!target) return removed.length ? "월별 고정 지출 내역은 삭제 확인 후 삭제할 수 있습니다." : "";

  const requested = monthlyDeletionTargets(previous,target);
  const keys = new Set(requested.map(monthlyKey));
  const expectedCount=target.mode==="single" ? 1 : target.ruleIds?.length ?? requested.length;
  if (!requested.length || requested.length!==expectedCount || removed.length!==requested.length || removed.some(row=>!keys.has(monthlyKey(row)))) {
    return "삭제 대상이 변경되었습니다. 월별 내역을 다시 확인해 주세요.";
  }
  for (const row of requested) {
    const block = monthlyDeletionBlock(row,subscriptions);
    if (block) return block;
    if (row.paidOn!==null && (target.mode!=="single" || !target.confirmPaid)) {
      return "실제 지출 집계에 반영된 납부 내역을 삭제하려면 별도로 확인해 주세요.";
    }
  }
  return "";
}
