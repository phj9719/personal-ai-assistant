import Papa from "papaparse";
import {cardModes,interestTypes,purchaseMode} from "../installments/model.ts";
import type {Entry} from "../../modules.ts";
import {tableDate} from "../../shared/import.ts";
import {parseNumber} from "../../utilities/model.ts";
import type {Account} from "../model.ts";
import {accountLabel} from "../model.ts";
import {accountKind,categoryLabels,expenseMethods,incomeMethods,ledgerEntrySchema,methodLabels,roles,type Category,type LedgerDetails} from "./model.ts";

const columns=["거래 ID","거래 이름","거래 유형","거래일","금액(원)","대분류","세부 분류","결제·입금 방식","결제수단·입금 계좌","사용처·입금처","상세 내용 및 메모","집계 구분","카드 결제 구분","할부 개월 수","할부 이자 유형","예상 할부 이자","최초 납부 예정일","일시불 카드대금 출금","현금 이동 은행 계좌","결제수단 ID","대분류 ID","세부 분류 ID"];
const safeCell=(value:string)=>/^[\t\r=+\-@＝＋－＠]/.test(value) ? "'"+value : value;
const unprotect=(value:string)=>value.replace(/^'(?=[\t\r=+\-@＝＋－＠])/,"");

export function exportLedger(rows:Entry[],categories:Category[],accounts:Account[]) {
  const byId=new Map(accounts.map(account=>[account.id,account]));
  return "\uFEFF"+Papa.unparse({fields:columns,data:rows.map(row=>{
    const meta=row.ledger;
    const account=meta?.accountId ? byId.get(meta.accountId) : undefined;
    const mode=purchaseMode(row);
    const terms=mode==="installment" ? meta?.installment : undefined;
    const [parent,child]=categoryLabels(meta,categories);
    return [row.id,row.title,row.group,row.date,row.amount,parent==="미분류" ? "" : parent,child,meta?.method ? methodLabels[meta.method] : "",
      account ? accountLabel(account) : "",meta?.place ?? "",row.detail,meta?.role ? roles[meta.role] : "",mode ? cardModes[mode] : "",terms?.months ?? "",terms ? interestTypes[terms.interestType] : "",
      terms?.estimatedInterest ?? "",terms?.firstDue ?? "",meta?.singleDebit ? "예" : "",meta?.cashTransferAccountId ?? "",account?.id ?? "",meta?.categoryId ?? "",meta?.subcategoryId ?? ""]
      .map(value=>typeof value==="string" ? safeCell(value) : value);
  })});
}
export function ledgerFingerprint(row:Entry) {
  const meta=row.ledger;
  const terms=purchaseMode(row)==="installment" ? meta?.installment : undefined;
  return JSON.stringify([row.group,row.date,row.title.trim(),row.amount,row.detail.trim(),meta?.place ?? "",meta?.method ?? null,
    meta?.accountId ?? null,meta?.categoryId ?? null,meta?.subcategoryId ?? null,meta?.role ?? "ordinary",
    terms ? [terms.months,terms.interestType,terms.estimatedInterest,terms.firstDue] : null,!!meta?.singleDebit,meta?.cashTransferAccountId ?? null]);
}

export const normalizeLedgerName=(value:string)=>value.normalize("NFKC").trim()
  .replace(/\uFEFF/g,"").replace(/[·・･∙‧ㆍ]/g,"·").replace(/\s*·\s*/g,"·").replace(/\s+/g," ");

function reader(raw:Record<string,string>) {
  const cells=new Map(Object.entries(raw).map(([key,value])=>[normalizeLedgerName(key),value]));
  return (...keys:string[])=>unprotect(keys.map(key=>cells.get(normalizeLedgerName(key))).find(value=>value!==undefined) ?? "");
}

export function ledgerImportFields(raw:Record<string,string>) {
  const get=reader(raw);
  const group=normalizeLedgerName(get("거래 유형","구분","group"));
  const rawMethod=normalizeLedgerName(get("결제·입금 방식","결제 방식","입금 방식","method"));
  const methods=group==="수입" ? incomeMethods : expenseMethods;
  const aliases:Record<string,string>={카드:"card",이체:"transfer",계좌이체:group==="수입" ? "deposit" : "transfer"};
  const key=Object.hasOwn(aliases,rawMethod) ? aliases[rawMethod] : rawMethod.toLowerCase();
  const method=(Object.entries(methods).find(([id,label])=>id===key || normalizeLedgerName(label)===rawMethod)?.[0] ?? null) as LedgerDetails["method"];
  return {group,method,rawMethod,title:get("거래 이름","이름","title"),date:get("거래일","날짜","date"),amount:get("금액(원)","금액","amount"),
    account:get("결제수단·입금 계좌","결제수단","입금 계좌","account"),accountId:get("결제수단 ID"),
    category:get("대분류","용도","category"),categoryId:get("대분류 ID"),
    subcategory:get("세부 분류","subcategory"),subcategoryId:get("세부 분류 ID"),
    detail:get("상세 내용 및 메모","메모","detail")};
}

function matchAccounts(accounts:Account[],kind:Account["kind"]|null,value:string) {
  const key=normalizeLedgerName(value);
  if (!key) return [];
  const eligible=accounts.filter(row=>!row.archived && row.kind===kind);
  const id=eligible.find(row=>row.id===value.trim());
  return id ? [id] : eligible.filter(row=>[accountLabel(row),row.institution,row.name ?? ""].some(name=>normalizeLedgerName(name)===key));
}

function byName<T extends {id:string;name:string}>(rows:T[],value:string) {
  if (!value) return [];
  const id=rows.find(row=>row.id===value.trim());
  return id ? [id] : rows.filter(row=>normalizeLedgerName(row.name)===normalizeLedgerName(value));
}

export type LedgerMapping=Partial<Record<"account"|"category"|"subcategory",string>>;
export function parseLedgerImport(raw:Record<string,string>,accounts:Account[],categories:Category[],existing:Entry[],mapping:LedgerMapping={}) {
  const get=reader(raw);
  const fields=ledgerImportFields(raw);
  const {group,title,method,rawMethod}=fields;
  const date=tableDate(fields.date);
  if (!title || !date || (group!=="수입" && group!=="지출")) return {error:"거래 이름, 수입·지출 구분, 거래일을 확인해 주세요."};
  const importedId=get("거래 ID","id").trim();
  if (importedId && existing.some(row=>row.id===importedId)) return {error:"이미 등록된 거래 ID입니다."};
  if (rawMethod && !method && rawMethod!=="미지정") return {error:`결제·입금 방식 ‘${rawMethod}’이 거래 유형에 맞지 않습니다.`};
  const rawAccount=(mapping.account ?? (fields.accountId || fields.account)).trim();
  const kind=accountKind(method);
  const eligible=accounts.filter(row=>!row.archived && row.kind===kind);
  const matching=mapping.account || fields.accountId && mapping.account===undefined
    ? eligible.filter(row=>row.id===rawAccount)
    : matchAccounts(accounts,kind,rawAccount);
  if (rawAccount && matching.length!==1) return {error:matching.length>1
    ? `결제수단 ‘${rawAccount}’과 일치하는 활성 항목이 여러 개입니다. 직접 선택해 주세요.`
    : `결제수단 ‘${rawAccount}’과 일치하는 활성 항목이 없거나 결제 방식이 다릅니다.`};
  const rawCategory=(mapping.category ?? (fields.categoryId || fields.category)).trim();
  const rawChild=(mapping.subcategory ?? (fields.subcategoryId || fields.subcategory)).trim();
  const parents=categories.filter(row=>row.active && row.group===group);
  const childrenFor=(id:string|undefined)=>parents.find(row=>row.id===id)?.children.filter(row=>row.active) ?? [];
  const parentMatches=mapping.category!==undefined || fields.categoryId
    ? parents.filter(row=>row.id===rawCategory) : byName(parents,rawCategory);
  const parent=parentMatches.length===1 ? parentMatches[0] : undefined;
  if (rawCategory && normalizeLedgerName(rawCategory)!=="미분류" && !parent) return {error:
    `대분류 ‘${rawCategory}’${parentMatches.length>1 ? "과 일치하는 항목이 여러 개입니다." : "과 일치하는 활성 분류가 없거나 거래 유형이 다릅니다."}`};
  const children=childrenFor(parent?.id);
  const childMatches=mapping.subcategory!==undefined || fields.subcategoryId
    ? children.filter(row=>row.id===rawChild) : byName(children,rawChild);
  const child=childMatches.length===1 ? childMatches[0] : undefined;
  if (rawChild && !child) return {error:`세부 분류 ‘${rawChild}’${childMatches.length>1 ? "와 일치하는 항목이 여러 개입니다." : "와 일치하는 활성 분류가 선택한 대분류에 없습니다."}`};
  const rawRole=get("집계 구분","role");
  const role=rawRole==="본인 계좌 간 이체" ? "internal" : (Object.entries(roles).find(([key,label])=>key===rawRole || label===rawRole)?.[0] ?? "ordinary") as LedgerDetails["role"];
  if (rawRole && role==="ordinary" && rawRole!=="ordinary" && rawRole!==roles.ordinary) return {error:"집계 구분을 확인해 주세요."};
  const counterpart=get("현금 이동 은행 계좌");
  const bank=matchAccounts(accounts,"bank",counterpart);
  if (counterpart && (method!=="cash" || role!=="internal" || bank.length!==1)) return {error:"현금 이동의 은행 계좌를 확인해 주세요."};
  const cardKind=get("카드 결제 구분");
  const cardPurchase=group==="지출" && method==="card" && role==="ordinary";
  const months=get("할부 개월 수"), type=get("할부 이자 유형"), estimate=get("예상 할부 이자"), firstDue=get("최초 납부 예정일");
  const installment=cardKind===cardModes.installment;
  if ((cardKind && (!cardPurchase || (cardKind!==cardModes.single && !installment))) ||
      (!installment && (months || type || estimate || firstDue))) return {error:"카드 결제 구분과 할부 항목을 확인해 주세요."};
  const interestType=Object.entries(interestTypes).find(([key,label])=>key===type || label===type)?.[0] ?? (type ? "" : "unknown");
  const singleDebit=get("일시불 카드대금 출금");
  if (singleDebit && singleDebit!=="예") return {error:"일시불 카드대금 출금 항목은 비워 두거나 예로 입력해 주세요."};
  let amount:number|null, estimatedInterest:number|null;
  try {amount=parseNumber(get("금액(원)","금액","amount"),"원");estimatedInterest=parseNumber(estimate,"원");}
  catch {return {error:"금액을 확인해 주세요."};}
  const result=ledgerEntrySchema.safeParse({id:importedId || crypto.randomUUID(),group,date,title,amount,detail:get("상세 내용 및 메모","메모","detail"),
    ledger:{categoryId:parent?.id ?? null,subcategoryId:child?.id ?? null,method,accountId:matching[0]?.id ?? null,cashTransferAccountId:bank[0]?.id,place:get("사용처·입금처","사용처","입금처","place"),role,
      installment:installment ? {months:Number(months),interestType,estimatedInterest,firstDue:firstDue ? tableDate(firstDue) : null} : undefined,
      singleDebit:singleDebit==="예" ? true : undefined}});
  if (!result.success) return {error:"날짜, 금액, 거래 방식 또는 입력 길이를 확인해 주세요."};
  if (!importedId && existing.some(row=>ledgerFingerprint(row)===ledgerFingerprint(result.data))) return {error:"이미 같은 세부 내용의 거래가 있습니다."};
  return {row:{...result.data,importKey:importedId ? "id:"+importedId : ledgerFingerprint(result.data)},title:[date,group,title,amount?.toLocaleString("ko-KR")+"원",parent?.name,child?.name,matching[0] && accountLabel(matching[0])].filter(Boolean).join(" · ")};
}
