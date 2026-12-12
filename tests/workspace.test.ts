import assert from "node:assert/strict";
import test from "node:test";
import { sampleRecords } from "../src/features/modules.ts";
import { accountDetails, accountLabel, accountSuggestions, accountTextLimit, initialFinance, createMonth } from "../src/features/finance/model.ts";
import { accountLifecycleError, accountUsage, changeAccount, conflictingPayments } from "../src/features/finance/account-management.ts";
import { initialSubscriptions, type Subscription, type Payment } from "../src/features/subscriptions/model.ts";
import { sampleUtilities } from "../src/features/utilities/model.ts";
import { parseDocument, importRequest, writeRequest } from "../src/services/workspace-validation.ts";
import { isSameOrigin } from "../src/services/workspace-access.ts";

const today = "2026-11-27";

test("accepts browser datasets and rejects duplicate or invalid expenses and bills",()=>{
  const records = sampleRecords(today);
  assert.ok(parseDocument("records",records).success);
  assert.equal(parseDocument("records",{...records,finance:[...records.finance,records.finance[0]]}).success,false);
  assert.equal(parseDocument("records",{...records,inventory:[{...records.inventory[0],amount:-1}]}).success,false);
  const finance = initialFinance(today);
  const monthly = createMonth(finance.rules,[],"2026-11");
  assert.ok(parseDocument("finance",{...finance,monthly}).success);
  assert.equal(parseDocument("finance",{...finance,monthly:[...monthly,monthly[0]]}).success,false);
  assert.equal(parseDocument("finance",{...finance,monthly:[{...monthly[0],paidAmount:100}]}).success,false);
  const utility = sampleUtilities(today);
  assert.ok(parseDocument("utilities",utility).success);
  assert.equal(parseDocument("utilities",{...utility,bills:[...utility.bills,utility.bills[0]]}).success,false);
  const bills = [
    {...utility.bills[0],scope:"reference",parking:0},
    {...utility.bills[0],scope:"personal",parking:null},
  ];
  assert.ok(parseDocument("utilities",{...utility,bills}).success);
  assert.equal(parseDocument("utilities",{...utility,bills:[{...bills[0],parking:-1}]}).success,false);
  const legacy = Object.fromEntries(Object.entries(bills[0]).filter(([key])=>key!=="parking" && key!=="parkingInBase"));
  assert.ok(parseDocument("utilities",{...utility,bills:[legacy]}).success);
  const oldPayload = {...utility,bills:[{...legacy,parkingInBase:true,parking:6000}]};
  const read = parseDocument("utilities",oldPayload);
  assert.ok(read.success);
  assert.deepEqual(read.data,oldPayload);
  assert.ok(writeRequest.safeParse({domain:"utilities",revision:0,value:utility,confirmedOutsideResidence:true}).success);
});

test("accepts optional payment aliases without losing links and uses a shared display name",()=>{
  const finance = initialFinance(today);
  const monthly = createMonth(finance.rules,[],today.slice(0,7));
  const [old] = finance.accounts;
  const base = {id:old.id,kind:old.kind,institution:" 가상 은행 "};
  assert.equal(accountLabel(old),"가상 은행 · 예시 생활비 계좌");

  for (const [fields,name,label] of [
    [{}, "", "가상 은행"],
    [{name:null}, "", "가상 은행"],
    [{name:"   "}, "", "가상 은행"],
    [{name:" 가상 은행 "}, "가상 은행", "가상 은행"],
    [{name:" 가상 생활비 "}, "가상 생활비", "가상 은행 · 가상 생활비"],
  ] as const) {
    const raw = {...base,...fields};
    const result = parseDocument("finance",{...finance,monthly,accounts:[raw]});
    assert.ok(result.success);
    const data = result.data as typeof finance;
    assert.equal(data.accounts[0].name,name);
    assert.equal(accountLabel(data.accounts[0]),label);
    assert.equal(data.rules[0].payment.accountId,base.id);
    assert.equal(data.monthly[0].payment.accountId,base.id);
    assert.deepEqual(accountDetails.parse({kind:raw.kind,institution:raw.institution,...fields}),
      {kind:base.kind,institution:"가상 은행",name});
  }

  for (const invalid of [
    {...base,institution:"  "},{...base,institution:undefined},{...base,kind:undefined},
    {...base,kind:"other"},{...base,name:42},{...base,name:"가".repeat(accountTextLimit+1)},
  ]) {
    assert.equal(parseDocument("finance",{...finance,accounts:[invalid]}).success,false);
  }
  assert.deepEqual(accountSuggestions([
    {...old,name:""},{...old,id:"duplicate-label",name:old.institution},{...old,id:"archived",archived:true},
  ]),["가상 은행"]);
});

