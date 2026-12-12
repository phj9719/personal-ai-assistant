"use client";

import {useMemo,useState} from "react";
import {Button} from "@/components/ui/button";
import {tableRows} from "../../shared/import";
import {parseNumber} from "../../utilities/model";
import {accountLabel,type Account} from "../model";
import type {Entry} from "../../modules";
import {accountKind,categoryList,type Category} from "./model";
import {ledgerFingerprint,ledgerImportFields,normalizeLedgerName,parseLedgerImport,type LedgerMapping} from "./import";

type Props={rows:Entry[];accounts:Account[];categories:Category[];save:(rows:Entry[])=>Promise<boolean>;saveCategories:(rows:Category[])=>Promise<boolean>};
const mappingLabels={account:"결제수단",category:"대분류",subcategory:"세부 분류"} as const;
type MappingKey=keyof typeof mappingLabels;
const mappingKeys=Object.keys(mappingLabels) as MappingKey[];

export function LedgerImportView({rows,accounts,categories,save,saveCategories}:Props) {
  const [input,setInput]=useState("");
  const [raw,setRaw]=useState<Record<string,string>[]>([]);
  const [mappings,setMappings]=useState<Record<number,LedgerMapping>>({});
  const [batch,setBatch]=useState(true);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const fields=useMemo(()=>raw.map(ledgerImportFields),[raw]);
  const preview=useMemo(()=>{
    const fingerprints=new Set(rows.map(ledgerFingerprint));
    const ids=new Set(rows.map(row=>row.id));
    return raw.map((record,index)=>{
      const result=parseLedgerImport(record,accounts,categories,[],mappings[index]);
      if (!result.row) return result;
      const signature=ledgerFingerprint(result.row);
      if (ids.has(result.row.id) || (!result.row.importKey.startsWith("id:") && fingerprints.has(signature))) {
        return {error:"이미 등록되었거나 같은 표 앞 행과 중복됩니다."};
      }
      ids.add(result.row.id);
      fingerprints.add(signature);
      return result;
    });
  },[raw,rows,accounts,categories,mappings]);
  const ready=preview.filter(row=>row.row && !row.error).length;
  const total=fields.reduce((sum,row)=>{
    try {return sum+Math.round((parseNumber(row.amount,"원") ?? 0)*100);} catch {return sum;}
  },0)/100;
  function change(value:string) {setInput(value);setRaw([]);setMappings({});setMessage("");}
  function map(index:number,key:MappingKey,value:string) {
    const source=fields[index];
    const signature=(row:typeof source)=>JSON.stringify([row.group,key==="account" ? row.method : key==="subcategory" ? normalizeLedgerName(row.categoryId || row.category) : "",
      normalizeLedgerName(row[key+"Id" as "accountId"|"categoryId"|"subcategoryId"] || row[key])]);
    const original=signature(source);
    setMappings(current=>{
      const next={...current};
      fields.forEach((row,i)=>{
        if (i!==index && (!batch || signature(row)!==original || !(row[key] || row[key+"Id" as "accountId"|"categoryId"|"subcategoryId"]))) return;
        const patch={...next[i],[key]:value};
        if (key==="category") delete patch.subcategory;
        if (value==="__original") delete patch[key];
        next[i]=patch;
      });
      return next;
    });
  }
  async function create(index:number,key:"category"|"subcategory",parent?:Category) {
    const source=fields[index];
    const name=normalizeLedgerName(source[key]);
    if (!name || !window.confirm(`‘${name}’ 분류를 등록할까요?`)) return;
    const id=crypto.randomUUID();
    const newRow={id,name,active:true};
    const next:Category[]=key==="category" && (source.group==="수입" || source.group==="지출")
      ? [...categories,{...newRow,group:source.group,children:[]}]
      : categories.map(row=>row.id===parent?.id ? {...row,children:[...row.children,newRow]} : row);
    if (!categoryList.safeParse(next).success) {setMessage("분류 이름과 중복 여부를 확인해 주세요.");return;}
    setBusy(true);
    try {
      if (await saveCategories(next)) {map(index,key,id);setMessage("분류를 등록했습니다.");}
      else setMessage("분류를 저장하지 못했습니다.");
    } finally {setBusy(false);}
  }
  return <section className="panel settings">
    <h2>표 가져오기</h2>
    <label>CSV 파일<input type="file" accept=".csv,text/csv" disabled={busy} onChange={async event=>{
      const file=event.currentTarget.files?.[0];
      event.currentTarget.value="";
      if (!file) return;
      if (file.size>500000) {change("");setMessage("500KB 이하 파일을 선택해 주세요.");return;}
      setBusy(true);
      try {change(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));}
      catch {change("");setMessage("CSV 파일을 UTF-8로 저장한 뒤 다시 선택해 주세요.");}
      finally {setBusy(false);}
    }}/></label>
    <label>Excel·Markdown·CSV 붙여넣기<textarea aria-label="표 붙여넣기" value={input} maxLength={500000} rows={5} disabled={busy}
      onChange={event=>change(event.target.value)}/></label>
    <div><Button variant="outline" disabled={busy} onClick={()=>{
      try {
        const data=tableRows(input,normalizeLedgerName);
        if (data.length>1200) throw new Error("최대 1200행까지 가져올 수 있습니다.");
        setRaw(data);setMappings({});setMessage(data.length ? "" : "가져올 행이 없습니다.");
      } catch (error) {setRaw([]);setMessage((error as Error).message);}
    }}>미리보기</Button></div>
    {preview.length>0 && <>
      <p aria-live="polite">전체 {preview.length}건 · 정상 {ready}건 · 오류 {preview.length-ready}건 · 금액 합계 {total.toLocaleString("ko-KR")}원</p>
      <label><input type="checkbox" checked={batch} onChange={event=>setBatch(event.target.checked)}/>같은 원본 값에 일괄 적용</label>
      <ul className="ledger-breakdown">{preview.map((row,index)=>{
        const source=fields[index];
        const adjustment=mappings[index];
        const parents=categories.filter(category=>category.group===source.group && category.active);
        const normalized=normalizeLedgerName(source.category);
        const possible=parents.filter(parent=>source.categoryId ? parent.id===source.categoryId.trim() :
          parent.id===source.category.trim() || normalizeLedgerName(parent.name)===normalized);
        const parent=parents.find(item=>item.id===adjustment?.category) ?? (adjustment?.category===undefined && possible.length===1 ? possible[0] : undefined);
        const children=parent?.children.filter(child=>child.active) ?? [];
        const options={account:accounts.filter(account=>!account.archived && account.kind===accountKind(source.method)).map(account=>({id:account.id,name:accountLabel(account)})),
          category:parents,subcategory:children};
        return <li key={index}>
          <details open={row.error ? true : undefined}>
            <summary>{index+1}번째 거래 · {source.date} · {source.title} · {source.amount}</summary>
            <p>{source.group} · {source.rawMethod || "방식 미지정"} · {[source.account,source.category,source.subcategory].filter(Boolean).join(" / ")}</p>
            {source.detail && <p>{source.detail}</p>}
            <p>{row.error ?? row.title}</p>
            <div className="finance-fields">
              {mappingKeys.map(key=><label key={key}>{mappingLabels[key]} 매핑<select disabled={busy} value={adjustment?.[key] ?? "__original"}
                onChange={event=>map(index,key,event.target.value)}>
                <option value="__original">원본 유지</option><option value="">미지정</option>
                {options[key].map(item=><option value={item.id} key={item.id}>{item.name}{key==="account" && options.account.filter(option=>option.name===item.name).length>1 ? " · "+item.id : ""}</option>)}
              </select></label>)}
            </div>
            {row.error && <div className="row-actions">
              {!parent && source.category && !source.categoryId && (source.group==="수입" || source.group==="지출") && <Button variant="outline" disabled={busy}
                onClick={()=>void create(index,"category")}>원본 대분류 등록</Button>}
              {parent && source.subcategory && !source.subcategoryId && !children.some(child=>normalizeLedgerName(child.name)===normalizeLedgerName(source.subcategory)) &&
                <Button variant="outline" disabled={busy} onClick={()=>void create(index,"subcategory",parent)}>원본 세부 분류 등록</Button>}
            </div>}
          </details>
        </li>;
      })}</ul>
      <div><Button disabled={busy || ready!==preview.length} onClick={async ()=>{
        if (ready!==preview.length) return;
        setBusy(true);
        try {
          const next=preview.flatMap(result=>result.row ? [result.row] : []);
          if (await save([...rows,...next.map(({importKey,...row})=>{void importKey;return row;})])) {
            change("");setMessage(next.length+"건을 가져왔습니다.");
          } else setMessage("저장하지 못했습니다. 최신 데이터와 매핑을 확인해 주세요.");
        } finally {setBusy(false);}
      }}>전체 {preview.length}건 등록</Button></div>
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
