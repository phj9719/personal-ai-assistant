import assert from "node:assert/strict";
import test from "node:test";
import type {Entry} from "../src/features/modules.ts";
import {emptyData} from "../src/features/workspace/data.ts";
import {actualFlows,actualTotals,financeLinkError} from "../src/features/finance/ledger/flows.ts";
import {blankDetails,blankFilters,defaultCategories,ledgerReferenceError,matchesLedger} from "../src/features/finance/ledger/model.ts";
import {exportLedger,parseLedgerImport} from "../src/features/finance/ledger/import.ts";
import {tableRows} from "../src/features/shared/import.ts";
import {blankOpening,cardSummary,historicalTotal,loanSummary,openingAssetBalance,openingSchema,type Opening} from "../src/features/finance/opening/model.ts";
import {parseDocument} from "../src/services/workspace-validation.ts";

const {baseball,subscriptions}=emptyData;
const bank={id:"bank-a",kind:"bank" as const,institution:"가상은행",name:""};
const card={id:"card-a",kind:"card" as const,institution:"가상카드",name:"별칭"};
const tx=(id:string,amount:number,ledger:Entry["ledger"],group="지출"):Entry=>({id,title:id,group,date:"2026-12-12",amount,ledger,detail:""});
const expense=tx("meal",15000,{...blankDetails,categoryId:"default-1-0",method:"card",accountId:card.id,place:"가상식당"});
const withdrawal=tx("statement",15000,{...blankDetails,method:"debit",accountId:bank.id,role:"cardSettlement"});
const internal=tx("move",2000,{...blankDetails,method:"transfer",accountId:bank.id,role:"internal"});
const salary=tx("salary",50000,{...blankDetails,method:"deposit",accountId:bank.id},"수입");

test("ledger counts card approval once for consumption and card withdrawal once for cash",()=>{
  const rows=actualFlows([],[],[expense,withdrawal,internal,salary],[],baseball,subscriptions);
  const sums=actualTotals(rows);
  assert.deepEqual([sums.consumption,sums.outflow,sums.income,sums.balance],[15000,15000,50000,35000]);
  assert.deepEqual(rows.filter(row=>matchesLedger(row,{...blankFilters,category:"default-1-0",account:card.id,place:"식당"})).map(row=>row.id),["meal"]);
});

test("CSV round trip maps accounts and categories and detects full duplicates without conflating coincident amounts",()=>{
  const csv=exportLedger([expense],defaultCategories,[bank,card]);
  const rows=tableRows(csv);
  assert.equal(rows.length,1);
  assert.equal(parseLedgerImport(rows[0],[bank,card],defaultCategories,[]).row?.ledger?.accountId,card.id);
  assert.match(parseLedgerImport(rows[0],[bank,card],defaultCategories,[expense]).error!,/이미/);
  const raw={...rows[0],"거래 ID":"","거래 이름":"다른 결제"};
  assert.equal(parseLedgerImport(raw,[bank,card],defaultCategories,[expense]).row?.amount,expense.amount);
  assert.ok(parseLedgerImport({...raw,"거래일":"2026-02-30"},[bank,card],defaultCategories,[]).error);
  assert.ok(parseLedgerImport({...raw,"금액(원)":"-10"},[bank,card],defaultCategories,[]).error);
});

test("retains legacy ledger records and references after a category or account change",()=>{
  const legacy={id:"legacy",title:"이전 형식",date:"2025-01-03",group:"수입",amount:100,detail:""};
  assert.ok(parseDocument("records",{...emptyData.records,finance:[legacy,expense]}).success);
  const archived=[{...card,kind:"bank" as const,archived:true}];
  assert.equal(ledgerReferenceError([{...expense,title:"수정"}],[expense],archived,[]),"");
  assert.notEqual(ledgerReferenceError([expense],[],archived,[]),"");
});

test("historical totals distinguish unknown and 0 and never add overlapping totals, periods or dimensions",()=>{
  const row:Opening["history"][number]={id:"hist",metric:"consumption",year:null,month:null,dimension:"total",reference:null,amount:0};
  const year={...row,id:"year",year:"2025",amount:250};
  const month={...year,id:"month",month:"09",amount:100};
  const detail={...month,id:"detail",dimension:"category" as const,reference:"default-1-0",amount:30};
  const account={...detail,id:"account",dimension:"account" as const,reference:bank.id,amount:30};
  assert.equal(historicalTotal([row,year,month,detail,account],"consumption"),0);
  assert.equal(historicalTotal([year,month,detail,account],"consumption"),250);
  assert.equal(historicalTotal([detail,account],"consumption"),30);
  assert.equal(historicalTotal([{...row,amount:null}],"consumption"),null);
});

const loan:Opening["loans"][number]={id:"loan",title:"가상 대출",institution:"",loanType:"",initial:40000,remaining:30000,date:"2026-11-30",
  start:null,end:null,rate:4,repayment:"",previousPrincipal:10000,previousInterest:500,unpaidInterest:1000,monthly:null,ruleId:null,note:""};
const debt:Opening["cards"][number]={id:"debt",title:"가상 할부",accountId:card.id,date:"2026-11-30",due:null,total:25000,paid:10000,
  unbilled:null,installments:3,completed:1,interest:null,note:""};
const asset:Opening["assets"][number]={id:"balance",title:"가상 잔액",kind:"bank",date:"2026-11-30",accountId:bank.id,
  amount:60000,valuation:null,count:null,note:"",transferIds:[]};
const opening:Opening={...blankOpening,start:"2026-12-01",asOf:"2026-11-30",loans:[loan],cards:[debt],assets:[asset],rates:[
  {id:"rate",loanId:loan.id,date:"2026-12-01",rate:4.3,note:""},
],payments:[
  {id:"loan-payment",targetId:loan.id,kind:"loan",date:"2026-12-12",principal:10000,interest:200,priorInterest:200,installments:null,entryId:null,note:""},
  {id:"card-payment",targetId:debt.id,kind:"card",date:"2026-12-12",principal:15000,interest:0,installments:2,entryId:withdrawal.id,note:""},
]};

test("opening balances, loan principal, interest and card debt recalculate without duplicating a linked withdrawal",()=>{
  const finance={...emptyData.finance,accounts:[bank,card],opening};
  const ledger=[expense,withdrawal,internal,salary];
  assert.ok(parseDocument("finance",finance).success);
  assert.equal(financeLinkError(finance,ledger,[],baseball,subscriptions),"");
  assert.notEqual(financeLinkError(finance,ledger.filter(row=>row.id!==withdrawal.id),[],baseball,subscriptions),"");
  const rows=actualFlows([],[],ledger,[],baseball,subscriptions,opening);
  assert.deepEqual(cardSummary(opening,debt),{paid:25000,remaining:0,installments:0,completed:3});
  assert.deepEqual(loanSummary(opening,loan,finance),{principal:10000,remaining:20000,interest:200,lifetimeInterest:700,unpaid:800,rate:4.3});
  assert.equal(openingAssetBalance(asset,finance,rows),93000);
  assert.deepEqual([actualTotals(rows).consumption,actualTotals(rows).outflow],[15200,25200]);
  assert.equal(cardSummary({...opening,payments:[]},debt).remaining,15000);
  assert.equal(openingSchema.safeParse({...opening,asOf:"2026-12-01"}).success,false);
  assert.equal(openingSchema.safeParse({...opening,payments:[{...opening.payments[0],principal:31000}]}).success,false);
});
