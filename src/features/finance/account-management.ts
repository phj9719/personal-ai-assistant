import type {Settlements} from "../settlements/model.ts";
import type {Entry} from "../modules.ts";
import type {Subscriptions} from "../subscriptions/model.ts";
import {monthlyKey} from "./monthly-deletion.ts";
import type {Account,FinanceState,Method,Payment} from "./model.ts";

export function paymentMatches(account:Account,method:Method) {
  return account.kind===(method==="card" || method==="cash" ? method : "bank");
}

function livePayments(finance:FinanceState) {
  return [...finance.rules.filter(row=>!row.archived),...finance.monthly.filter(row=>row.paidOn===null)];
}

export function conflictingPayments(finance:FinanceState,account:Account) {
  return livePayments(finance).filter(row=>row.payment.accountId===account.id && !paymentMatches(account,row.payment.method));
}

export function changeAccount(finance:FinanceState,account:Account,method:Method) {
  const accounts = finance.accounts.some(row=>row.id===account.id)
    ? finance.accounts.map(row=>row.id===account.id ? account : row)
    : [...finance.accounts,account];
  function update<T extends {payment:Payment}>(row:T,live:boolean):T {
    return live && row.payment.accountId===account.id && !paymentMatches(account,row.payment.method)
      ? {...row,payment:{...row.payment,method}} : row;
  }
  return {...finance,accounts,
    rules:finance.rules.map(row=>update(row,!row.archived)),
    monthly:finance.monthly.map(row=>update(row,row.paidOn===null)),
  };
}

function references(finance:FinanceState,subscriptions:Subscriptions) {
  const services = new Map(subscriptions.services.map(row=>[row.id,row.title]));
  return [
    ...finance.rules.map(row=>({id:row.payment.accountId,key:"rule:"+row.id,live:!row.archived,label:"고정 지출 설정 · "+row.title})),
    ...finance.monthly.map(row=>({id:row.payment.accountId,key:"monthly:"+monthlyKey(row),live:row.paidOn===null,label:"월별 예정 내역 · "+row.month+" · "+row.title})),
    ...finance.monthly.flatMap(row=>(row.reimbursement?.receipts ?? []).map(receipt=>({
      id:receipt.accountId,key:"fixed-refund:"+monthlyKey(row)+":"+receipt.id,live:false,label:"대납 정산 수령 · "+row.title,
    }))),
    ...finance.transfers.map(row=>({id:row.payment.accountId,key:"transfer:"+row.id,live:false,label:row.title})),
    ...(finance.opening?.assets ?? []).map(row=>({id:row.accountId,key:"opening-asset:"+row.id,live:false,label:row.title})),
    ...(finance.opening?.cards ?? []).map(row=>({id:row.accountId,key:"opening-card:"+row.id,live:false,label:row.title})),
    ...(finance.opening?.history ?? []).filter(row=>row.dimension==="account").map(row=>({id:row.reference,key:"opening-history:"+row.id,live:false,label:"이전 누적 금액"})),
    ...subscriptions.services.map(row=>({id:row.accountId,key:"service:"+row.id,live:row.status!=="ended",label:"구독 서비스 · "+row.title})),
    ...subscriptions.payments.map(row=>({id:row.accountId,key:"payment:"+row.id,live:row.state==="pending",label:"구독 예정 결제 · "+row.due+" · "+services.get(row.serviceId)})),
  ];
}

export function accountUsage(finance:FinanceState,subscriptions:Subscriptions,id:string,ledger:Entry[]=[],settlements:Settlements=[]) {
  const linked = references(finance,subscriptions).filter(row=>row.id===id);
  return {live:linked.filter(row=>row.live).map(row=>row.label),history:linked.filter(row=>!row.live).length+ledger.filter(row=>row.ledger?.accountId===id || row.ledger?.cashTransferAccountId===id).length+
    settlements.flatMap(row=>[...row.payments,...row.receipts]).filter(row=>row.accountId===id).length};
}

export function accountLifecycleError(before:FinanceState,next:FinanceState,oldSubscriptions:Subscriptions,subscriptions:Subscriptions) {
  const accounts = new Map(next.accounts.map(row=>[row.id,row]));
  const previous = new Map(before.accounts.map(row=>[row.id,row]));
  const oldLinks = references(before,oldSubscriptions);
  const links = references(next,subscriptions);
  for (const row of oldLinks) {
    if (row.id && !accounts.has(row.id)) return "연결된 결제수단을 삭제할 수 없습니다. 사용 중인 연결을 해제한 뒤 다시 시도해 주세요. 이력이 있는 결제수단은 보관할 수 있습니다.";
  }
  const existing = new Set(oldLinks.map(row=>JSON.stringify([row.id,row.key])));
  for (const row of links) {
    if (!row.id || !accounts.get(row.id)?.archived) continue;
    if (row.live && !previous.get(row.id)?.archived) return "고정 지출이나 구독에 연결된 결제수단은 연결을 해제하거나 바꾼 뒤 보관할 수 있습니다.";
    if (!existing.has(JSON.stringify([row.id,row.key]))) return "보관된 결제수단은 새 내역에 연결할 수 없습니다.";
  }
  return "";
}
