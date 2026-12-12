"use client";

import {fixedReceivables} from "../reimbursement";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import type {Entry} from "../../modules";
import {Cards,Editor,Input,Select,field,options} from "../../shared/panel";
import {parseNumber,shiftMonth,validMonth} from "../../utilities/model";
import {adjusted,balance,principal,type Settlements} from "../../settlements/model";
import type {Baseball} from "../../baseball/model";
import type {Subscriptions} from "../../subscriptions/model";
import {installmentHistory,installmentSchedule,installmentSummary,interestTypes,purchasePlan} from "../installments/model";
import {accountLabel,financeStatistics,type FinanceState} from "../model";
import {actualFlows,actualTotals,reservedEntries,sumAmounts} from "../ledger/flows";
import {defaultCategories} from "../ledger/model";
import {ledgerWon} from "../ledger/view";
import type {UtilityState} from "../../utilities/model";
import {assetKinds,blankOpening,cardSummary,historicalTotal,loanSummary,metrics,openingAssetBalance,openingInstallmentSchedule,openingReferenceError,openingSchema,type Opening} from "./model";

type Store = "history"|"assets"|"loans"|"cards"|"rates"|"payments";
type Draft = {store:Store;row?:ObjectRow;prefill?:ObjectRow};
type ObjectRow = Record<string,unknown>;
type FormField={name:string;label:string;type?:"text"|"date"|"money"|"number"|"memo"|"select"|"multi";choices?:[string,string][];required?:boolean};
const fields=(...items:FormField[])=>items;
const f=(name:string,label:string,type:FormField["type"]="text",required=false):FormField=>({name,label,type,required});
const select=(name:string,label:string,choices:Record<string,string>|[string,string][],required=false):FormField=>
  ({name,label,type:"select",choices:Array.isArray(choices) ? choices : Object.entries(choices),required});
const labels={history:"이전 누적 금액",assets:"기초 자산",loans:"대출",cards:"카드 미결제·할부",rates:"금리 변경",payments:"이후 납부"};
const format=(value:number|null)=>value===null ? "미입력" : ledgerWon(value);
const known=(values:(number|null)[])=>values.some(value=>value!==null) ? sumAmounts(values.map(value=>value ?? 0)) : null;
const combined=(a:number|null,b:number|null)=>known([a,b]);

