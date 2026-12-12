import assert from "node:assert/strict";
import test from "node:test";
import type {Entry} from "../src/features/modules.ts";
import {emptyData} from "../src/features/workspace/data.ts";
import {installmentChangeError,installmentSchedule,installmentSummary,purchaseMode,purchasePlan} from "../src/features/finance/installments/model.ts";
import {actualFlows,actualTotals,financeLinkError} from "../src/features/finance/ledger/flows.ts";
import {blankDetails,ledgerEntrySchema} from "../src/features/finance/ledger/model.ts";
import {exportLedger,parseLedgerImport} from "../src/features/finance/ledger/import.ts";
import {tableRows} from "../src/features/shared/import.ts";
import {blankOpening,cardSummary,openingInstallmentSchedule,openingSchema,type Opening} from "../src/features/finance/opening/model.ts";

const {baseball,subscriptions}=emptyData;
const card={...blankDetails,method:"card" as const};
const purchase:Entry={id:"purchase",title:"가상 분할 구매",group:"지출",date:"2026-01-02",amount:10000,detail:"가상 메모",
  ledger:{...card,installment:{months:3,interestType:"partial",firstDue:"2026-01-31",estimatedInterest:301}}};
const withdrawal:Entry={...purchase,id:"withdrawal",date:"2026-01-31",amount:3450,
  ledger:{...blankDetails,method:"debit",role:"cardSettlement"}};
const first:Opening["payments"][number]={id:"paid-1",targetId:purchase.id,kind:"installment",date:withdrawal.date,principal:3340,interest:110,
  installments:1,entryId:withdrawal.id,note:""};
const payoff:Opening["payments"][number]={...first,id:"paid-2",date:"2026-02-02",principal:6660,interest:50,installments:2,entryId:null};

test("validates card-only installment terms and round trips them through CSV with memo",()=>{
  assert.equal(purchaseMode({ledger:card}),"single");
  assert.equal(purchaseMode(purchase),"installment");
  assert.ok(ledgerEntrySchema.safeParse(purchase).success);
  assert.ok(!ledgerEntrySchema.safeParse({...purchase,amount:10000.5}).success);
  assert.ok(!ledgerEntrySchema.safeParse({...purchase,ledger:{...purchase.ledger,method:"cash"}}).success);
  assert.ok(!ledgerEntrySchema.safeParse({...purchase,date:"2026-02-01"}).success);
  const [csv]=tableRows(exportLedger([purchase],[],[]));
  assert.deepEqual(parseLedgerImport(csv,[],[],[]).row?.ledger?.installment,purchase.ledger?.installment);
  assert.equal(parseLedgerImport(csv,[],[],[]).row?.detail,purchase.detail);
});

test("preserves the month-end anchor and redistributes only unpaid principal and estimated interest",()=>{
  const plan=purchasePlan(purchase)!;
  assert.deepEqual(installmentSchedule(plan,[]),[
    {round:1,due:"2026-01-31",principal:3333,interest:100},
    {round:2,due:"2026-02-28",principal:3333,interest:100},
    {round:3,due:"2026-03-31",principal:3334,interest:101},
  ]);
  assert.deepEqual(installmentSchedule(plan,[first]),[
    {round:2,due:"2026-02-28",principal:3330,interest:95},
    {round:3,due:"2026-03-31",principal:3330,interest:96},
  ]);
  assert.deepEqual(installmentSummary(plan,[first,payoff]),{paid:10000,interest:160,cash:10160,remaining:0,completed:3,roundsLeft:0});
  assert.deepEqual(installmentSchedule(plan,[first,payoff]),[]);
  assert.equal(installmentSchedule({...plan,terms:{...plan.terms,estimatedInterest:null,firstDue:null}},[])[0].interest,null);
});

test("derives a single plan from the purchase and preserves matching paid histories when switching to single",()=>{
  const opening={...blankOpening,payments:[first]};
  const finance={...emptyData.finance,opening};
  assert.ok(openingSchema.safeParse(opening).success);
  assert.equal(financeLinkError(finance,[purchase,withdrawal],[],baseball,subscriptions),"");
  assert.match(financeLinkError(finance,[withdrawal],[],baseball,subscriptions),/거래를 보존/);
  assert.match(financeLinkError({...finance,opening:{...opening,payments:[{...first,installments:3}]}},
    [purchase,withdrawal],[],baseball,subscriptions),/마지막 회차/);
  assert.match(installmentChangeError([{...purchase,amount:5000}],[purchase],[first]),/납부 이력/);
  const archived:Entry={...purchase,ledger:{...card,installment:{...purchase.ledger!.installment!,archived:true}}};
  assert.equal(installmentChangeError([archived],[purchase],[first]),"");
  assert.equal(purchaseMode(archived),"single");
  assert.deepEqual(installmentSchedule(purchasePlan(archived)!,[first]),[]);
});

test("counts purchase consumption separately from installment principal, interest and the linked withdrawal",()=>{
  const single:Entry={...purchase,id:"single",amount:5000,ledger:card};
  const singleDebit:Entry={...withdrawal,id:"single-debit",amount:5000,ledger:{...withdrawal.ledger!,singleDebit:true}};
  const rows=actualFlows([],[],[purchase,withdrawal,single,singleDebit],[],baseball,subscriptions,{...blankOpening,payments:[first,payoff]});
  const result=actualTotals(rows);
  assert.deepEqual([result.consumption,result.installmentConsumption,result.singleConsumption,result.financialCost,result.outflow,result.installmentOutflow,result.singleOutflow],
    [15000,10000,5000,160,15160,10160,5000]);
  assert.equal(rows.some(row=>row.id===withdrawal.id),false);
});

test("남은 회차를 원 단위로 절사하고 마지막 회차에서 차액을 정산한다",()=>{
  const plan=purchasePlan({...purchase,amount:100})!;
  const rows=installmentSchedule(plan,[]);
  assert.deepEqual(rows.map(row=>row.principal),[33,33,34]);
  assert.equal(rows.reduce((sum,row)=>sum+row.principal,0),100);
});


test("기존 카드 할부의 잔액, 예정 회차, 실제 부분 상환을 별도 추적한다",()=>{
  const card:Opening["cards"][number]={id:"old",title:"가상 이전 카드",accountId:"card1",date:"2025-12-31",due:"2026-01-31",
    total:9000,paid:null,balance:5000,unbilled:null,monthly:1600,installments:6,completed:3,interest:0,interestType:"free",note:""};
  const actual:Opening["payments"][number]={id:"part",targetId:card.id,kind:"card",date:"2026-01-15",principal:500,interest:0,installments:0,entryId:null,note:""};
  const opening={...blankOpening,cards:[card],payments:[actual]};
  assert.ok(openingSchema.safeParse(opening).success);
  assert.deepEqual(cardSummary(opening,card),{completed:3,remaining:4500,paid:4500,installments:3});
  assert.deepEqual(openingInstallmentSchedule(opening,card).map(row=>[row.due,row.principal]),[
    ["2026-01-31",1600],["2026-02-28",1600],["2026-03-31",1300]]);
  assert.equal(openingSchema.safeParse({...opening,payments:[{...actual,principal:5001}]}).success,false);
});
