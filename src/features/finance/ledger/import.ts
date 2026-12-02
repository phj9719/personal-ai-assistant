import Papa from "papaparse";
import type {Entry} from "../../modules.ts";
import {tableDate} from "../../shared/import.ts";
import {parseNumber} from "../../utilities/model.ts";
import type {Account} from "../model.ts";
import {accountLabel} from "../model.ts";
import {accountKind,categoryLabels,expenseMethods,incomeMethods,ledgerEntrySchema,methodLabels,roles,type Category,type LedgerDetails} from "./model.ts";

const columns=["거래 ID","거래 이름","거래 유형","거래일","금액(원)","대분류","세부 분류","결제·입금 방식","결제수단·입금 계좌","사용처·입금처","상세 내용 및 메모","집계 구분"];
const safeCell=(value:string)=>/^[\t\r=+\-@＝＋－＠]/.test(value) ? "'"+value : value;
const unprotect=(value:string)=>value.replace(/^'(?=[\t\r=+\-@＝＋－＠])/,"");

export function exportLedger(rows:Entry[],categories:Category[],accounts:Account[]) {
  const byId=new Map(accounts.map(account=>[account.id,account]));
  return "\uFEFF"+Papa.unparse({fields:columns,data:rows.map(row=>{
    const meta=row.ledger;
    const account=meta?.accountId ? byId.get(meta.accountId) : undefined;
    const [parent,child]=categoryLabels(meta,categories);
    return [row.id,row.title,row.group,row.date,row.amount,parent==="미분류" ? "" : parent,child,meta?.method ? methodLabels[meta.method] : "",
      account ? accountLabel(account) : "",meta?.place ?? "",row.detail,meta?.role ? roles[meta.role] : ""]
      .map(value=>typeof value==="string" ? safeCell(value) : value);
  })});
}
export function ledgerFingerprint(row:Entry) {
  const meta=row.ledger;
  return JSON.stringify([row.group,row.date,row.title.trim(),row.amount,row.detail.trim(),meta?.place ?? "",meta?.method ?? null,
    meta?.accountId ?? null,meta?.categoryId ?? null,meta?.subcategoryId ?? null,meta?.role ?? "ordinary"]);
}

export function parseLedgerImport(raw:Record<string,string>,accounts:Account[],categories:Category[],existing:Entry[]) {
  const get=(...names:string[])=>unprotect(names.map(name=>raw[name] ?? raw["\uFEFF"+name]).find(value=>value!==undefined) ?? "");
  const group=get("거래 유형","구분","group");
  const date=tableDate(get("거래일","날짜","date"));
  const title=get("거래 이름","이름","title");
  if (!title || !date || (group!=="수입" && group!=="지출")) return {error:"거래 이름, 수입·지출 구분, 거래일을 확인해 주세요."};
  const importedId=get("거래 ID","id");
  if (importedId && existing.some(row=>row.id===importedId)) return {error:"이미 등록된 거래 ID입니다."};
  const methods=group==="수입" ? incomeMethods : expenseMethods;
  const rawMethod=get("결제·입금 방식","결제 방식","입금 방식","method");
  const method=(Object.entries(methods).find(([key,label])=>key===rawMethod || label===rawMethod)?.[0] ?? null) as LedgerDetails["method"];
  if (rawMethod && !method && rawMethod!=="미지정") return {error:"거래 유형에 맞는 결제·입금 방식이 필요합니다."};
  const rawAccount=get("결제수단·입금 계좌","결제수단","입금 계좌","account");
  const matching=accounts.filter(row=>!row.archived && row.kind===accountKind(method) && (row.id===rawAccount || accountLabel(row)===rawAccount));
  if (rawAccount && matching.length!==1) return {error:"결제수단 이름 또는 ID가 일치하는 활성 결제수단 한 개가 필요합니다."};
  const rawCategory=get("대분류","용도","category");
  const parent=categories.find(row=>row.active && row.group===group && (row.id===rawCategory || row.name===rawCategory));
  const rawChild=get("세부 분류","subcategory");
  const child=parent?.children.find(row=>row.active && (row.id===rawChild || row.name===rawChild));
  if ((rawCategory && rawCategory!=="미분류" && !parent) || (rawChild && !child)) return {error:"거래 유형과 일치하는 활성 분류가 필요합니다."};
  const rawRole=get("집계 구분","role");
  const role=(Object.entries(roles).find(([key,label])=>key===rawRole || label===rawRole)?.[0] ?? "ordinary") as LedgerDetails["role"];
  if (rawRole && role==="ordinary" && rawRole!=="ordinary" && rawRole!==roles.ordinary) return {error:"집계 구분을 확인해 주세요."};
  let amount:number|null;
  try {amount=parseNumber(get("금액(원)","금액","amount"),"원");}
  catch {return {error:"금액을 확인해 주세요."};}
  const result=ledgerEntrySchema.safeParse({id:importedId || crypto.randomUUID(),group,date,title,amount,detail:get("상세 내용 및 메모","메모","detail"),
    ledger:{categoryId:parent?.id ?? null,subcategoryId:child?.id ?? null,method,accountId:matching[0]?.id ?? null,place:get("사용처·입금처","사용처","입금처","place"),role}});
  if (!result.success) return {error:"날짜, 금액, 거래 방식 또는 입력 길이를 확인해 주세요."};
  if (!importedId && existing.some(row=>ledgerFingerprint(row)===ledgerFingerprint(result.data))) return {error:"이미 같은 세부 내용의 거래가 있습니다."};
  return {row:{...result.data,importKey:importedId ? "id:"+importedId : ledgerFingerprint(result.data)},title:[date,group,title,amount?.toLocaleString("ko-KR")+"원",parent?.name,child?.name,matching[0] && accountLabel(matching[0])].filter(Boolean).join(" · ")};
}
