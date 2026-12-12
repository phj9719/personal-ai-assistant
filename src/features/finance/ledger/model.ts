import {z} from "zod";
import {installmentTerms} from "../installments/model.ts";
import type {Entry} from "../../modules.ts";
import {date,id,name,text,unique} from "../../shared/data.ts";
import {accountLabel,type Account} from "../model.ts";

export const directions = ["수입","지출"] as const;
export type Direction = typeof directions[number];
export const incomeMethods = {deposit:"계좌 입금",cash:"현금",other:"기타"} as const;
export const expenseMethods = {card:"카드결제",transfer:"직접이체",debit:"자동출금",cash:"현금",other:"기타"} as const;
export const methodLabels = {...incomeMethods,...expenseMethods};
export const roles = {ordinary:"일반 거래",internal:"자산 간 이동",cardSettlement:"카드 대금 출금"} as const;
const method = z.enum(["deposit","card","transfer","debit","cash","other"]);
export const ledgerDetails = z.strictObject({
  categoryId:id.nullable(),subcategoryId:id.nullable(),method:method.nullable(),accountId:id.nullable(),
  place:z.string().trim().max(150),role:z.enum(["ordinary","internal","cardSettlement"]),
  cashTransferAccountId:id.optional(),
  installment:installmentTerms.optional(),singleDebit:z.literal(true).optional(),
});
export type LedgerDetails = z.infer<typeof ledgerDetails>;
export function accountKind(method:LedgerDetails["method"]) {
  if (method==="card" || method==="cash") return method;
  if (method==="deposit" || method==="transfer" || method==="debit") return "bank";
  return null;
}
export function validDetails(group:Direction,meta:LedgerDetails) {
  return (!meta.method || Object.hasOwn(group==="수입" ? incomeMethods : expenseMethods,meta.method)) &&
    (!meta.cashTransferAccountId || (meta.role==="internal" && meta.method==="cash" && meta.cashTransferAccountId!==meta.accountId)) &&
    (!meta.accountId || !!accountKind(meta.method)) && (!meta.subcategoryId || !!meta.categoryId) &&
    (!meta.installment || (group==="지출" && meta.method==="card" && meta.role==="ordinary")) &&
    (!meta.singleDebit || meta.role==="cardSettlement") &&
    (meta.role!=="cardSettlement" || (group==="지출" && (meta.method===null || accountKind(meta.method)==="bank")));
}
export const ledgerEntrySchema = z.strictObject({
  id,title:name,group:z.enum(directions),date,detail:text,
  amount:z.number().positive().max(999999999999.99).refine(value=>{
    const scaled=value*100;
    return Math.abs(scaled-Math.round(scaled)) < Math.max(1e-7,Math.abs(scaled)*Number.EPSILON);
  }),
  completed:z.boolean().optional(),completedOn:date.optional(),ledger:ledgerDetails.optional(),
}).refine(row=>!row.ledger || validDetails(row.group,row.ledger)).refine(row=>{
  const terms=row.ledger?.installment;
  return !terms || (Number.isInteger(row.amount) && (!terms.firstDue || terms.firstDue>=row.date));
});
export type LedgerEntry = z.infer<typeof ledgerEntrySchema>;
export const blankDetails:LedgerDetails = {categoryId:null,subcategoryId:null,method:null,accountId:null,place:"",role:"ordinary"};
export const normalLedgerEntry = (row:Pick<Entry,"ledger">)=>!row.ledger || row.ledger.role==="ordinary";

const subcategory = z.strictObject({id,name,active:z.boolean()});
export const category = subcategory.extend({group:z.enum(directions),children:z.array(subcategory).max(100)});
export type Category = z.infer<typeof category>;
export const categoryList = z.array(category).max(500).refine(rows=>
  unique(rows.flatMap(row=>[row,...row.children]),row=>row.id) &&
  unique(rows,row=>row.group+":"+row.name.toLowerCase()) && rows.every(row=>unique(row.children,item=>item.name.toLowerCase())));
const defaultNames = {
  수입:["급여","상여금","부수입","이자","기타 수입"],
  지출:["식비","카페·간식","생활용품","쇼핑","주거","교통","통신","의료·건강","문화·여가","구독 서비스","가족·경조사","여행","기타"],
};
export const defaultCategories:Category[] = directions.flatMap((group,side)=>defaultNames[group].map((name,index)=>({
  id:"default-"+side+"-"+index,name,group,active:true,children:[],
})));

