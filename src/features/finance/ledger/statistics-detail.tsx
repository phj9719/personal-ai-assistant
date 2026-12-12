"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Editor} from "../../shared/panel";
import type {Entry} from "../../modules";
import {cardModes,purchaseMode} from "../installments/model";
import type {Account,FinanceState,Method} from "../model";
import {blankDetails,categoryLabels,ledgerAccount,type Category} from "./model";
import {grouped,type BreakdownRow} from "./statistics-data";
import {ledgerWon,LedgerEntryEditor} from "./view";

export type StatisticsActions={
  locked:Set<string>;save:(entries:Entry[])=>Promise<boolean>;saveAccount:(account:Account,method:Method)=>Promise<boolean>;
};
const percentage=(value:number)=>value.toLocaleString("ko-KR",{maximumFractionDigits:1})+"%";

export function StatisticsDetail({group,total,heading,categories,state,ledger,actions,subgroups,onSubgroup,close}:{
  group:BreakdownRow;total:number;heading:string;categories:Category[];state:FinanceState;ledger:Entry[];actions?:StatisticsActions;
  subgroups?:boolean;onSubgroup?:(key:string,label:string)=>void;close:()=>void;
}) {
  const [sort,setSort]=useState("date");
  const [selection,setSelection]=useState<Set<string>>(()=>new Set());
  const [category,setCategory]=useState("");
  const [child,setChild]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [editing,setEditing]=useState<Entry|null>(null);
  const [deleting,setDeleting]=useState<Entry|null>(null);
  const byId=new Map(ledger.map(row=>[row.id,row]));
  const shown=[...group.items].sort((a,b)=>(sort==="amount" ? b.amount-a.amount : 0) ||
    (sort==="date-asc" ? a.row.date.localeCompare(b.row.date) : b.row.date.localeCompare(a.row.date)) ||
    a.row.id.localeCompare(b.row.id));
  const visibleIds=new Set(shown.flatMap(({row})=>row.sourceId && byId.has(row.sourceId) ? [row.sourceId] : []));
  const targets=ledger.filter(row=>visibleIds.has(row.id) && selection.has(row.id));
  const groups=new Set(targets.map(row=>row.group));
  const available=categories.filter(row=>row.active && groups.size===1 && groups.has(row.group));
  const children=available.find(row=>row.id===category)?.children.filter(row=>row.active) ?? [];
  const summaries=subgroups ? grouped(group.items.map(item=>item.row),
    row=>[row.ledger?.subcategoryId ?? "none",categoryLabels(row.ledger,categories)[1] || "세부 미분류"],row=>row.consumption) : [];
  return <>
    <dialog className="dialog ledger-stat-dialog" aria-labelledby="ledger-stat-detail-title"
      ref={node=>{if (node && !node.open) node.showModal();}} onCancel={event=>{event.preventDefault();if (!busy) close();}}>
      <div className="finance-heading"><h2 id="ledger-stat-detail-title">{heading} · {group.label}</h2>
        <Button variant="outline" disabled={busy} onClick={close}>닫기</Button></div>
      <p>합계 <strong>{ledgerWon(group.amount)}</strong> · {group.count}건 · 평균 {ledgerWon(group.count ? group.amount/group.count : 0)}
        {total>0 && <> · 전체 대비 {percentage(group.amount/total*100)}</>}</p>
      {summaries.length>0 && <section aria-label="선택한 대분류의 세부 통계"><h3>세부 분류별 지출</h3>
        <ul className="rows">{summaries.map(row=><li key={row.key}>
          <Button variant="outline" onClick={()=>onSubgroup?.(row.key,row.label)}>{row.label}</Button>
          <span>{ledgerWon(row.amount)} · {row.count}건</span>
        </li>)}</ul></section>}
      <label>상세 거래 정렬<select value={sort} onChange={event=>setSort(event.target.value)}>
        <option value="date">날짜 최신순</option><option value="date-asc">날짜 오래된순</option><option value="amount">금액 높은순</option>
      </select></label>
      {actions && targets.length>0 && <form className="panel" aria-label="선택 거래 분류 변경" onSubmit={async event=>{
        event.preventDefault();
        if (busy || groups.size!==1 || !targets.length || (category && !available.some(item=>item.id===category)) ||
            (child && !children.some(item=>item.id===child))) return;
        setBusy(true);setMessage("");
        try {
          const ids=new Set(targets.map(row=>row.id));
          const saved=await actions.save(ledger.map(row=>ids.has(row.id) ? {...row,ledger:{
            ...(row.ledger ?? blankDetails),categoryId:category || null,subcategoryId:child || null,
          }} : row));
          if (saved) {setSelection(new Set());setMessage(targets.length+"건의 분류를 변경했습니다.");}
          else setMessage("분류를 저장하지 못했습니다.");
        } catch {setMessage("분류를 저장하지 못했습니다.");}
        finally {setBusy(false);}
      }}>
        <p>{targets.length}건 선택{groups.size>1 && " · 수입 또는 지출 중 한 유형만 선택해 주세요."}</p>
        <div className="finance-fields">
          <label>변경할 대분류<select value={category} onChange={event=>{setCategory(event.target.value);setChild("");}}>
            <option value="">미분류</option>{available.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>변경할 세부 분류<select value={child} onChange={event=>setChild(event.target.value)}>
            <option value="">미분류</option>{children.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        </div>
        <Button type="submit" disabled={busy || groups.size!==1}>선택 거래 분류 변경</Button>
      </form>}
      {message && <p role="status">{message}</p>}
      {!shown.length && <p className="empty">해당 조건에 집계된 거래가 없습니다.</p>}
      <ul className="rows stats-detail-rows">{shown.map(({row,amount})=>{
        const source=row.sourceId ? byId.get(row.sourceId) : undefined;
        const [parent,subcategory]=categoryLabels(row.ledger,categories);
        const mode=purchaseMode(source ?? row);
        return <li key={row.id}>
          <div><strong>{row.title}</strong><p>{row.date} · {parent}{subcategory && " · "+subcategory}</p>
            <p>{ledgerAccount(row.ledger,state.accounts)}{mode && " · "+cardModes[mode]}</p>
            {(row.detail || source?.detail) && <p>{row.detail || source?.detail}</p>}</div>
          <div><strong>{ledgerWon(amount)}</strong>
            {source && actions && <div className="row-actions">
              <label><input type="checkbox" aria-label={row.title+" 분류 변경 선택"} checked={selection.has(source.id)} disabled={busy}
                onChange={event=>{
                  const checked=event.target.checked;
                  setSelection(current=>{const next=new Set(current);if (checked) next.add(source.id);else next.delete(source.id);return next;});
                }}/>선택</label>
              <Button variant="outline" aria-label={row.title+" 원본 거래 수정"} disabled={busy} onClick={()=>setEditing(source)}>거래 수정</Button>
              <Button variant="ghost" aria-label={row.title+" 원본 거래 삭제"} disabled={busy || actions.locked.has(source.id) ||
                !!state.opening?.payments.some(payment=>payment.kind==="installment" && payment.targetId===source.id)}
                onClick={()=>setDeleting(source)}>삭제</Button>
            </div>}</div>
        </li>;
      })}</ul>
    </dialog>
    {editing && actions && <LedgerEntryEditor key={editing.id} editing={editing} accounts={state.accounts} categories={categories} finance={state}
      locked={actions.locked} saveAccount={actions.saveAccount} close={()=>setEditing(null)}
      save={async next=>actions.save(ledger.map(row=>row.id===next.id ? next : row))}/>}
    {deleting && actions && <Editor title="거래 삭제" close={()=>setDeleting(null)} submit={async ()=>{
      if (!await actions.save(ledger.filter(row=>row.id!==deleting.id))) return "거래를 삭제하지 못했습니다.";
      setDeleting(null);return "";
    }}><p>{deleting.title} 거래를 삭제할까요?</p></Editor>}
  </>;
}
