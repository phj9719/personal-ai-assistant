import assert from "node:assert/strict";
import test from "node:test";
import {actualFlows,actualTotals} from "../src/features/finance/ledger/flows.ts";
import {blankDetails,blankFilters} from "../src/features/finance/ledger/model.ts";
import {calendarGroups,grouped,monthlyCalendar,paymentAmount} from "../src/features/finance/ledger/statistics-data.ts";
import {initialBaseball} from "../src/features/baseball/model.ts";
import {initialSubscriptions} from "../src/features/subscriptions/model.ts";
import {createMonth,initialFinance} from "../src/features/finance/model.ts";
import type {Entry} from "../src/features/modules.ts";

const date="2024-02-29";
const card:Entry={id:"card",title:"가상 할부 구매",date,group:"지출",amount:60000,detail:"가상 메모",
  ledger:{...blankDetails,method:"card",categoryId:"food",installment:{months:3,interestType:"free",estimatedInterest:0,firstDue:null}}};
const debit:Entry={id:"debit",title:"가상 카드 출금",date,group:"지출",amount:20000,detail:"",
  ledger:{...blankDetails,method:"debit",role:"cardSettlement"}};
const transfer:Entry={...debit,id:"transfer",title:"가상 자산 이동",ledger:{...blankDetails,method:"transfer",role:"internal"}};
const fixed=createMonth(initialFinance(date).rules,[],"2024-02").map(row=>({...row,paidOn:date,paidAmount:9000}));
const rows=actualFlows(fixed,[],[card,debit,transfer],[],initialBaseball,initialSubscriptions);

test("분류 상세는 해당 통계의 집계 금액과 원본 거래 연결을 유지한다",()=>{
  const categories=grouped(rows,row=>[row.ledger?.categoryId ?? "none","가상 분류"],row=>row.consumption);
  assert.equal(categories.reduce((sum,item)=>sum+item.amount,0),actualTotals(rows).consumption);
  const group=categories.find(row=>row.key==="food")!;
  assert.deepEqual(group.items.map(item=>[item.row.sourceId,item.amount]),[["card",60000]]);
  const methods=grouped(rows,row=>[row.ledger?.method ?? "",row.ledger?.method ?? ""],paymentAmount);
  assert.ok(!methods.flatMap(row=>row.items).some(item=>item.row.sourceId==="transfer"));
});

test("윤년 달력은 같은 기간과 분류, 고정·변동, 실제 출금의 집계 조건을 보존한다",()=>{
  assert.equal(monthlyCalendar("2024-02").dates.at(-1),date);
  assert.equal(monthlyCalendar("2024-02").first,4);
  const consume=calendarGroups(rows,blankFilters,"all","2024-02","consumption");
  assert.equal(consume[0].amount,69000);
  assert.equal(consume[0].count,2);
  assert.equal(calendarGroups(rows,blankFilters,"all","2024-02","outflow")[0].amount,29000);
  assert.equal(calendarGroups(rows,blankFilters,"fixed","2024-02","consumption")[0].amount,9000);
  assert.equal(calendarGroups(rows,blankFilters,"variable","2024-02","outflow")[0].amount,20000);
  assert.equal(calendarGroups(rows,{...blankFilters,category:"food"},"all","2024-02","consumption")[0].amount,60000);
  assert.deepEqual(calendarGroups(rows,{...blankFilters,to:"2024-02-28"},"all","2024-02","consumption"),[]);
});
