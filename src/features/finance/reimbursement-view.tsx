"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import type {Entry} from "../modules";
import {adjustmentKinds} from "../settlements/model";
import {accountLabel,type Account,type Monthly} from "./model";
import {normalLedgerEntry} from "./ledger/model";
import {monthlyKey} from "./monthly-deletion";
import {receiptMethods,reimbursementAdjustment,reimbursementDue,reimbursementError,reimbursementReceipt,reimbursementSummary,type ReimbursementMonth,type ReimbursementReceipt} from "./reimbursement";

const won=(amount:number)=>amount.toLocaleString("ko-KR")+"원";

type Props={rows:Monthly[];month:string;today:string;accounts:Account[];ledger:Entry[];reserved:Set<string>;
  focus:string|null;save:(row:Monthly)=>Promise<boolean>};

export function ReimbursementView({rows,month,focus,...props}:Props) {
  const shown=rows.filter(row=>row.reimbursement && (row.month===month || monthlyKey(row)===focus ||
    (row.month<month && reimbursementSummary(row)!.balance>0))).sort((a,b)=>b.month.localeCompare(a.month));
  return <section className="panel" aria-label="반복 대납·정산"><h2>반복 대납·정산</h2>
    <p className="muted">선택한 월의 정산과 이전 월의 미수금을 표시합니다.</p>
    {!shown.length && <p className="empty">해당 월의 정산 내역이 없습니다.</p>}
    {shown.map(row=><ReimbursementRecord key={monthlyKey(row)} row={row} highlighted={focus===monthlyKey(row)} {...props}/>)}
  </section>;
}

