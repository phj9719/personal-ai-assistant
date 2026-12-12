import {z} from "zod";
import {apportioned,dueAt,installmentPaymentError,purchasePlan} from "../installments/model.ts";
import {date,id,name,text,unique,won} from "../../shared/data.ts";
import type {Entry} from "../../modules.ts";
import type {FinanceState} from "../model.ts";
import {sumAmounts,type Actual} from "../ledger/flows.ts";

export const metrics={income:"누적 수입",consumption:"누적 소비 지출",savings:"누적 저축",investment:"누적 투자",interest:"누적 대출 이자"} as const;
export const assetKinds={bank:"은행 잔액",cash:"현금 보유액",saving:"적금",housing:"청약",investment:"펀드·투자"} as const;
const nullableMoney=won.nullable();
const optionalDate=date.nullable();
const count=z.number().int().min(0).max(9999).nullable();
const rate=z.number().min(0).max(100).nullable();
export const openingHistorySchema=z.strictObject({id,metric:z.enum(["income","consumption","savings","investment","interest"]),
  year:z.string().regex(/^[1-9]\d{3}$/).nullable(),month:z.string().regex(/^(0[1-9]|1[0-2])$/).nullable(),
  dimension:z.enum(["total","category","account"]),reference:id.nullable(),amount:nullableMoney,
}).refine(row=>(!row.month || !!row.year) && ((row.dimension==="total")===!row.reference));
export const openingAssetSchema=z.strictObject({id,title:name,kind:z.enum(["bank","cash","saving","housing","investment"]),
  date,accountId:id.nullable(),amount:nullableMoney,valuation:nullableMoney,count,note:text,transferIds:z.array(id).max(100).refine(rows=>unique(rows,row=>row)),
}).refine(row=>row.kind==="bank" ? !!row.accountId && !row.transferIds.length : !row.accountId);
export const openingLoanSchema=z.strictObject({id,title:name,institution:text,loanType:text,initial:nullableMoney,remaining:nullableMoney,
  date,start:optionalDate,end:optionalDate,rate,repayment:text,previousPrincipal:nullableMoney,previousInterest:nullableMoney,
  unpaidInterest:nullableMoney,monthly:nullableMoney,ruleId:id.nullable(),note:text,
}).refine(row=>(!row.start || !row.end || row.start<=row.end) &&
  (row.initial===null || row.remaining===null || row.remaining<=row.initial));
export const openingRateSchema=z.strictObject({id,loanId:id,date,rate:z.number().min(0).max(100),note:text});
export const openingCardSchema=z.strictObject({id,title:name,accountId:id,date,due:optionalDate,total:nullableMoney,paid:nullableMoney,
  unbilled:nullableMoney,monthly:nullableMoney.optional(),balance:won.nullable().optional(),
  interestType:z.enum(["free","interest","partial","unknown"]).nullable().optional(),installments:count,completed:count,interest:nullableMoney,note:text,
}).refine(row=>(row.total===null || row.paid===null || row.paid<=row.total) &&
  (row.installments===null || row.completed===null || row.completed<=row.installments) &&
  (row.balance==null || (row.total===null || row.balance<=row.total) &&
    (row.total===null || row.paid===null || row.balance===row.total-row.paid)) &&
  (row.interestType!=="free" || !row.interest));
export const openingPaymentSchema=z.strictObject({id,targetId:id,kind:z.enum(["loan","card","installment"]),date,principal:won,interest:won,
  installments:count,priorInterest:won.optional(),entryId:id.nullable(),note:text,
}).refine(row=>row.principal+row.interest>0 && (row.kind!=="loan" ? !row.priorInterest : row.installments===null && (row.priorInterest ?? 0)<=row.interest));

const openingFields=z.strictObject({
  start:optionalDate,asOf:optionalDate,history:z.array(openingHistorySchema).max(2000),assets:z.array(openingAssetSchema).max(1000),
  loans:z.array(openingLoanSchema).max(1000),cards:z.array(openingCardSchema).max(1000),
  rates:z.array(openingRateSchema).max(5000),payments:z.array(openingPaymentSchema).max(10000),
});
export type Opening = z.infer<typeof openingFields>;
export const openingSchema=openingFields.refine(data=>{
  const uniqueIds=unique([...data.history,...data.assets,...data.loans,...data.cards,...data.rates,...data.payments],row=>row.id);
  const historyKeys=unique(data.history,row=>JSON.stringify([row.metric,row.year,row.month,row.dimension,row.reference]));
  const ratesUnique=unique(data.rates,row=>row.loanId+":"+row.date);
  const cutoff=data.asOf ?? data.start;
  const loans=new Map(data.loans.map(row=>[row.id,row])),cards=new Map(data.cards.map(row=>[row.id,row]));
  return uniqueIds && historyKeys && ratesUnique &&
    (!cutoff || data.history.every(row=>!row.year || row.year<=cutoff.slice(0,4) && (!row.month || row.year+"-"+row.month<=cutoff.slice(0,7)))) && (!data.start || !data.asOf || data.asOf<data.start) &&
    data.assets.filter(row=>row.kind==="cash").length<=1 && unique(data.assets.filter(row=>row.accountId),row=>row.accountId!) &&
    unique(data.assets.flatMap(row=>row.transferIds),row=>row) && unique(data.loans.filter(row=>row.ruleId),row=>row.ruleId!) &&
    unique(data.payments.filter(row=>row.entryId),row=>row.entryId!) && data.rates.every(row=>loans.has(row.loanId)) &&
    data.payments.every(row=>{
      if (row.kind==="installment") return true;
      const target=row.kind==="loan" ? loans.get(row.targetId) : cards.get(row.targetId);
      return !!target && row.date>target.date;
    }) && data.loans.every(row=>(row.remaining===null || totalPaid(data,row.id,"loan","principal")<=row.remaining) &&
      (row.unpaidInterest===null || totalPaid(data,row.id,"loan","priorInterest")<=row.unpaidInterest)) &&
    data.cards.every(row=>(cardSummary(data,row).remaining===null || cardSummary(data,row).remaining!>=0) &&
      (row.installments===null || row.completed===null || totalPaid(data,row.id,"card","installments")<=row.installments-row.completed));
});
export const blankOpening:Opening = {start:null,asOf:null,history:[],assets:[],loans:[],cards:[],rates:[],payments:[]};

