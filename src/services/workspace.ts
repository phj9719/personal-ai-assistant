import type {PoolClient} from "pg";
import {domainAllowed,importAllowed,mergePermitted,projectDocuments} from "../features/access/policy";
import {installmentChangeError} from "../features/finance/installments/model";
import {defaultCategories,ledgerReferenceError} from "../features/finance/ledger/model";
import {financeLinkError} from "../features/finance/ledger/flows";
import {accountLifecycleError} from "../features/finance/account-management";
import {validateMonthlyDeletion,type MonthlyDeletion} from "../features/finance/monthly-deletion";
import {needsResidenceConfirmation,type UtilityState} from "../features/utilities/model";
import {subscriptionHistoryError,subscriptionLinks} from "../features/subscriptions/links";
import {chatAction} from "../features/workspace/chat";
import {changeChat,ChatWriteConflict,readChat} from "../repositories/chat";
import { DocumentConstraint,importDocuments,documentsFor,writeDocument } from "../repositories/workspace";
import {baseballGuard} from "./baseball-validation";
import {settlementGuard} from "./settlement-validation";
import { domains,emptyData,type WorkspaceData,type Domain,type Documents } from "../features/workspace/data";
import { importRequest, parseDocument, writeRequest } from "./workspace-validation";

export async function readWorkspace(client:PoolClient,userId:string,menus:Set<string>) {
  const [documents,sessions] = await Promise.all([documentsFor(userId,client),menus.has("assistant") ? readChat(userId,client) : []]);
  return projectDocuments({...documents,chat:{revision:0,value:sessions}},menus);
}

export function workspaceFailure(error:unknown) {
  if (error instanceof ChatWriteConflict) return {status:409,error:"같은 메시지 식별자로 다른 요청을 저장할 수 없습니다."} as const;
  if (error instanceof DocumentConstraint) return {status:422,error:error.message} as const;
  return {status:503,error:"데이터베이스 저장에 실패했습니다. 다시 시도해 주세요."} as const;
}

export async function saveWorkspace(client:PoolClient,userId:string,body:unknown,menus:Set<string>) {
  const denied={status:403,error:"이 업무에 접근할 권한이 없습니다."} as const;
  const chat = chatAction.safeParse(body);
  if (chat.success) {
    if (!menus.has("assistant")) return denied;
    const sessions = await changeChat(client,userId,chat.data);
    return sessions ? {status:200,documents:{chat:{revision:0,value:sessions}}} as const :
      {status:404,error:"대화 또는 메시지를 찾을 수 없습니다."} as const;
  }
  const importing = importRequest.safeParse(body);
  if (importing.success) {
    const entries:[Domain,unknown][] = [];
    for (const domain of domains) {
      if (!Object.hasOwn(importing.data.data,domain)) continue;
      const parsed = parseDocument(domain,importing.data.data[domain]);
      if (!parsed.success) return {status:400,error:"가져올 브라우저 데이터 형식을 확인해 주세요."} as const;
      if (!importAllowed(domain,parsed.data,menus)) return denied;
      entries.push([domain,parsed.data]);
    }
    if (!entries.length) return {status:400,error:"가져올 데이터가 없습니다."} as const;
    const documents = await importDocuments(client,userId,entries,workspaceGuard(importing.data.confirmedOutsideResidence,undefined,true));
    return documents ? {status:200,documents:projectDocuments(documents,menus)} as const :
      {status:409,error:"대상 영역에 데이터가 있거나 이전에 가져오기를 완료했습니다. 기존 데이터는 유지됩니다."} as const;
  }
  const update = writeRequest.safeParse(body);
  if (!update.success) return {status:400,error:"저장 요청 형식을 확인해 주세요."} as const;
  const {domain,revision,value} = update.data;
  if (!domainAllowed(domain,menus)) return denied;
  if (domain==="chat") return {status:400,error:"채팅 기록은 채팅 작업 요청으로 관리합니다."} as const;
  const document = parseDocument(domain,value);
  if (!document.success) return {status:400,error:"유효하지 않거나 중복된 데이터가 있습니다."} as const;
  if (!importAllowed(domain,document.data,menus)) return denied;
  const guard = workspaceGuard(update.data.confirmedOutsideResidence,update.data.monthlyDeletion);
  const saved=await writeDocument(client,userId,domain,revision,current=>mergePermitted(domain,current[domain]?.value,document.data,menus),guard);
  return saved ? {status:200,documents:projectDocuments({[domain]:saved},menus)} as const :
    {status:409,error:"다른 탭에서 데이터가 변경되었습니다. 최신 데이터를 불러왔으니 확인 후 다시 시도해 주세요."} as const;
}

function workspaceGuard(confirmedOutsideResidence?:true,monthlyDeletion?:MonthlyDeletion,importing=false) {
  return (current:Documents,changes:[Domain,unknown][])=>{
    const utility = changes.find(([domain])=>domain==="utilities")?.[1] as UtilityState|undefined;
    if (utility && !confirmedOutsideResidence && needsResidenceConfirmation(current.utilities?.value as UtilityState|undefined,utility)) {
      return "거주 기간과 겹치지 않는 청구가 있습니다. 실제 관리비로 저장하려면 확인해 주세요.";
    }
    return guardWorkspace(current,changes,monthlyDeletion,importing);
  };
}

function guardWorkspace(current:Documents,changes:[Domain,unknown][],monthlyDeletion:MonthlyDeletion|undefined,importing:boolean) {
  const issue=settlementGuard(current,changes) || baseballGuard(current,changes);
  if (issue) return issue;
  const updates=new Map(changes);
  const get=<K extends Domain>(key:K)=>(updates.get(key) ?? current[key]?.value ?? emptyData[key]) as WorkspaceData[K];
  if (updates.has("finance")) {
    const finance = (current.finance?.value ?? emptyData.finance) as WorkspaceData["finance"];
    const removalIssue = validateMonthlyDeletion(finance.monthly,get("finance").monthly,get("subscriptions"),monthlyDeletion);
    if (removalIssue) return removalIssue;
  }
  const previous=(current.subscriptions?.value ?? emptyData.subscriptions) as WorkspaceData["subscriptions"];
  if (!importing && (updates.has("finance") || updates.has("subscriptions"))) {
    const finance = (current.finance?.value ?? emptyData.finance) as WorkspaceData["finance"];
    const lifecycleIssue = accountLifecycleError(finance,get("finance"),previous,get("subscriptions"));
    if (lifecycleIssue) return lifecycleIssue;
  }
  const ledger = get("records").finance;
  const finance = get("finance");
  const oldLedger = (current.records?.value as WorkspaceData["records"]|undefined)?.finance ?? [];
  const ledgerIssue = ledgerReferenceError(ledger,oldLedger,finance.accounts,finance.categories ?? defaultCategories,importing) ||
    installmentChangeError(ledger,oldLedger,finance.opening?.payments ?? []) ||
    financeLinkError(finance,ledger,get("settlements"),get("baseball"),get("subscriptions"),
      importing ? finance : (current.finance?.value ?? emptyData.finance) as WorkspaceData["finance"]);
  if (ledgerIssue) return ledgerIssue;
  return subscriptionHistoryError(previous,get("subscriptions")) || subscriptionLinks(get("subscriptions"),get("records").finance,get("finance"),get("settlements"),get("baseball"));
}
