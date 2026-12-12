import assert from "node:assert/strict";
import test from "node:test";
import {accountDetails,accountLabel,createMonth,initialFinance,type Account,type Rule} from "../src/features/finance/model.ts";
import {accountUsage,changeAccount,paymentMatches} from "../src/features/finance/account-management.ts";
import {actualFlows,actualTotals,financeLinkError,settlementCashAccountError} from "../src/features/finance/ledger/flows.ts";
import {accountKind,blankDetails,blankFilters,ledgerReferenceError,matchesLedger,type LedgerDetails} from "../src/features/finance/ledger/model.ts";
import {exportLedger,parseLedgerImport} from "../src/features/finance/ledger/import.ts";
import {openingAssetBalance} from "../src/features/finance/opening/model.ts";
import {initialBaseball} from "../src/features/baseball/model.ts";
import {initialSubscriptions} from "../src/features/subscriptions/model.ts";
import {tableRows} from "../src/features/shared/import.ts";
import {parseDocument} from "../src/services/workspace-validation.ts";
import type {Settlements} from "../src/features/settlements/model.ts";
import type {Entry} from "../src/features/modules.ts";

const bank={id:"bank",kind:"bank",institution:"가상 은행",name:""} as const;
const wallet={id:"wallet",kind:"cash",institution:"",name:"지갑"} as const;
const accounts:Account[]=[bank,wallet];
const state={...initialFinance("2026-12-01"),accounts,rules:[]};
const base={...blankDetails,method:"cash" as const,accountId:wallet.id};
const row=(id:string,group:string,amount:number,ledger:LedgerDetails=base):Entry=>({id,title:id,date:"2026-12-12",group,amount,detail:"",ledger});
const cashRule:Rule={...initialFinance("2026-12-01").rules[0],payment:{method:"cash",accountId:"wallet"}};

test("현금 등록·유형 변경·기존 미지정 거래와 결제 방식 검증",()=>{
  assert.deepEqual(accountDetails.parse({kind:"cash"}),{kind:"cash",institution:"",name:""});
  assert.equal(accountDetails.safeParse({kind:"bank",name:"별칭"}).success,false);
  assert.equal(accountLabel({...wallet,name:"현금"}),"현금");
  assert.equal(accountLabel(wallet),"현금 · 지갑");
  assert.equal(accountKind("cash"),"cash");
  assert.ok(paymentMatches(wallet,"cash"));
  assert.ok(!paymentMatches(wallet,"transfer"));
  const old={...cashRule,payment:{method:"transfer" as const,accountId:bank.id}};
  assert.equal(changeAccount({...state,rules:[old]},{...wallet,id:bank.id},"cash").rules[0].payment.method,"cash");
  const legacy=row("legacy","지출",500,{...base,accountId:null});
  assert.ok(matchesLedger(legacy,{...blankFilters,account:"cash"}));
  assert.equal(ledgerReferenceError([legacy],[],accounts,[]),"");
  assert.notEqual(ledgerReferenceError([row("bad","지출",500,{...base,accountId:bank.id})],[],accounts,[]),"");
  assert.ok(parseDocument("finance",{...state,rules:[cashRule],monthly:createMonth([cashRule],[],"2026-12")}).success);
});

test("현금 CSV는 별칭·ID를 매핑하고 동명 지갑과 기존 이체 표기를 처리한다",()=>{
  const copy={...wallet,id:"wallet2"};
  const transfer:Entry={...row("withdrawal","수입",5000),ledger:{...base,role:"internal",cashTransferAccountId:bank.id}};
  const [csv]=tableRows(exportLedger([transfer],[],[...accounts,copy]));
  assert.equal(parseLedgerImport(csv,[...accounts,copy],[],[]).row?.ledger?.cashTransferAccountId,bank.id);
  assert.equal(parseLedgerImport(csv,[...accounts,copy],[],[]).row?.ledger?.accountId,wallet.id);
  assert.equal(parseLedgerImport({...csv,"결제수단 ID":"","결제수단·입금 계좌":"지갑","집계 구분":"본인 계좌 간 이체"},accounts,[],[]).row?.ledger?.accountId,"wallet");
  assert.ok(parseLedgerImport({...csv,"결제수단 ID":""},[...accounts,copy],[],[]).error);
  assert.ok(parseLedgerImport({...csv,"현금 이동 은행 계좌":"wallet"},accounts,[],[]).error);
});

test("현금 인출·입금은 이동액만 집계하고 각각의 기초 잔액을 갱신한다",()=>{
  const transfer={...base,role:"internal" as const,cashTransferAccountId:bank.id};
  const withdrawal=row("withdraw","수입",5000,transfer);
  const deposit=row("deposit","지출",2000,transfer);
  const income=row("income","수입",1000);
  const expense=row("expense","지출",500);
  assert.equal(ledgerReferenceError([withdrawal,deposit],[],accounts,[]),"");
  assert.equal(accountUsage(state,initialSubscriptions,bank.id,[withdrawal]).history,1);
  const rows=actualFlows([],[],[withdrawal,deposit,income,expense],[],initialBaseball,initialSubscriptions,undefined,accounts);
  const report=actualTotals(rows);
  assert.deepEqual([report.movement,report.income,report.consumption,report.outflow],[7000,1000,500,500]);
  const asset={id:"asset",title:"가상 잔액",date:"2026-12-01",amount:10000,valuation:null,count:null,note:"",transferIds:[]};
  assert.equal(openingAssetBalance({...asset,kind:"cash",accountId:null},state,rows),13500);
  assert.equal(openingAssetBalance({...asset,kind:"bank",accountId:bank.id},state,rows),7000);
});

test("현금 고정지출과 대납 수령을 연결하고 잘못된 계좌와 중복 수입을 방지한다",()=>{
  const payment={id:"payment",title:"가상 대납",date:"2026-12-12",amount:5000,method:"cash" as const,account:"",accountId:wallet.id,entryId:null};
  const receipt={id:"receipt",personId:"case",date:"2026-12-12",amount:3000,method:"cash" as const,account:"",accountId:wallet.id,note:"",entryId:"income"};
  const cases:Settlements=[{id:"case",title:"가상 대납",date:"2026-12-12",note:"",payments:[payment],debits:[],own:2000,
    kind:"advance",name:"가상 가족",target:3000,cardInstallments:null,repayment:"free",start:null,end:null,planAmount:null,plans:[],adjustments:[],receipts:[receipt]}];
  const income=row("income","수입",3000);
  assert.ok(parseDocument("settlements",cases).success);
  assert.equal(settlementCashAccountError(cases,[income],accounts),"");
  assert.notEqual(settlementCashAccountError(cases,[income],[bank]),"");
  assert.notEqual(settlementCashAccountError(cases,[income],[bank,{...wallet,archived:true}],[]),"");
  const [planned]=createMonth([cashRule],[],"2026-12");
  const paid={...planned,paidOn:"2026-12-12",paidAmount:1000};
  assert.equal(financeLinkError({...state,monthly:[paid]},[income],cases,initialBaseball,initialSubscriptions),"");
  const flows=actualFlows([paid],[],[income],cases,initialBaseball,initialSubscriptions,undefined,accounts);
  const report=actualTotals(flows);
  assert.deepEqual([report.income,report.refunds,report.consumption,report.outflow],[0,3000,3000,6000]);
  assert.ok(flows.every(flow=>flow.ledger?.accountId===wallet.id && flow.ledger.method==="cash"));
});
