import assert from "node:assert/strict";
import test from "node:test";
import {createMonth,initialFinance,type Rule} from "../src/features/finance/model.ts";
import {actualFlows,actualTotals,financeLinkError} from "../src/features/finance/ledger/flows.ts";
import {blankDetails} from "../src/features/finance/ledger/model.ts";
import {openingAssetBalance} from "../src/features/finance/opening/model.ts";
import {reimbursementError,reimbursementSummary,reimbursementDue,fixedReceivables,type ReimbursementReceipt} from "../src/features/finance/reimbursement.ts";
import {monthlyDeletionBlock} from "../src/features/finance/monthly-deletion.ts";
import {initialBaseball} from "../src/features/baseball/model.ts";
import {initialSubscriptions} from "../src/features/subscriptions/model.ts";
import {importAllowed,projectValue} from "../src/features/access/policy.ts";
import {parseDocument} from "../src/services/workspace-validation.ts";
import type {Entry} from "../src/features/modules.ts";

const accounts=[{id:"bank",kind:"bank",institution:"가상 은행",name:""},{id:"card",kind:"card",institution:"가상 카드",name:""}] as const;
const rule:Rule={id:"sample-reimburse",title:"예시 대납",purpose:"reimbursement",payment:{method:"card",accountId:"card"},
  quote:{mode:"fixed",amount:44000,min:null,max:null},timing:"exact",day:5,start:"2026-01-01",end:null,active:true,utility:null,
  reimbursement:{amount:44000,person:"예시 가족",day:31,method:"cash",automatic:true,note:""}};
const planned=createMonth([rule],[],"2026-02")[0];
const paid={...planned,paidOn:"2026-02-05",paidAmount:44000};
const cash:ReimbursementReceipt={id:"cash",date:"2026-02-11",amount:44000,method:"cash",accountId:null,entryId:null,note:""};
const flows=(rows:typeof paid[],ledger:Entry[]=[])=>actualFlows(rows,[],ledger,[],initialBaseball,initialSubscriptions,undefined,[...accounts]);

test("전액 대납은 승인액과 미수금만 잡고 현금 수령은 자산만 늘린다",()=>{
  assert.equal(reimbursementDue(planned),"2026-02-28");
  assert.equal(reimbursementSummary(planned)?.status,"결제 예정");
  assert.equal(fixedReceivables([planned],"2026-02").balance,0);
  assert.equal(fixedReceivables([paid],"2026-02","2026-02-06").balance,44000);
  assert.equal(fixedReceivables([paid],"2026-02","2026-02-06").scheduled,44000);
  const completed={...paid,reimbursement:{...paid.reimbursement!,receipts:[cash]}};
  const rows=flows([completed]);
  const total=actualTotals(rows);
  assert.deepEqual([total.paid,total.cardPurchases,total.consumption,total.refunds,total.income,total.outflow],[44000,44000,0,44000,0,0]);
  assert.equal(reimbursementSummary(completed)?.balance,0);
  assert.equal(openingAssetBalance({id:"cash",title:"가상 현금",kind:"cash",date:"2026-02-01",amount:0,accountId:null,count:null,valuation:null,note:"",transferIds:[]},
    initialFinance("2026-02-01"),rows),44000);
});