function totalPaid(data:Opening,id:string,kind:"loan"|"card",field:"principal"|"interest"|"installments"|"priorInterest") {
  return sumAmounts(data.payments.filter(row=>row.targetId===id && row.kind===kind).map(row=>row[field] ?? 0));
}
export function loanSummary(data:Opening,row:Opening["loans"][number],finance:FinanceState,asOf?:string) {
  const fixed=finance.monthly.filter(item=>row.ruleId && item.ruleId===row.ruleId && item.paidOn && item.paidOn>row.date &&
    !data.payments.some(payment=>payment.entryId && payment.entryId===item.entryId));
  const principal=totalPaid(data,row.id,"loan","principal");
  const interest=sumAmounts([totalPaid(data,row.id,"loan","interest"),...fixed.map(item=>item.paidAmount ?? 0)]);
  const priorPaid=sumAmounts([totalPaid(data,row.id,"loan","priorInterest"),...fixed.filter(item=>item.periodEnd<=row.date).map(item=>item.paidAmount ?? 0)]);
  const latest=data.rates.filter(item=>item.loanId===row.id && (!asOf || item.date<=asOf)).sort((a,b)=>b.date.localeCompare(a.date))[0];
  return {principal,remaining:row.remaining===null ? null : row.remaining-principal,interest,
    lifetimeInterest:row.previousInterest===null && !interest ? null : sumAmounts([row.previousInterest ?? 0,interest]),
    unpaid:row.unpaidInterest===null ? null : Math.max(0,row.unpaidInterest-priorPaid),rate:latest?.rate ?? row.rate};
}
export function cardSummary(data:Opening,row:Opening["cards"][number]) {
  const paid=totalPaid(data,row.id,"card","principal");
  const count=totalPaid(data,row.id,"card","installments");
  const base=row.balance ?? (row.total===null || row.paid===null ? null : row.total-row.paid);
  const priorPaid=row.paid ?? (row.total!==null && base!==null ? row.total-base : null);
  return {completed:row.completed===null ? null : row.completed+count,paid:priorPaid===null ? null : priorPaid+paid,
    remaining:base===null ? null : base-paid,
    installments:row.installments===null || row.completed===null ? null : row.installments-row.completed-count};
}

export function openingInstallmentSchedule(data:Opening,row:Opening["cards"][number]) {
  const summary=cardSummary(data,row);
  const rounds=summary.installments;
  if (!rounds || !row.installments || summary.remaining===null || summary.remaining<=0) return [];
  const remaining=summary.remaining;
  const used=(summary.completed ?? 0)-(row.completed ?? 0);
  const target=row.monthly!=null && row.monthly>0 ? Math.min(Math.floor(row.monthly),Math.floor(remaining/Math.max(1,rounds-1))) : null;
  const actualInterest=totalPaid(data,row.id,"card","interest");
  const interest=row.interestType==="free" ? 0 : !row.interestType || row.interest===null ? null : Math.max(0,row.interest-actualInterest);
  return Array.from({length:rounds},(_,index)=>({
    round:(summary.completed ?? 0)+index+1,
    due:row.due ? dueAt(row.due,used+index) : null,
    principal:target===null ? apportioned(remaining,rounds,index) : index===rounds-1 ? remaining-target*index : target,
    interest:interest===null ? null : apportioned(interest,rounds,index),
  }));
}

