"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Editor,Input,download,field,options} from "../../shared/panel";
import {parseNumber} from "../../utilities/model";
import {cardModes,installmentHistory,installmentPaymentError,interestTypes,purchaseMode,purchasePlan} from "../installments/model";
import {AccountForm} from "../forms";
import {accountLabel,type Account,type FinanceState,type Method} from "../model";
import type {Entry} from "../../modules";
import {Categories} from "./categories";
import {LedgerImportView} from "./import-view";
import {exportLedger} from "./import";
import {accountKind,blankDetails,blankFilters,categoryLabels,directions,expenseMethods,incomeMethods,ledgerAccount,ledgerEntrySchema,matchesLedger,
  methodLabels,roles,type Category,type Direction,type LedgerDetails,type LedgerFilters} from "./model";

export const ledgerWon = (amount:number)=>amount.toLocaleString("ko-KR",{maximumFractionDigits:2})+"원";

type FilterProps = {filters:LedgerFilters;setFilters:(value:LedgerFilters)=>void;accounts:Account[];categories:Category[];years:string[];compact?:boolean};
export function LedgerFilterFields({filters,setFilters,accounts,categories,years,compact}:FilterProps) {
  const set=(key:keyof LedgerFilters,value:string)=>setFilters({...filters,[key]:value,...(key==="category" || key==="group" ? {subcategory:""} : {}),
    ...(key==="group" ? {category:"",method:""} : {})});
  const parents=categories.filter(row=>!filters.group || row.group===filters.group);
  return <div className="utility-filters ledger-filters">
    <label>연도<select value={filters.year} onChange={e=>set("year",e.target.value)}><option value="">전체</option>{years.map(year=><option key={year}>{year}</option>)}</select></label>
    <label>월<select value={filters.month} onChange={e=>set("month",e.target.value)}><option value="">전체</option>{Array.from({length:12},(_,i)=><option key={i} value={String(i+1).padStart(2,"0")}>{i+1}월</option>)}</select></label>
    <label>시작일<input type="date" value={filters.from} onChange={e=>set("from",e.target.value)}/></label>
    <label>종료일<input type="date" min={filters.from || undefined} value={filters.to} onChange={e=>set("to",e.target.value)}/></label>
    {!compact && <label>거래 유형<select value={filters.group} onChange={e=>set("group",e.target.value)}><option value="">전체</option>{directions.map(row=><option key={row}>{row}</option>)}</select></label>}
    <label>대분류<select value={filters.category} onChange={e=>set("category",e.target.value)}><option value="">전체</option><option value="none">미분류</option>
      {parents.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
      {filters.category && filters.category!=="none" && !parents.some(row=>row.id===filters.category) && <option value={filters.category}>삭제된 분류</option>}
    </select></label>
    <label>세부 분류<select value={filters.subcategory} onChange={e=>set("subcategory",e.target.value)}><option value="">전체</option><option value="none">미분류</option>
      {parents.filter(row=>!filters.category || row.id===filters.category).flatMap(row=>row.children.map(child=><option key={child.id} value={child.id}>{row.name} · {child.name}</option>))}
      {filters.subcategory && filters.subcategory!=="none" && !parents.some(row=>row.children.some(child=>child.id===filters.subcategory)) && <option value={filters.subcategory}>삭제된 세부 분류</option>}
    </select></label>
    <label>결제수단<select value={filters.account} onChange={e=>set("account",e.target.value)}><option value="">전체</option><option value="none">미지정</option>
      <option value="cash">현금 (결제수단 미지정)</option>{accounts.map(row=><option key={row.id} value={row.id}>{accountLabel(row)}{row.archived ? " (보관)" : ""}</option>)}</select></label>
    <label>결제·입금 방식<select value={filters.method} onChange={e=>set("method",e.target.value)}><option value="">전체</option><option value="none">미지정</option>
      {options(filters.group==="수입" ? incomeMethods : filters.group==="지출" ? expenseMethods : methodLabels)}</select></label>
    {!compact && <><label>사용처·입금처<input value={filters.place} onChange={e=>set("place",e.target.value)}/></label>
      <label>이름·메모 검색<input type="search" value={filters.query} onChange={e=>set("query",e.target.value)}/></label></>}
    {filters.from && filters.to && filters.from>filters.to && <p role="alert">종료일을 시작일 이후로 선택해 주세요.</p>}
  </div>;
}

type LedgerProps={rows:Entry[];accounts:Account[];categories:Category[];today:string;locked:Set<string>;initialFilters?:LedgerFilters;
  save:(rows:Entry[])=>Promise<boolean>;saveCategories:(rows:Category[])=>Promise<boolean>;
  finance:FinanceState;saveAccount:(account:Account,method:Method)=>Promise<boolean>};
export function LedgerView({rows,accounts,categories,today,locked,initialFilters,save,saveCategories,finance,saveAccount}:LedgerProps) {
  const [page,setPage]=useState<"list"|"categories"|"import">("list");
  const [filters,setFilters]=useState(initialFilters ?? {...blankFilters,year:today.slice(0,4),month:today.slice(5,7)});
  const [order,setOrder]=useState("date-desc");
  const [editing,setEditing]=useState<Entry|null>(null);
  const [deleting,setDeleting]=useState<Entry|null>(null);
  const [message,setMessage]=useState("");
  const visible=rows.filter(row=>matchesLedger(row,filters)).sort((a,b)=>{
    if (order==="amount-desc") return b.amount-a.amount || b.date.localeCompare(a.date);
    if (order==="amount-asc") return a.amount-b.amount || b.date.localeCompare(a.date);
    return order==="date-asc" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
  });
  const years=[...new Set([today.slice(0,4),...rows.map(row=>row.date.slice(0,4)),filters.year])].filter(Boolean).sort().reverse();
  const sums=(group:Direction)=>visible.filter(row=>row.group===group).reduce((sum,row)=>sum+Math.round(row.amount*100),0)/100;
  const income=sums("수입"), expense=sums("지출");
  const paidPurchases=new Set((finance.opening?.payments ?? []).filter(row=>row.kind==="installment").map(row=>row.targetId));
  if (page==="categories") return <Categories categories={categories} save={saveCategories} onClose={()=>setPage("list")}/>;
  if (page==="import") return <>
    <div className="row-actions"><Button variant="outline" onClick={()=>setPage("list")}>거래 목록으로</Button>
      <Button variant="outline" onClick={()=>download(exportLedger([],categories,accounts),"onharu-ledger-template.csv","text/csv;charset=utf-8")}>CSV 양식 받기</Button></div>
    <LedgerImportView rows={rows} accounts={accounts} categories={categories} save={save} saveCategories={saveCategories}/>
  </>;
  return <>
    <div className="finance-heading"><h1>수입·지출 내역</h1><div className="row-actions">
      <Button onClick={()=>setEditing({id:"",title:"",group:"지출",date:today,amount:0,detail:""})}>거래 등록</Button>
      <Button variant="outline" onClick={()=>setPage("categories")}>분류 관리</Button><Button variant="outline" onClick={()=>setPage("import")}>가져오기</Button>
      <Button variant="outline" onClick={()=>download(exportLedger(visible,categories,accounts),"onharu-ledger.csv","text/csv;charset=utf-8")}>CSV 내보내기</Button>
    </div></div>
    <section className="panel" aria-label="거래 조회 조건">
      <LedgerFilterFields filters={filters} setFilters={setFilters} accounts={accounts} categories={categories} years={years}/>
      <div className="row-actions"><Button variant="outline" onClick={()=>setFilters(blankFilters)}>조회 조건 초기화</Button>
        <label>정렬<select value={order} onChange={e=>setOrder(e.target.value)}><option value="date-desc">날짜 최신순</option><option value="date-asc">날짜 오래된 순</option>
          <option value="amount-desc">금액 높은 순</option><option value="amount-asc">금액 낮은 순</option></select></label></div>
    </section>
    <p className="panel" aria-label="조회 거래 원금 합계">표시 거래 원금 · 수입 <strong>{ledgerWon(income)}</strong> · 지출 <strong>{ledgerWon(expense)}</strong> · 차액 <strong>{ledgerWon(income-expense)}</strong></p>
    {message && <p role="status">{message}</p>}
    <section className="panel" aria-label="거래 목록">
      {!visible.length ? <p className="empty">조회 조건에 맞는 거래가 없습니다.</p> : <table className="ledger-table">
        <thead><tr>{["거래일","거래 이름","유형","분류","결제수단","방식","사용처·입금처","금액","관리"].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{visible.map(row=>{
          const [parent,child]=categoryLabels(row.ledger,categories);
          return <tr key={row.id}>
            <td data-label="거래일">{row.date}</td><th scope="row">{row.title}{row.detail && <small>{row.detail}</small>}{locked.has(row.id) && <small>연결된 거래</small>}</th>
            <td data-label="유형">{row.group}{row.ledger?.role && row.ledger.role!=="ordinary" && <small>{roles[row.ledger.role]}</small>}</td>
            <td data-label="분류">{child ? parent+" · "+child : parent}</td><td data-label="결제수단">{ledgerAccount(row.ledger,accounts)}</td>
            <td data-label="방식">{row.ledger?.method ? methodLabels[row.ledger.method] : "미지정"}{purchaseMode(row) && <small>{cardModes[purchaseMode(row)!]}</small>}{row.ledger?.singleDebit && <small>일시불 출금</small>}</td>
            <td data-label="사용처·입금처">{row.ledger?.place || "미지정"}</td><td data-label="금액">{ledgerWon(row.amount)}</td>
            <td><div className="row-actions">
              <Button variant="outline" aria-label={row.title+" 수정"} onClick={()=>setEditing(row)}>수정</Button>
              <Button variant="ghost" aria-label={row.title+" 삭제"} disabled={locked.has(row.id) || paidPurchases.has(row.id)} title={paidPurchases.has(row.id) ? "할부 납부 이력을 먼저 확인해 주세요." : undefined} onClick={()=>setDeleting(row)}>삭제</Button>
            </div></td>
          </tr>;
        })}</tbody>
      </table>}
    </section>
    {editing && <LedgerEntryEditor key={editing.id} editing={editing} accounts={accounts} categories={categories} finance={finance}
      locked={locked} saveAccount={saveAccount} close={()=>setEditing(null)} save={async next=>{
        const saved=await save(editing.id ? rows.map(row=>row.id===editing.id ? next : row) : [...rows,next]);
        if (saved) setMessage("거래를 저장했습니다.");
        return saved;
      }}/>}
    {deleting && <Editor title="거래 삭제" close={()=>setDeleting(null)} submit={async ()=>{
      if (!await save(rows.filter(row=>row.id!==deleting.id))) return "거래를 삭제하지 못했습니다.";
      setDeleting(null);setMessage("거래를 삭제했습니다.");return "";
    }}><p>{deleting.title} 거래를 삭제할까요?{purchaseMode(deleting)==="installment" && " 연결된 할부 예정 내역도 삭제됩니다."}</p></Editor>}
  </>;
}

type EntryEditorProps=Pick<LedgerProps,"accounts"|"categories"|"finance"|"locked"|"saveAccount"> & {
  editing:Entry;save:(row:Entry)=>Promise<boolean>;close:()=>void;
};

export function LedgerEntryEditor({editing,accounts,categories,finance,locked,saveAccount,save,close}:EntryEditorProps) {
  const [addingAccount,setAddingAccount]=useState(false);
  const [group,setGroup]=useState<Direction>(editing.group==="수입" ? "수입" : "지출");
  const [details,setDetails]=useState<LedgerDetails>(editing.ledger ?? blankDetails);
  const [cardMode,setCardMode]=useState<keyof typeof cardModes>(purchaseMode(editing) ?? "single");
  const original=editing.ledger;
  const terms=original?.installment;
  const installmentPayments=finance.opening?.payments ?? [];
  const history=installmentHistory(installmentPayments,editing.id);
  const protectedPurchase=history.length>0;
  const showCard=group==="지출" && details.method==="card" && details.role==="ordinary";
  const stopPlan=protectedPurchase && purchaseMode(editing)==="installment" && cardMode==="single";
  const picked=categories.find(row=>row.id===details.categoryId);
  const directionMethods=group==="수입" ? incomeMethods : expenseMethods;
  const eligible=accounts.filter(row=>(!row.archived && row.kind===accountKind(details.method)) ||
    (row.id===details.accountId && row.id===original?.accountId && original?.method===details.method));
  const parents=categories.filter(row=>row.group===group && (row.active || row.id===original?.categoryId));
  const currency=(value:number)=>value.toLocaleString("ko-KR",{maximumFractionDigits:2});
  return <>
    <Editor title={editing.id ? "거래 수정" : "거래 등록"} close={close} submit={async form=>{
      const linked=locked.has(editing.id) || protectedPurchase;
      let amount:number|null;
      let installment:LedgerDetails["installment"];
      try {
        amount=linked ? editing.amount : parseNumber(field(form,"amount"),"원");
        if (showCard && cardMode==="installment") {
          installment={months:Number(field(form,"months")),interestType:(field(form,"interestType") || "unknown") as keyof typeof interestTypes,
            estimatedInterest:parseNumber(field(form,"estimatedInterest"),"원"),firstDue:field(form,"firstDue") || null};
        } else if (protectedPurchase && terms) {
          installment={...terms,archived:true};
        }
      } catch {return "금액과 예상 할부 이자를 확인해 주세요.";}
      if (stopPlan && !form.has("confirmStop")) return "이후 예정액 중단을 확인해 주세요.";
      const parsed=ledgerEntrySchema.safeParse({...editing,id:editing.id || crypto.randomUUID(),title:field(form,"title"),group,
        date:linked ? editing.date : field(form,"date"),amount,detail:field(form,"detail"),
        ledger:{...details,installment,singleDebit:details.role==="cardSettlement" && form.has("singleDebit") ? true : undefined}});
      if (!parsed.success) return "거래 입력값을 확인해 주세요. 할부는 원 단위 금액, 2~120개월, 구매일 이후 첫 납부일을 사용합니다.";
      const plan=purchasePlan(parsed.data);
      if (plan && protectedPurchase) {
        const issue=installmentPaymentError(plan,history);
        if (issue) return issue;
      }
      const saved=await save(parsed.data);
      if (!saved) return "거래를 저장하지 못했습니다. 연결 또는 입력값을 확인해 주세요.";
      close();return "";
    }}>
      <Input name="title" label="거래 이름" value={editing.title} required/>
      <label>거래 유형<select value={group} disabled={locked.has(editing.id) || protectedPurchase} onChange={e=>{setGroup(e.target.value as Direction);setDetails(blankDetails);}}>{directions.map(row=><option key={row}>{row}</option>)}</select></label>
      <Input name="date" type="date" label="거래일" value={editing.date} required readOnly={locked.has(editing.id) || protectedPurchase}/>
      <label>금액(원)<input name="amount" inputMode="decimal" defaultValue={editing.amount ? currency(editing.amount) : ""} required readOnly={locked.has(editing.id) || protectedPurchase}/></label>
      <label>용도·대분류<select value={details.categoryId ?? ""} onChange={e=>setDetails({...details,categoryId:e.target.value || null,subcategoryId:null})}>
        <option value="">미분류</option>{parents.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
        {details.categoryId && !parents.some(row=>row.id===details.categoryId) && <option value={details.categoryId}>삭제된 분류</option>}
      </select></label>
      <label>세부 분류<select value={details.subcategoryId ?? ""} onChange={e=>setDetails({...details,subcategoryId:e.target.value || null})}>
        <option value="">미분류</option>{picked?.children.filter(row=>row.active || row.id===original?.subcategoryId).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
        {details.subcategoryId && !picked?.children.some(row=>row.id===details.subcategoryId) && <option value={details.subcategoryId}>삭제된 세부 분류</option>}
      </select></label>
      <label>{group==="수입" ? "입금 방식" : "결제 방식"}<select disabled={protectedPurchase} value={details.method ?? ""} onChange={e=>setDetails({...details,method:(e.target.value || null) as LedgerDetails["method"],accountId:null,cashTransferAccountId:undefined})}>
        <option value="">미지정</option>{options(directionMethods)}
      </select></label>
      <label>{group==="수입" ? "입금 계좌" : "결제수단"}<select disabled={protectedPurchase} value={details.accountId ?? ""} onChange={e=>setDetails({...details,accountId:e.target.value || null})}>
        <option value="">미지정</option>{eligible.map(row=><option key={row.id} value={row.id}>{accountLabel(row)}{row.archived ? " (보관)" : ""}</option>)}
      </select></label>
      {!protectedPurchase && accountKind(details.method) && <Button type="button" variant="outline" onClick={()=>setAddingAccount(true)}>결제수단 바로 추가</Button>}
      <label>{group==="수입" ? "입금처" : "사용처"}<input value={details.place} maxLength={150} onChange={e=>setDetails({...details,place:e.target.value})}/></label>
      <label>집계 구분<select value={details.role} disabled={locked.has(editing.id) || protectedPurchase} onChange={e=>setDetails({...details,role:e.target.value as LedgerDetails["role"],cashTransferAccountId:undefined})}>
        {options(group==="수입" ? {ordinary:roles.ordinary,internal:roles.internal} : roles)}
      </select></label>
      {details.role==="internal" && details.method==="cash" && <label>{group==="수입" ? "인출한 은행 계좌" : "입금한 은행 계좌"}<select
        value={details.cashTransferAccountId ?? ""} onChange={event=>setDetails({...details,cashTransferAccountId:event.target.value || undefined})}>
        <option value="">미지정</option>{accounts.filter(row=>(row.kind==="bank" && !row.archived) || row.id===original?.cashTransferAccountId)
          .map(row=><option key={row.id} value={row.id}>{accountLabel(row)}</option>)}
      </select></label>}
      {details.role==="cardSettlement" && <label><input type="checkbox" name="singleDebit" defaultChecked={details.singleDebit}/>일시불 카드대금 출금</label>}
      {showCard && <label>결제 구분<select value={cardMode} onChange={event=>setCardMode(event.target.value as keyof typeof cardModes)}>{options(cardModes)}</select></label>}
      {showCard && cardMode==="installment" && <>
        <label>할부 개월 수<input type="number" name="months" min={2} max={120} step={1} defaultValue={terms?.months ?? 3} required/></label>
        <label>할부 이자 유형<select name="interestType" defaultValue={terms?.interestType ?? "unknown"}>{options(interestTypes)}</select></label>
        <label>예상 할부 이자<input name="estimatedInterest" inputMode="numeric" defaultValue={terms?.estimatedInterest ?? ""}/></label>
        <Input name="firstDue" type="date" label="최초 납부 예정일" value={terms?.firstDue}/>
      </>}
      {locked.has(editing.id) && <p className="muted">연결된 거래의 유형·날짜·금액을 바꾸려면 연결한 화면에서 먼저 연결을 해제하세요.</p>}
      {protectedPurchase && <p className="ledger-editor-wide muted">기록된 납부 {history.length}건은 보존됩니다. 할부 기간·예정일을 바꾸면 남은 회차의 예정액을 다시 계산합니다.</p>}
      {stopPlan && <label className="ledger-editor-wide"><input type="checkbox" name="confirmStop" required/>이후 할부 예정액을 중단하고 거래를 일시불로 표시합니다.</label>}
      <label className="ledger-editor-wide ledger-memo">상세 내용 및 메모<textarea name="detail" defaultValue={editing.detail} maxLength={1000}/></label>
    </Editor>
    {addingAccount && <AccountForm finance={finance} initialKind={accountKind(details.method) ?? undefined} onClose={()=>setAddingAccount(false)} onSave={async (account,method)=>{
      const saved=await saveAccount(account,method);
      if (saved) {if (account.kind===accountKind(details.method)) setDetails({...details,accountId:account.id});setAddingAccount(false);}
      return saved;
    }}/>}
  </>;
}