function ReimbursementRecord({row,highlighted,today,accounts,ledger,reserved,save}:
  Omit<Props,"rows"|"month"|"focus"> & {row:Monthly;highlighted:boolean}) {
  const [editor,setEditor]=useState<ReimbursementReceipt|"new"|"adjustment"|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const data=row.reimbursement!;
  const summary=reimbursementSummary(row)!;
  async function update(next:ReimbursementMonth) {
    const updated={...row,reimbursement:next};
    const issue=reimbursementError(updated);
    if (issue) {setError(issue);return;}
    setBusy(true);
    setError("");
    try {
      if (await save(updated)) setEditor(null);
      else setError("변경 사항을 저장하지 못했습니다. 내용을 확인해 주세요.");
    } catch {
      setError("변경 사항을 저장하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  const editing=typeof editor==="object" ? editor : null;
  return <details open={highlighted || undefined}>
    <summary>{row.month} · {row.title} · {data.person} · {summary.status}</summary>
    <p>예정 회수 {won(data.amount)} · 본인 부담 {summary.own===null ? "미정" : won(summary.own)} · 수령 {won(summary.received)} · 미수 {won(summary.balance)}</p>
    <p>예정 수단 {receiptMethods[data.method]}{reimbursementDue(row) && " · "+reimbursementDue(row)}</p>
    {data.note && <p>{data.note}</p>}
    {!data.tracking && <Button variant="outline" disabled={busy} onClick={()=>void update({...data,tracking:true})}>정산 내역 생성</Button>}
    {row.paidOn && data.tracking && <div className="row-actions">
      <Button variant="outline" disabled={busy || !summary.balance} onClick={()=>setEditor("new")}>수령 등록</Button>
      <Button variant="outline" disabled={busy || !summary.balance} onClick={()=>setEditor("adjustment")}>미수금 조정</Button>
    </div>}
    <ul className="rows finance-rows">{[...data.receipts].sort((a,b)=>b.date.localeCompare(a.date)).map(item=>{
      const account=accounts.find(account=>account.id===item.accountId);
      return <li key={item.id}>
      <div><strong>{item.date} · {won(item.amount)}</strong><p>{receiptMethods[item.method]}{item.accountId && " · "+(account ? accountLabel(account) : "기존 계좌")}{item.entryId && " · 가계부 연결"}</p>{item.note && <p>{item.note}</p>}</div>
      <div className="row-actions"><Button variant="outline" disabled={busy} onClick={()=>setEditor(item)}>수정</Button>
        <Button variant="ghost" disabled={busy} onClick={()=>{if (window.confirm("수령 기록을 삭제할까요? 미수금이 복구되고 연결한 가계부 거래는 유지됩니다."))
          void update({...data,receipts:data.receipts.filter(receipt=>receipt.id!==item.id)});}}>삭제</Button></div>
    </li>;})}
    {[...data.adjustments].sort((a,b)=>b.date.localeCompare(a.date)).map(item=><li key={item.id}>
      <div><strong>{item.date} · {adjustmentKinds[item.kind]} · {won(item.amount)}</strong>{item.note && <p>{item.note}</p>}</div>
      <Button variant="ghost" disabled={busy} onClick={()=>{if (window.confirm("조정 기록을 취소하고 미수금을 복구할까요?"))
        void update({...data,adjustments:data.adjustments.filter(adjustment=>adjustment.id!==item.id)});}}>조정 취소</Button>
    </li>)}</ul>
    {editor && <form key={editing?.id ?? String(editor)} onSubmit={event=>{
      event.preventDefault();
      const fields=new FormData(event.currentTarget);
      const common={id:editing?.id ?? crypto.randomUUID(),date:fields.get("date"),amount:Number(fields.get("amount")),note:fields.get("note")};
      if (editor==="adjustment") {
        const result=reimbursementAdjustment.safeParse({...common,kind:fields.get("kind")});
        if (!result.success) {setError("조정 날짜와 금액을 확인해 주세요.");return;}
        void update({...data,adjustments:[...data.adjustments,result.data]});
      } else {
        const method=fields.get("method");
        const result=reimbursementReceipt.safeParse({...common,method,accountId:method==="deposit" || method==="cash" ? fields.get("accountId") || null : null,
          entryId:fields.get("entryId") || null});
        if (!result.success) {setError("수령 날짜, 금액, 계좌를 확인해 주세요.");return;}
        void update({...data,receipts:[...data.receipts.filter(receipt=>receipt.id!==result.data.id),result.data]});
      }
    }}>
      <div className="finance-fields">
        <label>{editor==="adjustment" ? "조정일" : "수령일"}<input name="date" type="date" min={row.paidOn ?? undefined} defaultValue={editing?.date ?? today} required/></label>
        <label>금액 (원)<input name="amount" type="number" min={1} max={summary.balance+(editing?.amount ?? 0)} defaultValue={editing?.amount ?? ""} required/></label>
        {editor==="adjustment" ? <label>처리 방식<select name="kind">{Object.entries(adjustmentKinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label> :
          <ReceiptFields data={data} editing={editing} accounts={accounts} ledger={ledger} reserved={reserved}/>}
        <label className="finance-memo">상세 내용 및 메모<textarea name="note" rows={3} maxLength={1000} defaultValue={editing?.note}/></label>
      </div>
      <div className="row-actions"><Button type="button" variant="outline" onClick={()=>setEditor(null)}>취소</Button><Button disabled={busy} type="submit">저장</Button></div>
    </form>}
    {error && <p role="alert">{error}</p>}
  </details>;
}

function ReceiptFields({data,editing,accounts,ledger,reserved}:{data:ReimbursementMonth;editing:ReimbursementReceipt|null;
  accounts:Account[];ledger:Entry[];reserved:Set<string>}) {
  const [method,setMethod]=useState(editing?.method ?? data.method);
  return <>
    <label>수령 수단<select name="method" value={method} onChange={event=>setMethod(event.target.value as ReimbursementReceipt["method"])}>
      {Object.entries(receiptMethods).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    {method!=="other" && <label>{method==="cash" ? "현금 결제수단" : "수령 계좌"}<select name="accountId" defaultValue={editing?.accountId ?? ""}>
      <option value="">미지정</option>{accounts.filter(account=>account.kind===(method==="cash" ? "cash" : "bank") && (!account.archived || account.id===editing?.accountId))
        .map(account=><option key={account.id} value={account.id}>{accountLabel(account)}</option>)}</select></label>}
    <label>기존 가계부 입금<select name="entryId" defaultValue={editing?.entryId ?? ""}><option value="">연결 안 함</option>
      {ledger.filter(item=>item.group==="수입" && normalLedgerEntry(item) && (!reserved.has(item.id) || item.id===editing?.entryId))
        .map(item=><option key={item.id} value={item.id}>{item.date} · {item.title} · {won(item.amount)}</option>)}</select></label>
  </>;
}