function readField(form:FormData,item:FormField) {
  const value=field(form,item.name);
  if (item.type==="multi") return form.getAll(item.name).map(String);
  if (item.type==="money") return parseNumber(value,"원");
  if (item.type==="number") return value ? Number(value) : null;
  if (item.type==="date" || item.type==="select") return value || null;
  return value;
}
function EditFields({items,row}:{items:FormField[];row:ObjectRow}) {
  return <>{items.map(item=>{
    const value=row[item.name];
    if (item.type==="multi" || item.type==="select") {
      return <label key={item.name}>{item.label}<select name={item.name} multiple={item.type==="multi"} required={item.required}
        defaultValue={item.type==="multi" ? (value as string[] ?? []) : String(value ?? "")}>
        {item.type!=="multi" && <option value="">미지정</option>}{item.choices?.map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>;
    }
    if (item.type==="memo") return <label key={item.name}>{item.label}<textarea name={item.name} defaultValue={String(value ?? "")} rows={3} maxLength={1000}/></label>;
    return <Input key={item.name} name={item.name} label={item.label} type={item.type==="money" ? "text" : item.type}
      step={item.type==="number" ? 0.0001 : undefined} value={typeof value==="number" || typeof value==="string" ? value : ""} required={item.required}/>;
  })}</>;
}

export function OpeningView({state,ledger,settlements,baseball,subscriptions,utilities,today,save,onSettlements}:{
  state:FinanceState;ledger:Entry[];settlements:Settlements;baseball:Baseball;subscriptions:Subscriptions;utilities:UtilityState;today:string;
  save:(state:FinanceState)=>Promise<boolean>;onSettlements?:()=>void;
}) {
  const data=state.opening ?? blankOpening;
  const [editing,setEditing]=useState<Draft|null>(null);
  const [deleting,setDeleting]=useState<Draft|null>(null);
  const [month,setMonth]=useState(today.slice(0,7));
  const [installmentAccount,setInstallmentAccount]=useState("");
  const [installmentStatus,setInstallmentStatus]=useState("all");
  const [notice,setNotice]=useState("");
  const actual=actualFlows(state.monthly,state.transfers,ledger,settlements,baseball,subscriptions,data,state.accounts);
  const reserved=reservedEntries(settlements,baseball,subscriptions,state.monthly);
  const uses=new Set(data.payments.flatMap(row=>row.entryId ? [row.entryId] : []));
  const accountOptions=(kind?:"bank"|"card")=>state.accounts
    .filter(row=>(!row.archived && (!kind || row.kind===kind)) || row.id===editing?.row?.accountId)
    .map(row=>[row.id,accountLabel(row)] as [string,string]);
  const categories=state.categories ?? defaultCategories;
  const [assetType,setAssetType]=useState<keyof typeof assetKinds>("bank");
  const [dimension,setDimension]=useState<"total"|"category"|"account">("total");
  const [metric,setMetric]=useState<keyof typeof metrics>("consumption");
  const start=editing?.row ?? editing?.prefill ?? {};
  const paymentKind=start.kind==="installment" ? "installment" : start.kind==="card" ? "card" : "loan";
  const optionsByStore:Record<Store,FormField[]>={
    history:fields(f("year","연도 (전체는 비워 두세요)"),f("month","월 (01~12)"),f("amount","누적 금액 (원)","money")),
    assets:fields(f("title","자산 이름","text",true),f("date","기준일","date",true),
      ...(assetType==="bank" ? [select("accountId","은행 계좌",accountOptions("bank"),true)] : []),
      f("amount",assetType==="investment" ? "누적 투자 원금 (원)" : "기초 잔액·누적 납입액 (원)","money"),
      ...(assetType==="investment" ? [f("valuation","투자 평가금액 (원)","money")] : []),
      ...(assetType==="housing" ? [f("count","청약 인정 회차","number")] : []),
      ...(assetType!=="bank" ? [{...select("transferIds","연결할 저축·투자 납입 내역",state.transfers.map<[string,string]>(row=>[row.id,row.date+" · "+row.title+" · "+ledgerWon(row.amount)])),type:"multi" as const}] : []),
      f("note","비고","memo")),
    loans:fields(f("title","대출명","text",true),f("institution","금융기관"),f("loanType","대출 유형"),f("date","기준일","date",true),
      f("initial","최초 대출 원금 (원)","money"),f("remaining","기준일 남은 원금 (원)","money"),f("start","대출 시작일","date"),f("end","만기일","date"),
      f("rate","연 금리 (%)","number"),f("repayment","상환 방식"),f("previousPrincipal","이전 상환 원금 (원)","money"),f("previousInterest","이전 누적 납부 이자 (원)","money"),
      f("unpaidInterest","이미 발생한 미납 이자 (원)","money"),f("monthly","예상 월 납부액 (원)","money"),
      select("ruleId","일할계산형 이자 연결",state.rules.filter(row=>row.quote.mode==="daily" && row.purpose==="consumption" && !row.utility).map<[string,string]>(row=>[row.id,row.title])),f("note","비고","memo")),
    cards:fields(f("title","카드 채무 이름","text",true),select("accountId","카드 결제수단",accountOptions("card"),true),f("date","기준일","date",true),f("due","결제 예정일","date"),
      f("total","전체 사용 금액 (원)","money"),f("paid","기준일 이미 납부한 금액 (원)","money"),f("balance","기준일 잔여 원금 (원)","money"),f("unbilled","미청구 금액 (원)","money"),f("monthly","예상 회차 납부액 (원)","money"),f("installments","전체 할부 회차","number"),
      f("completed","기준일 납부 완료 회차","number"),select("interestType","할부 이자 유형",interestTypes),f("interest","예상 잔여 할부 이자 (원)","money"),f("note","비고","memo")),
    rates:fields(f("date","변경 적용일","date",true),f("rate","연 금리 (%)","number",true),f("note","비고","memo")),
    payments:fields(f("date","실제 납부일","date",true),f("principal",paymentKind==="loan" ? "상환 원금 (원)" : "카드 납부 원금 (원)","money"),f("interest","납부 이자 (원)","money"),
      ...(paymentKind!=="loan" ? [f("installments","이번 납부 완료 회차","number")] : [f("priorInterest","기준일 미납 이자 상환분 (원)","money")]),
      select("entryId","기존 거래 연결",ledger.filter(row=>row.group==="지출" && !reserved.has(row.id) && (!uses.has(row.id) || row.id===start.entryId)
        && (paymentKind!=="loan" ? row.ledger?.role==="cardSettlement" && (paymentKind!=="installment" || !row.ledger.singleDebit) : !row.ledger || row.ledger.role==="ordinary"))
        .map<[string,string]>(row=>[row.id,row.date+" · "+row.title+" · "+ledgerWon(row.amount)])),f("note","비고","memo")),
  };
  function open(store:Store,row?:ObjectRow,prefill?:ObjectRow) {
    setEditing({store,row,prefill});
    setAssetType((row?.kind as keyof typeof assetKinds) ?? "bank");
    setDimension((row?.dimension as typeof dimension) ?? "total");
    setMetric((row?.metric as typeof metric) ?? "consumption");
  }
  async function persist(next:Opening,success:string) {
    const parsed=openingSchema.safeParse(next);
    if (!parsed.success) return "기준일, 종료일, 금액, 중복 또는 연결 내역을 확인해 주세요.";
    const nextState={...state,opening:parsed.data};
    const issue=openingReferenceError(nextState,ledger,reserved,state);
    if (issue) return issue;
    if (!await save(nextState)) return "저장하지 못했습니다.";
    setNotice(success);return "";
  }
  function actions(store:Store,row:ObjectRow) {
    return <div className="row-actions"><Button variant="outline" onClick={()=>open(store,row)}>수정</Button>
      <Button variant="ghost" onClick={()=>setDeleting({store,row})}>삭제</Button></div>;
  }
  function list(store:Store,heading:string,rows:ObjectRow[],content:(row:ObjectRow)=>React.ReactNode) {
    return <section className="panel"><div className="finance-heading"><h2>{heading}</h2>
      <Button variant="outline" onClick={()=>open(store,undefined,{date:data.asOf ?? today})}>등록</Button></div>
      {!rows.length && <p className="empty">등록한 내역이 없습니다.</p>}
      <ul className="rows finance-rows">{rows.map(row=><li key={String(row.id)}><div>{content(row)}</div>{actions(store,row)}</li>)}</ul>
    </section>;
  }
  const beforeRows=data.start ? actual.filter(row=>row.date<data.start!) : [];
  const afterRows=data.start ? actual.filter(row=>row.date>=data.start!) : actual;
  const after=actualTotals(afterRows);
  const prior=(key:"income"|"consumption"|"savings"|"investment")=>{
    const historical=historicalTotal(data.history,key);
    const actualPrior=beforeRows.filter(row=>historical===null || (data.asOf && row.date>data.asOf));
    return combined(historical,actualPrior.length ? actualTotals(actualPrior)[key] : null);
  };
  const loans=data.loans.map(row=>loanSummary(data,row,state));
  const cards=data.cards.map(row=>cardSummary(data,row));
  const plans=ledger.flatMap(row=>{
    const plan=purchasePlan(row);
    if (!plan) return [];
    const history=installmentHistory(data.payments,plan.id);
    return [{plan,summary:installmentSummary(plan,history),schedule:installmentSchedule(plan,history)}];
  });
  const cardDebt=known([...cards.map(row=>row.remaining),...plans.map(({summary})=>summary.remaining)]);
  const debt=known([...loans.map(row=>row.remaining),...loans.map(row=>row.unpaid),cardDebt]);
  const linkedInterest=known(loans.map(row=>row.lifetimeInterest));
  const priorInterest=historicalTotal(data.history,"interest");
  const lifetimeInterest=priorInterest===null ? linkedInterest : combined(priorInterest,known(loans.map(row=>row.interest)));
  const assets=known(data.assets.map(row=>openingAssetBalance(row,state,actual)));
  const receivables=settlements.filter(row=>data.start && row.date<data.start);
  const recurring=fixedReceivables(state.monthly,today.slice(0,7),today);
  const receivable=sumAmounts([...settlements.map(balance),recurring.balance]);
  const totalAssets=combined(assets,settlements.length || recurring.balance ? receivable : null);
  const selectedYear=Number(month.slice(0,4)), selectedMonth=Number(month.slice(5));
  const monthEnd=month+"-"+new Date(Date.UTC(selectedYear,selectedMonth,0)).getUTCDate();
  const loanEstimate=known(data.loans.filter(row=>(!row.start || row.start<=monthEnd) && (!row.end || row.end>=month+"-01") &&
    loanSummary(data,row,state).remaining!==0).map(row=>row.monthly));
  const legacyPlans=data.cards.filter(row=>(row.installments ?? 0)>1).map(card=>({
    id:card.id,accountId:card.accountId,remaining:cardSummary(data,card).remaining,archived:false,schedule:openingInstallmentSchedule(data,card),
  }));
  const installmentPlans=[...legacyPlans,...plans.map(({plan,summary,schedule})=>({
    id:plan.id,accountId:plan.accountId,remaining:summary.remaining,archived:!!plan.terms.archived,schedule,
  }))];
  const filteredPlans=installmentPlans.filter(row=>(!installmentAccount || row.accountId===installmentAccount) &&
    (installmentStatus==="all" || (installmentStatus==="complete" ? row.remaining===0 : !row.archived && row.remaining!==0)));
  const filteredIds=new Set(filteredPlans.map(row=>row.id));
  const scheduleByMonth=new Map<string,{amount:number;unknown:boolean}>();
  for (const row of filteredPlans.flatMap(plan=>plan.schedule)) {
    if (!row.due) continue;
    const key=row.due.slice(0,7), prior=scheduleByMonth.get(key);
    scheduleByMonth.set(key,{amount:sumAmounts([prior?.amount ?? 0,row.principal,row.interest ?? 0]),unknown:!!prior?.unknown || row.interest===null});
  }
  const thisMonth=today.slice(0,7), nextMonth=shiftMonth(thisMonth,1);
  const formatSchedule=(key:string)=>{
    const row=scheduleByMonth.get(key);
    return ledgerWon(row?.amount ?? 0)+(row?.unknown ? " + 미확인 이자" : "");
  };
  const forecast=[...scheduleByMonth.keys()].filter(key=>key>=thisMonth).sort();
  const forecastMax=Math.max(1,...forecast.map(key=>scheduleByMonth.get(key)!.amount));
  const scheduled=installmentPlans.flatMap(plan=>plan.schedule.filter(row=>row.due?.startsWith(month)));
  const otherCard=data.cards.filter(row=>(row.installments ?? 0)<=1 && row.due?.startsWith(month)).map(row=>cardSummary(data,row).remaining);
  const cardEstimate=known([...otherCard,...scheduled.map(row=>row.principal+(row.interest ?? 0))]);
  const incompleteEstimate=scheduled.some(row=>row.interest===null);
  const separate=state.monthly.filter(row=>row.paidOn || !data.loans.some(loan=>loan.ruleId===row.ruleId && loan.monthly!==null));
  const planned=validMonth(month) ? financeStatistics(month,separate,[],[],utilities,[],baseball,subscriptions).remaining : {min:0,max:0,unknown:0};
  const expectedTotal=(estimate:number)=>sumAmounts([estimate,loanEstimate ?? 0,cardEstimate ?? 0]);
  return <>
    <section className="panel"><h1>기초 재무 내역</h1>
      <form onSubmit={async event=>{
        event.preventDefault();const form=new FormData(event.currentTarget);
        const issue=await persist({...data,start:field(form,"start")||null,asOf:field(form,"asOf")||null},"기초 설정을 저장했습니다.");
        if (issue) setNotice(issue);
      }}>
        <div className="finance-fields"><Input name="start" label="가계부 작성 시작일" type="date" value={data.start}/>
          <Input name="asOf" label="이전 재무 내역 기준일" type="date" value={data.asOf}/></div>
        <div><Button type="submit">기초 설정 저장</Button></div>
      </form>
    </section>
    {notice && <p role="status">{notice}</p>}
    <Cards items={[
      ["작성 이전 누적 수입",format(prior("income"))],["작성 이전 누적 소비",format(prior("consumption"))],
      ["작성 이후 수입",data.start ? ledgerWon(after.income) : "시작일 미설정"],["작성 이후 소비",data.start ? ledgerWon(after.consumption) : "시작일 미설정"],
      ["전체 누적 수입",format(combined(prior("income"),afterRows.length ? after.income : null))],["전체 누적 소비",format(combined(prior("consumption"),afterRows.length ? after.consumption : null))],
      ["작성 이전 저축",format(prior("savings"))],["작성 이전 투자",format(prior("investment"))],["누적 대출 이자",format(lifetimeInterest)],
      ["남은 대출 원금",format(known(loans.map(row=>row.remaining)))],["남은 카드 결제·할부",format(cardDebt)],
      ["총자산 (확인분)",format(totalAssets)],["총부채 (확인분)",format(debt)],["순자산 (확인분)",totalAssets===null || (debt===null && (data.loans.length>0 || data.cards.length>0 || plans.length>0)) ? "미입력" : ledgerWon(totalAssets-(debt ?? 0))],
      ["미회수 정산·대납",ledgerWon(receivable)],
    ]}/>
    <section className="panel"><h2>월별 예상 납부 금액</h2>
      <label>예상 납부 조회 월<input type="month" value={month} onChange={event=>setMonth(event.target.value)}/></label>
      {validMonth(month) && <><p><strong>확인분 합계 {ledgerWon(expectedTotal(planned.min))}{planned.max!==planned.min && " ~ "+ledgerWon(expectedTotal(planned.max))}</strong></p><p>대출 {format(loanEstimate)} · 카드 {format(cardEstimate)}{incompleteEstimate && " + 미확인 이자"} · 별도 고정지출·구독 {ledgerWon(planned.min)}
        {planned.max!==planned.min && " ~ "+ledgerWon(planned.max)}{planned.unknown>0 && " · 미정 "+planned.unknown+"건"}</p></>}
      <p className="muted">대출 예상액은 입력값을 사용합니다. 회차별 금액이 없는 카드 할부 및 조건이 부족한 미래 이자는 미정으로 둡니다.</p>
    </section>
    {list("history",labels.history,data.history,row=><>
      <strong>{metrics[row.metric as keyof typeof metrics]} · {row.year ? String(row.year)+(row.month ? "-"+row.month : "년") : "전체 기간"}</strong>
      <p>{row.dimension==="category" ? categories.find(item=>item.id===row.reference)?.name ?? "삭제된 분류"
        : row.dimension==="account" ? accountLabel(state.accounts.find(item=>item.id===row.reference)) : "전체 금액"} · {format(row.amount as number|null)}</p>
    </>)}
    {list("assets",labels.assets,data.assets,row=><><strong>{String(row.title)}</strong><p>{assetKinds[row.kind as keyof typeof assetKinds]} · 기준일 {String(row.date)}
      {row.count!==null && " · "+row.count+"회"}{row.valuation!==null && " · 평가 "+format(row.valuation as number)}
      {" · 기초 "+format(row.amount as number|null)+" · 현재 "+format(openingAssetBalance(row as Opening["assets"][number],state,actual))}</p>
      {row.note ? <p>{String(row.note)}</p> : null}</>)}
    {list("loans",labels.loans,data.loans,row=>{
      const loan=row as Opening["loans"][number], result=loanSummary(data,loan,state,today);
      return <><strong>{loan.title}</strong><p>{loan.institution} · {loan.loanType} · {loan.repayment} · 기준일 {loan.date}</p>
        <p>최초 원금 {format(loan.initial)} · 남은 원금 {format(result.remaining)} · 기준일 이전 상환 {format(loan.previousPrincipal)} · 이후 상환 {ledgerWon(result.principal)}</p>
        <p>누적 납부 이자 {format(result.lifetimeInterest)} · 미납 이자 {format(result.unpaid)} · 금리 {result.rate===null ? "미입력" : result.rate+"%"}</p>
        <p>대출 기간 {loan.start ?? "미지정"} ~ {loan.end ?? "미지정"} · 예상 월 납부액 {format(loan.monthly)}{loan.ruleId && " · 일할계산형 연결"}</p>
        {loan.note && <p>{loan.note}</p>}
        <div className="row-actions">
          <Button variant="outline" onClick={()=>open("rates",undefined,{loanId:loan.id,date:today})}>금리 변경 등록</Button>
          <Button variant="outline" onClick={()=>open("payments",undefined,{kind:"loan",targetId:loan.id,date:today})}>납부 기록</Button>
        </div>
        <ul className="rows">{data.rates.filter(rate=>rate.loanId===loan.id).sort((a,b)=>b.date.localeCompare(a.date)).map(rate=><li key={rate.id}>
          <span>{rate.date} · {rate.rate}% {rate.note}</span>{actions("rates",rate)}
        </li>)}</ul>{paymentRows("loan",loan.id)}</>;
    })}
    <section className="panel"><div className="finance-heading"><h2>할부 현황</h2>
      <Button onClick={()=>open("cards",undefined,{date:data.asOf ?? today,interestType:"unknown"})}>이전 할부 등록</Button></div>
      <div className="finance-fields">
        <label>카드 조회<select value={installmentAccount} onChange={event=>setInstallmentAccount(event.target.value)}>
          <option value="">전체 카드</option>{state.accounts.filter(account=>account.kind==="card" || installmentPlans.some(plan=>plan.accountId===account.id))
            .map(account=><option value={account.id} key={account.id}>{accountLabel(account)}</option>)}</select></label>
        <label>할부 상태<select value={installmentStatus} onChange={event=>setInstallmentStatus(event.target.value)}>
          <option value="all">전체</option><option value="active">진행 중</option><option value="complete">완납</option></select></label>
      </div>
      <Cards items={[["전체 잔여 할부 원금",format(known(filteredPlans.map(row=>row.remaining)))],
        ["진행 중인 할부",filteredPlans.filter(row=>!row.archived && row.remaining!==0).length+"건"],
        ["이번 달 납부 예정",formatSchedule(thisMonth)],["다음 달 납부 예정",formatSchedule(nextMonth)]]}/>
      <h3>카드별 잔여 원금</h3><ul className="rows">{[...new Set(filteredPlans.map(row=>row.accountId))].map(id=><li key={id ?? "none"}>
        <span>{accountLabel(state.accounts.find(row=>row.id===id))}</span>
        <strong>{format(known(filteredPlans.filter(row=>row.accountId===id).map(row=>row.remaining)))}</strong>
      </li>)}</ul>
      <h3>월별 예상 납부</h3>
      <p className="muted">예정일이 지난 회차도 실제 납부를 기록할 때까지 미납으로 유지됩니다. 날짜 미지정 회차는 월별 그래프에서 제외됩니다.</p>
      {!forecast.length && <p className="empty">표시할 예정 금액이 없습니다.</p>}
      <ul className="ledger-breakdown">{forecast.map(key=><li key={key}><label>{key} · {formatSchedule(key)}
        <progress max={forecastMax} value={scheduleByMonth.get(key)!.amount}/></label></li>)}</ul>
    </section>
    <section className="panel"><h2>가계부 카드 할부</h2>
      <p className="muted">구매 거래와 연결됩니다. 작성 시작일 이전에 이미 일부 납부한 건은 아래 카드 미결제·할부에서 기준일 잔액을 등록하세요.</p>
      {!plans.length && <p className="empty">등록된 가계부 할부가 없습니다.</p>}
      <ul className="rows finance-rows">{plans.filter(({plan})=>filteredIds.has(plan.id)).map(({plan,summary,schedule})=><li key={plan.id}>
        <details className="installment-plan">
          <summary><strong>{plan.title}</strong> · {plan.terms.archived ? "일시불 전환" : summary.remaining===0 ? "완납" : "남은 원금 "+ledgerWon(summary.remaining)}</summary>
          <p>{plan.date} · {accountLabel(state.accounts.find(row=>row.id===plan.accountId))} · {interestTypes[plan.terms.interestType]}</p>
          <p>구매 원금 {ledgerWon(plan.amount)} · 납부 원금 {ledgerWon(summary.paid)} · 남은 원금 {ledgerWon(summary.remaining)}</p>
          <p>실제 납부 합계 {ledgerWon(summary.cash)} · 실제 이자 {ledgerWon(summary.interest)} · 완료 {summary.completed}/{plan.terms.months}회 · 남은 {summary.roundsLeft}회</p>
          <p>최초 납부 예정일 {plan.terms.firstDue ?? "미지정"} · 종료 예정일 {schedule.at(-1)?.due ?? "미지정"} · 예상 총이자 {format(plan.terms.interestType==="free" ? 0 : plan.terms.estimatedInterest)}</p>
          {plan.terms.archived && <p className="muted">일시불 변경으로 이후 할부 예정액이 중단되었습니다. 기존 납부 이력과 남은 원금을 확인할 수 있습니다.</p>}
          {summary.remaining>0 && <div className="row-actions">
            {!plan.terms.archived && <Button variant="outline" onClick={()=>open("payments",undefined,{
              kind:"installment",targetId:plan.id,date:today>=plan.date ? today : plan.date,installments:1,
              principal:schedule[0]?.principal,interest:schedule[0]?.interest,
            })}>회차 납부 기록</Button>}
            <Button variant="outline" onClick={()=>open("payments",undefined,{
              kind:"installment",targetId:plan.id,date:today>=plan.date ? today : plan.date,installments:summary.roundsLeft,principal:summary.remaining,
            })}>중도 상환·완납</Button>
          </div>}
          {paymentRows("installment",plan.id)}
          {schedule.length>0 && <details><summary>남은 회차별 예상 금액</summary>
            <ul className="rows finance-rows">{schedule.map(row=><li key={row.round}><span>{row.round}회차 · {row.due ?? "예정일 미지정"}</span>
              <span>원금 {ledgerWon(row.principal)} · 이자 {format(row.interest)} · 합계 {row.interest===null ? ledgerWon(row.principal)+" + 미확인 이자" : ledgerWon(row.principal+row.interest)}</span>
            </li>)}</ul></details>}
        </details>
      </li>)}</ul>
    </section>
    {list("cards",labels.cards,data.cards.filter(row=>(row.installments ?? 0)<=1 || filteredIds.has(row.id)),row=>{
      const card=row as Opening["cards"][number], result=cardSummary(data,card), schedule=openingInstallmentSchedule(data,card);
      return <><strong>{card.title}</strong><p>{accountLabel(state.accounts.find(account=>account.id===card.accountId))} · 기준일 {card.date} · 예정일 {card.due ?? "미지정"}</p>
        <p>전체 사용 {format(card.total)} · 누적 납부 {format(result.paid)} · 남은 결제 {format(result.remaining)} · 미청구 {format(card.unbilled)}</p>
        <p>전체 할부 {card.installments ?? "미입력"} · 완료 회차 {result.completed ?? "미입력"} · 남은 회차 {result.installments ?? "미입력"} · {interestTypes[card.interestType ?? "unknown"]} · 예상 이자 {format(card.interest)} · 종료 예정일 {schedule.at(-1)?.due ?? "미지정"}</p>
        {card.note && <p>{card.note}</p>}
        <Button variant="outline" onClick={()=>open("payments",undefined,{kind:"card",targetId:card.id,date:today,principal:schedule[0]?.principal,interest:schedule[0]?.interest,installments:schedule.length ? 1 : undefined})}>카드 납부 기록</Button>
        {paymentRows("card",card.id)}</>;
    })}
    <section className="panel"><div className="finance-heading"><h2>작성 이전 정산·대납</h2>{onSettlements && <Button variant="outline" onClick={onSettlements}>정산·대납 관리로</Button>}</div>
      {!data.start ? <p>작성 시작일을 설정하면 이전 정산·대납과 이후 입금을 확인할 수 있습니다.</p> : !receivables.length && <p className="empty">등록된 이전 정산·대납이 없습니다.</p>}
      <ul className="rows finance-rows">{receivables.map(row=><li key={row.id}><div><strong>{row.title}</strong><p>최초 결제 {ledgerWon(principal(row))}
        {" · 이전 회수 "+ledgerWon(sumAmounts(row.receipts.filter(item=>item.date<data.start!).map(item=>item.amount)))}
        {" · 이후 회수 "+ledgerWon(sumAmounts(row.receipts.filter(item=>item.date>=data.start!).map(item=>item.amount)))}
        {" · 남은 회수 "+ledgerWon(balance(row))}{adjusted(row)>0 && " · 잔액 조정 "+ledgerWon(adjusted(row))}</p>
        {row.receipts.filter(item=>item.date>=data.start!).map(item=><p key={item.id}>{item.date} · {ledgerWon(item.amount)}</p>)}</div></li>)}</ul>
    </section>
    {editing && <Editor title={labels[editing.store]+(editing.row ? " 수정" : " 등록")} close={()=>setEditing(null)} submit={async form=>{
      const store=editing.store;
      const values=Object.fromEntries(optionsByStore[store].map(item=>[item.name,readField(form,item)]));
      const row={...values,id:editing.row?.id ?? crypto.randomUUID()};
      if (store==="history") Object.assign(row,{metric,dimension,year:values.year||null,month:values.month||null,reference:dimension==="total" ? null : field(form,"reference")||null});
      if (store==="assets") Object.assign(row,{kind:assetType,accountId:assetType==="bank" ? values.accountId : null,
        valuation:values.valuation ?? null,count:values.count ?? null,transferIds:values.transferIds ?? []});
      if (store==="rates") Object.assign(row,{loanId:start.loanId});
      if (store==="payments") Object.assign(row,{kind:paymentKind,targetId:start.targetId,principal:values.principal ?? 0,interest:values.interest ?? 0,installments:values.installments ?? null,priorInterest:values.priorInterest ?? undefined});
      const rows=data[store] as ObjectRow[];
      const issue=await persist({...data,[store]:editing.row ? rows.map(item=>item.id===row.id ? row : item) : [...rows,row]},"기초 재무 내역을 저장했습니다.");
      if (!issue) setEditing(null);
      return issue;
    }}>
      {editing.store==="history" && <>
        <label>종류<select value={metric} onChange={event=>setMetric(event.target.value as typeof metric)}>{options(metrics)}</select></label>
        <label>상세 기준<select value={dimension} onChange={event=>setDimension(event.target.value as typeof dimension)}>
          <option value="total">전체 금액</option><option value="category">분류별</option><option value="account">결제수단별</option></select></label>
        {dimension!=="total" && <Select key={dimension+metric} name="reference" label={dimension==="category" ? "분류" : "결제수단"} value={String(start.reference ?? "")}>
          <option value="">선택</option>{(dimension==="category" ? categories.filter(row=>row.group===(metric==="income" ? "수입" : "지출")).map(row=>[row.id,row.name]) : accountOptions().concat(state.accounts.filter(row=>row.archived && row.id===start.reference).map(row=>[row.id,accountLabel(row)])))
            .map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </Select>}
      </>}
      {editing.store==="assets" && <label>자산 유형<select value={assetType} onChange={event=>setAssetType(event.target.value as typeof assetType)}>{options(assetKinds)}</select></label>}
      <EditFields items={optionsByStore[editing.store]} row={start}/>
    </Editor>}
    {deleting && <Editor title={labels[deleting.store]+" 삭제"} close={()=>setDeleting(null)} submit={async ()=>{
      const store=deleting.store, id=deleting.row?.id;
      if ((store==="loans" || store==="cards") && (data.payments.some(row=>row.targetId===id) || data.rates.some(row=>row.loanId===id))) {
        return "납부 또는 금리 변경 이력을 먼저 정리해 주세요.";
      }
      const issue=await persist({...data,[store]:data[store].filter(row=>row.id!==id)},"기초 재무 내역을 삭제했습니다.");
      if (!issue) setDeleting(null);
      return issue;
    }}><p>선택한 기록을 삭제할까요? 연결한 가계부 원본 거래는 보존됩니다.</p></Editor>}
  </>;

  function paymentRows(kind:Opening["payments"][number]["kind"],id:string) {
    let previousRounds=0;
    const entries=data.payments.filter(row=>row.kind===kind && row.targetId===id).sort((a,b)=>a.date.localeCompare(b.date)).map(row=>{
      const completed=row.installments ?? 0;
      const first=previousRounds+1;
      previousRounds+=completed;
      const rounds=kind==="installment" && completed
        ? (completed===1 ? String(first) : first+"~"+previousRounds)+"회차"
        : completed ? "완료 "+completed+"회" : "";
      return {row,rounds};
    }).reverse();
    return <ul className="rows finance-rows">{entries.map(({row,rounds})=><li key={row.id}>
      <span>{row.date}{rounds && " · "+rounds} · 원금 {ledgerWon(row.principal)} · 이자 {ledgerWon(row.interest)} · 납부 합계 {ledgerWon(row.principal+row.interest)}{row.priorInterest ? " · 이전 미납 이자 "+ledgerWon(row.priorInterest) : ""}{row.entryId && " · 기존 거래 연결"} {row.note}</span>
      {actions("payments",row)}
    </li>)}</ul>;
  }
}