export type LedgerFilters = {year:string;month:string;from:string;to:string;group:string;category:string;subcategory:string;account:string;method:string;place:string;query:string};
export const blankFilters:LedgerFilters = {year:"",month:"",from:"",to:"",group:"",category:"",subcategory:"",account:"",method:"",place:"",query:""};
export function matchesLedger(row:{date:string;group?:string;title:string;detail?:string;ledger?:LedgerDetails},filters:LedgerFilters) {
  const meta=row.ledger ?? blankDetails;
  const dateMatch=filters.from || filters.to
    ? (!filters.from || row.date>=filters.from) && (!filters.to || row.date<=filters.to)
    : (!filters.year || row.date.startsWith(filters.year+"-")) && (!filters.month || row.date.slice(5,7)===filters.month);
  return dateMatch && (!filters.group || filters.group===row.group) &&
    (!filters.category || filters.category===(meta.categoryId ?? "none")) &&
    (!filters.subcategory || filters.subcategory===(meta.subcategoryId ?? "none")) &&
    (!filters.account || filters.account===(meta.accountId ?? (meta.method==="cash" ? "cash" : "none"))) &&
    (!filters.method || filters.method===(meta.method ?? "none")) &&
    meta.place.toLowerCase().includes(filters.place.trim().toLowerCase()) &&
    (row.title+" "+(row.detail ?? "")).toLowerCase().includes(filters.query.trim().toLowerCase());
}

export function categoryLabels(meta:LedgerDetails|undefined,categories:Category[]) {
  const parent=categories.find(row=>row.id===meta?.categoryId);
  const child=parent?.children.find(row=>row.id===meta?.subcategoryId);
  return [parent?.name ?? (meta?.categoryId ? "삭제된 분류" : "미분류"),child?.name ?? (meta?.subcategoryId ? "삭제된 세부 분류" : "")];
}
export function ledgerAccount(meta:LedgerDetails|undefined,accounts:Account[]) {
  const account=accounts.find(row=>row.id===meta?.accountId);
  return account ? accountLabel(account) : meta?.method==="cash" ? "현금" : "미지정";
}

export function ledgerReferenceError(next:Entry[],before:Entry[],accounts:Account[],categories:Category[],importing=false) {
  const bank=new Map(accounts.map(row=>[row.id,row]));
  const classes=new Map(categories.map(row=>[row.id,row]));
  const previous=new Map(before.map(row=>[row.id,row]));
  for (const row of next) {
    const meta=row.ledger;
    if (!meta) continue;
    const old=previous.get(row.id);
    if (meta.accountId) {
      const account=bank.get(meta.accountId);
      if (!account) return "연결된 결제수단이 없습니다. 거래의 결제수단을 확인해 주세요.";
      const unchanged=old?.group===row.group && old.ledger?.accountId===meta.accountId && old.ledger.method===meta.method;
      if (!importing && !unchanged && (account.archived || account.kind!==accountKind(meta.method))) return "선택한 방식과 맞는 사용 가능한 결제수단을 선택해 주세요.";
    }
    if (meta.cashTransferAccountId) {
      const counterpart=bank.get(meta.cashTransferAccountId);
      const unchanged=old?.ledger?.cashTransferAccountId===meta.cashTransferAccountId;
      if (!counterpart || (!unchanged && (counterpart.kind!=="bank" || (!importing && counterpart.archived)))) return "현금 이동에 연결할 은행 계좌를 확인해 주세요.";
    }
    const parent=meta.categoryId ? classes.get(meta.categoryId) : undefined;
    const unchanged=old?.group===row.group && old.ledger?.categoryId===meta.categoryId && old.ledger.subcategoryId===meta.subcategoryId;
    if (meta.categoryId && !importing && !unchanged && (!parent?.active || parent.group!==row.group ||
      (meta.subcategoryId && !parent.children.some(child=>child.id===meta.subcategoryId && child.active)))) return "거래 유형에 맞는 활성 분류를 선택해 주세요.";
  }
  return "";
}