test("변동 일부 대납, 지난달 회수, 분할 수령 수정·삭제와 부담 전환을 함께 집계한다",()=>{
  const partial={...paid,paidAmount:100000,quote:{mode:"variable" as const,amount:100000,min:null,max:null},
    reimbursement:{...paid.reimbursement!,amount:70000,receipts:[{...cash,amount:30000},{...cash,id:"deposit",date:"2026-03-01",amount:20000,method:"deposit" as const,accountId:"bank"}]}};
  assert.equal(reimbursementError(partial),"");
  assert.deepEqual(reimbursementSummary(partial),{own:30000,received:50000,adjusted:0,balance:20000,status:"부분 입금"});
  assert.equal(fixedReceivables([partial],"2026-02","2026-02-28").balance,40000);
  assert.equal(actualTotals(flows([partial]).filter(row=>row.date.startsWith("2026-03"))).refunds,20000);
  const corrected={...partial,reimbursement:{...partial.reimbursement,receipts:[{...cash,amount:25000}]}};
  assert.equal(reimbursementSummary(corrected)?.balance,45000);
  const adjusted={...corrected,reimbursement:{...corrected.reimbursement,adjustments:[
    {id:"waive",kind:"waive" as const,amount:10000,note:"",date:"2026-03-02"},
    {id:"assume",kind:"assume" as const,amount:35000,note:"",date:"2026-03-04"},
  ]}};
  assert.equal(reimbursementError(adjusted),"");
  assert.equal(reimbursementSummary(adjusted)?.status,"정산 종결");
  assert.equal(actualTotals(flows([adjusted])).fixedConsumption,75000);
  assert.notEqual(reimbursementError({...paid,paidAmount:43000}),"");
  assert.notEqual(reimbursementError({...adjusted,reimbursement:{...adjusted.reimbursement,receipts:[cash]}}),"");
  assert.notEqual(monthlyDeletionBlock(corrected,initialSubscriptions),"");
});

test("정산과 카드 대금에 연결된 원본 입금·지출은 중복 집계되지 않는다",()=>{
  const entry:Entry={id:"entry",title:"가상 카드 승인",group:"지출",date:paid.paidOn,amount:44000,detail:"",
    ledger:{...blankDetails,method:"card",accountId:"card"}};
  const withdrawal:Entry={...entry,id:"withdrawal",date:"2026-03-05",
    ledger:{...blankDetails,role:"cardSettlement",method:"debit",accountId:"bank"}};
  const deposit:Entry={...entry,id:"deposit",group:"수입",date:cash.date,ledger:{...blankDetails,method:"cash"}};
  const linked={...paid,entryId:entry.id,reimbursement:{...paid.reimbursement!,receipts:[{...cash,entryId:deposit.id}]}};
  const finance={...initialFinance("2026-02-01"),rules:[rule],accounts:[...accounts],monthly:[linked]};
  assert.ok(parseDocument("finance",finance).success);
  assert.equal(financeLinkError(finance,[entry,deposit,withdrawal],[],initialBaseball,initialSubscriptions),"");
  assert.notEqual(financeLinkError(finance,[entry,withdrawal],[],initialBaseball,initialSubscriptions),"");
  const totals=actualTotals(flows([linked],[entry,deposit,withdrawal]));
  assert.deepEqual([totals.income,totals.refunds,totals.consumption,totals.outflow,totals.cardPurchases],[0,44000,0,44000,44000]);
});

test("동일 월 중복 생성 방지, 수동 정산과 과거 스냅샷 보존, 고정지출 메뉴 권한",()=>{
  const changed={...rule,reimbursement:{...rule.reimbursement!,amount:5000,automatic:false}};
  assert.deepEqual(createMonth([changed],[paid],"2026-02"),[paid]);
  const next=createMonth([changed],[paid],"2026-03").find(row=>row.month==="2026-03")!;
  assert.equal(next.reimbursement?.amount,5000);
  assert.equal(next.reimbursement?.tracking,false);
  const finance={...initialFinance("2026-02-01"),rules:[rule],accounts:[...accounts],monthly:[paid]};
  const menus=new Set(["finance","accounts","settlements"]);
  assert.equal(importAllowed("finance",finance,menus),false);
  assert.deepEqual((projectValue("finance",finance,menus) as typeof finance).monthly,[]);
  assert.equal(parseDocument("finance",{...finance,monthly:[paid,paid]}).success,false);
});

test("일반 고정 소비, 저축, 투자, 자금 이동과 변동 소비를 분리한다",()=>{
  const rows=(["consumption","savings","investment","movement"] as const).map(purpose=>
    ({...paid,ruleId:purpose,reimbursement:undefined,purpose,payment:{accountId:"bank",method:"transfer" as const}}));
  const report=actualTotals(flows(rows,[{id:"expense",title:"가상 식사",detail:"",group:"지출",date:paid.paidOn,amount:5000}]));
  assert.deepEqual([report.fixedConsumption,report.variableConsumption,report.savings,report.investment,report.movement,report.outflow],[44000,5000,44000,44000,44000,137000]);
});