function partitioned(rows:Opening["history"]) {
  const total=rows.find(row=>!row.year)?.amount;
  if (total!=null) return total;
  const years=[...new Set(rows.map(row=>row.year).filter(Boolean))];
  const amounts=years.flatMap(year=>{
    const all=rows.find(row=>row.year===year && !row.month)?.amount;
    return all!=null ? [all] : rows.filter(row=>row.year===year && row.month && row.amount!==null).map(row=>row.amount!);
  });
  return amounts.length ? sumAmounts(amounts) : null;
}
export function historicalTotal(history:Opening["history"],metric:keyof typeof metrics) {
  const rows=history.filter(row=>row.metric===metric && row.amount!==null);
  const general=partitioned(rows.filter(row=>row.dimension==="total"));
  if (general!==null) return general;
  const dimension=rows.some(row=>row.dimension==="category") ? "category" : "account";
  const details=[...new Set(rows.filter(row=>row.dimension===dimension).map(row=>row.reference))].map(key=>
    partitioned(rows.filter(row=>row.dimension===dimension && row.reference===key)));
  return details.length ? sumAmounts(details.map(value=>value ?? 0)) : null;
}
export function openingAssetBalance(row:Opening["assets"][number],finance:FinanceState,actual:Actual[]) {
  const base=row.kind==="investment" ? row.valuation ?? row.amount : row.amount;
  if (base===null) return null;
  const contributions=finance.transfers.filter(item=>row.transferIds.includes(item.id) && item.date>row.date).map(item=>item.amount);
  const balanceChanges=actual.filter(item=>item.date>row.date && (row.accountId
    ? item.ledger?.accountId===row.accountId : row.kind==="cash" && item.ledger?.method==="cash"))
    .map(item=>item.ledger?.role==="internal" ? (item.group==="수입" ? item.gross : -item.gross) : item.income+item.refunds-item.outflow);
  return sumAmounts([base,...contributions,...balanceChanges]);
}

export function openingReferenceError(finance:FinanceState,ledger:Entry[],reserved:Set<string>,before:FinanceState=finance) {
  const opening=finance.opening;
  if (!opening) return "";
  const accounts=new Map(finance.accounts.map(row=>[row.id,row]));
  const transfers=new Set(finance.transfers.map(row=>row.id));
  const entries=new Map(ledger.map(row=>[row.id,row]));
  const priorAssets=new Map(before.opening?.assets.map(row=>[row.id,row.accountId]));
  const priorCards=new Map(before.opening?.cards.map(row=>[row.id,row.accountId]));
  const validAccount=(value:string,kind:"bank"|"card",previous:string|null|undefined)=>{
    const account=accounts.get(value);
    return !!account && (value===previous || (!account.archived && account.kind===kind));
  };
  for (const row of opening.assets) if ((row.accountId && !validAccount(row.accountId,"bank",priorAssets.get(row.id))) || row.transferIds.some(value=>!transfers.has(value))) return "기초 자산의 계좌 또는 납입 내역 연결을 확인해 주세요.";
  for (const row of opening.cards) if (!validAccount(row.accountId,"card",priorCards.get(row.id))) return "미결제에 연결할 활성 카드 결제수단을 선택해 주세요.";
  for (const row of opening.history) if (row.dimension==="account" && row.reference && !accounts.has(row.reference)) return "이전 누적 금액에 연결된 결제수단이 없습니다.";
  for (const row of opening.loans) if (row.ruleId && !finance.rules.some(rule=>rule.id===row.ruleId && rule.quote.mode==="daily" && rule.purpose==="consumption" && !rule.utility)) return "대출 이자에는 일할계산형 일반 소비 고정 지출을 연결해 주세요.";
  const byInstallment=new Map<string,Opening["payments"]>();
  for (const row of opening.payments) {
    if (row.kind!=="installment") continue;
    const group=byInstallment.get(row.targetId) ?? [];
    group.push(row);
    byInstallment.set(row.targetId,group);
  }
  for (const [key,payments] of byInstallment) {
    const entry=entries.get(key);
    const plan=entry && purchasePlan(entry);
    if (!plan) return "할부 납부 이력이 연결된 카드 구매 거래를 보존해 주세요.";
    const issue=installmentPaymentError(plan,payments);
    if (issue) return issue;
  }
  const loanById=new Map(opening.loans.map(row=>[row.id,row]));
  for (const row of opening.payments) {
    const ruleId=row.kind==="loan" ? loanById.get(row.targetId)?.ruleId : null;
    if (ruleId && row.interest && finance.monthly.some(item=>item.ruleId===ruleId && item.paidOn===row.date && item.paidAmount===row.interest)) {
      return "같은 이자 납부가 연결된 고정지출에 있습니다. 고정지출의 납부 이력을 사용해 주세요.";
    }
    if (!row.entryId) continue;
    const entry=entries.get(row.entryId);
    if (!entry || reserved.has(row.entryId) || entry.group!=="지출" || entry.amount!==row.principal+row.interest || entry.date!==row.date ||
      (row.kind!=="loan" ? entry.ledger?.role!=="cardSettlement" || (row.kind==="installment" && entry.ledger.singleDebit) : entry.ledger && entry.ledger.role!=="ordinary")) {
      return "납부일과 합계가 일치하는 미연결 거래를 선택해 주세요. 카드 납부는 카드 대금 출금 거래에 연결합니다.";
    }
  }
  return "";
}