test("changes account types and keeps historic payment methods and account IDs",()=>{
  const finance = initialFinance(today);
  const [account] = finance.accounts;
  const month = today.slice(0,7);
  const [row] = createMonth(finance.rules,[],month);
  const paid = {...row,month:"2026-12",due:"2026-12-20",paidOn:"2026-12-20",paidAmount:1000};
  const old = {...finance,monthly:[row,paid]};
  const card = {...account,kind:"card" as const};
  assert.equal(conflictingPayments(old,card).length,2);
  assert.equal(parseDocument("finance",{...old,accounts:[card]}).success,false);
  const changed = changeAccount(old,card,"card");
  assert.equal(changed.accounts[0].id,account.id);
  assert.equal(changed.rules[0].payment.method,"card");
  assert.equal(changed.monthly[0].payment.method,"card");
  assert.deepEqual(changed.monthly[1],paid);
  assert.ok(parseDocument("finance",changed).success);
  const bank = changeAccount(changed,account,"transfer");
  assert.equal(bank.rules[0].payment.method,"transfer");
  assert.deepEqual(bank.monthly[1],paid);
});

test("deletes unused accounts, requires detachment for active references and preserves history",()=>{
  const finance = initialFinance(today);
  const [account] = finance.accounts;
  const subscriptions = {...initialSubscriptions,
    services:[{id:"service",title:"가상 구독",status:"active",accountId:account.id} as Subscription]};
  const noRules = {...finance,rules:[]};
  const removed = {...noRules,accounts:[]};
  const archived = {...noRules,accounts:[{...account,archived:true}]};
  assert.equal(accountLifecycleError(noRules,removed,initialSubscriptions,initialSubscriptions),"");
  assert.deepEqual(accountUsage(finance,subscriptions,account.id),{
    live:["고정 지출 설정 · 예시 인터넷 요금","구독 서비스 · 가상 구독"],history:0,
  });
  assert.match(accountLifecycleError(finance,removed,subscriptions,initialSubscriptions),/삭제할 수 없습니다/);
  assert.match(accountLifecycleError(noRules,archived,subscriptions,subscriptions),/해제하거나 바꾼 뒤/);

  const history = {...subscriptions,services:[{...subscriptions.services[0],accountId:null}],
    payments:[{id:"payment",serviceId:"service",state:"paid",accountId:account.id} as Payment]};
  assert.deepEqual(accountUsage(noRules,history,account.id),{live:[],history:1});
  assert.equal(accountLifecycleError(noRules,archived,history,history),"");
  assert.match(accountLifecycleError(archived,archived,history,subscriptions),/새 내역/);
});

test("requires explicit import confirmation and rejects a client-supplied owner",()=>{
  assert.ok(importRequest.safeParse({kind:"import",confirmed:true,data:{memories:["가상 예시"]}}).success);
  assert.equal(importRequest.safeParse({kind:"import",confirmed:false,data:{memories:[]}}).success,false);
  assert.equal(writeRequest.safeParse({domain:"memories",revision:0,value:[],userId:"another"}).success,false);
  assert.equal(parseDocument("chat",[{id:"demo",title:"가상 예시",messages:[{role:"system",content:"invalid"}]}]).success,false);
});

test("accepts only scoped monthly deletion confirmations for finance writes",()=>{
  const base = {domain:"finance",revision:1,value:initialFinance(today)};
  assert.ok(writeRequest.safeParse({...base,monthlyDeletion:{mode:"unpaid",month:"2026-11"}}).success);
  assert.ok(writeRequest.safeParse({...base,monthlyDeletion:{mode:"single",month:"2026-11",ruleId:"fixture",confirmPaid:true}}).success);
  assert.ok(writeRequest.safeParse({...base,monthlyDeletion:{mode:"selected",month:"2026-11",ruleIds:["fixture"]}}).success);
  for (const monthlyDeletion of [
    {mode:"selected",month:"2026-11",ruleIds:[]},
    {mode:"selected",month:"2026-11",ruleIds:["fixture","fixture"]},
    {mode:"selected",month:"2026-11",ruleIds:["fixture"],confirmPaid:true},
    {mode:"unpaid",month:"2026-11",confirmPaid:true},
    {mode:"unpaid",month:"2026-13"},
    {mode:"single",month:"2026-11"},
    {mode:"single",month:"2026-11",ruleId:""},
  ]) assert.equal(writeRequest.safeParse({...base,monthlyDeletion}).success,false);
  assert.equal(writeRequest.safeParse({...base,domain:"records",monthlyDeletion:{mode:"unpaid",month:"2026-11"}}).success,false);
});

test("checks write origin against the configured canonical URL",()=>{
  assert.ok(isSameOrigin("https://onharu.example.invalid","https://onharu.example.invalid"));
  assert.equal(isSameOrigin("https://onharu.example.invalid.attacker.invalid","https://onharu.example.invalid"),false);
  assert.equal(isSameOrigin(null,"https://onharu.example.invalid"),false);
  assert.equal(isSameOrigin("http://localhost:3000","http://localhost:3001"),false);
});
