"use client";

import {useRef,useState,type ReactNode} from "react";
import {Button} from "@/components/ui/button";
import type {Monthly} from "./model";

type Item={row:Monthly;disabledReason?:string};
type Props={
  month:string;items:Item[];mode:"create"|"delete";close:()=>void;
  describe:(row:Monthly)=>ReactNode;apply:(rows:Monthly[])=>Promise<boolean>;
};

export function MonthlyPicker({month,items,mode,close,describe,apply}:Props) {
  const [selection,setSelection]=useState<Set<string>>(()=>new Set());
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const saving=useRef(false);
  const eligible=items.filter(item=>!item.disabledReason);
  const selected=eligible.filter(({row})=>selection.has(row.ruleId)).map(({row})=>row);
  const creating=mode==="create";
  const title=creating ? "이 달 예정 내역 생성" : "예정 내역 선택 삭제";
  return <dialog className="dialog utility-dialog" aria-labelledby="monthly-picker-title"
    ref={node=>{if (node && !node.open) node.showModal();}}
    onCancel={event=>{event.preventDefault();if (!saving.current) close();}}>
    <h2 id="monthly-picker-title">{title}</h2>
    <form onSubmit={async event=>{
      event.preventDefault();
      if (saving.current || !selected.length) return;
      saving.current=true;
      setBusy(true);
      setError("");
      try {
        if (await apply(selected)===false) setError("예정 내역을 저장하지 못했습니다. 최신 내역을 확인해 주세요.");
      } catch {
        setError("예정 내역을 저장하지 못했습니다. 다시 시도해 주세요.");
      } finally {
        saving.current=false;
        setBusy(false);
      }
    }}>
      <p>{month} · <span aria-live="polite">{selected.length}건 선택</span></p>
      <div className="row-actions">
        <Button type="button" variant="outline" disabled={busy || !eligible.length || selected.length===eligible.length}
          onClick={()=>setSelection(new Set(eligible.map(({row})=>row.ruleId)))}>전체 선택</Button>
        <Button type="button" variant="outline" disabled={busy || !selected.length}
          onClick={()=>setSelection(new Set())}>전체 해제</Button>
      </div>
      {!eligible.length && <p className="muted">{creating ? "새로 생성할 예정 내역이 없습니다." : "삭제할 미납 예정 내역이 없습니다."}</p>}
      <ul className="rows monthly-picker-rows">
        {items.map(({row,disabledReason})=><li key={row.ruleId}>
          <label><input type="checkbox" disabled={busy || !!disabledReason}
            checked={!disabledReason && selection.has(row.ruleId)}
            onChange={event=>{
              const checked=event.currentTarget.checked;
              setSelection(current=>{
                const next=new Set(current);
                if (checked) next.add(row.ruleId);
                else next.delete(row.ruleId);
                return next;
              });
            }}/>
            <span><strong>{row.title}</strong><br/>{describe(row)}{disabledReason && <><br/><span className="muted">{disabledReason}</span></>}</span>
          </label>
        </li>)}
      </ul>
      {error && <p role="alert">{error}</p>}
      <div className="row-actions">
        <Button type="button" variant="outline" disabled={busy} onClick={close}>취소</Button>
        <Button type="submit" disabled={busy || !selected.length}>{creating ? "선택 내역 생성" : "삭제 대상 확인"}</Button>
      </div>
    </form>
  </dialog>;
}
