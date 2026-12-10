import {emptyData,type Documents,type Domain,type WorkspaceData} from "../workspace/data.ts";

export const financeTabs=["finance","fixed","saving","accounts","finance-stats","settlements","subscriptions","opening"] as const;
export const requires:Record<string,string[]>={fixed:["finance","accounts"],saving:["finance","accounts"],accounts:["finance"],"finance-stats":["finance"],settlements:["finance"],subscriptions:["finance"],opening:["finance"]};
export type Menu={code:string;name:string;path:string;icon:string;parent:string|null;position:number;enabled:boolean;new_member:boolean;note:string};
export type Grants=Record<string,boolean>;

export function resolveMenus(menus:Menu[],overrides:Grants,groups:Grants[]) {
  const index=new Map(menus.map(menu=>[menu.code,menu]));
  const resolved=new Map<string,boolean>();
  function allowed(code:string,trail=new Set<string>()):boolean {
    if (resolved.has(code)) return resolved.get(code)!;
    const menu=index.get(code);
    if (!menu?.enabled || trail.has(code)) return false;
    const values=groups.flatMap(group=>group[code]===undefined ? [] : [group[code]]);
    const granted=overrides[code] ?? (!values.includes(false) && values.includes(true));
    const parents=new Set([...(requires[code] ?? []),...(menu.parent ? [menu.parent] : [])]);
    const result=granted && [...parents].every(parent=>allowed(parent,new Set([...trail,code])));
    resolved.set(code,result);
    return result;
  }
  return menus.filter(menu=>allowed(menu.code));
}
const accessFor:Partial<Record<Domain,string>>={voice:"assistant",chat:"assistant",memories:"assistant",utilities:"utilities",baseball:"baseball",life:"life",settlements:"settlements",subscriptions:"subscriptions"};
export function domainAllowed(domain:Domain,menus:Set<string>) {
  if (domain==="records") return Object.keys(emptyData.records).some(code=>menus.has(code));
  if (domain==="finance") return menus.has("finance");
  return !accessFor[domain] || menus.has(accessFor[domain]!);
}

function fieldAllowed(domain:"finance"|"records",field:string,menus:Set<string>) {
  if (domain==="records") return menus.has(field);
  const keys:Record<string,string>={accounts:"accounts",rules:"fixed",monthly:"fixed",transfers:"saving",opening:"opening",categories:"finance"};
  return menus.has("finance") && !!keys[field] && menus.has(keys[field]);
}
export function projectValue(domain:Domain,value:unknown,menus:Set<string>) {
  if (domain!=="records" && domain!=="finance") return value;
  const base=emptyData[domain];
  const source=value as Record<string,unknown>;
  return {...base,...Object.fromEntries(Object.entries(source).filter(([field])=>fieldAllowed(domain,field,menus)))};
}
export function projectDocuments(data:Documents,menus:Set<string>):Documents {
  return Object.fromEntries(Object.entries(data).flatMap(([key,row])=>{
    const domain=key as Domain;
    return domainAllowed(domain,menus) ? [[domain,{...row,value:projectValue(domain,row.value,menus)}]] : [];
  }));
}
export function mergePermitted(domain:Domain,current:unknown,proposed:unknown,menus:Set<string>) {
  if (domain!=="records" && domain!=="finance") return proposed;
  const base=(current ?? emptyData[domain]) as Record<string,unknown>;
  const changed=proposed as Record<string,unknown>;
  const result={...base};
  for (const field of new Set([...Object.keys(base),...Object.keys(changed)])) {
    if (!fieldAllowed(domain,field,menus)) continue;
    if (Object.hasOwn(changed,field)) result[field]=changed[field];
    else delete result[field];
  }
  return result;
}
export function importAllowed(domain:Domain,value:WorkspaceData[Domain],menus:Set<string>) {
  if (!domainAllowed(domain,menus)) return false;
  if (domain!=="records" && domain!=="finance") return true;
  return Object.entries(value).every(([field,entry])=>fieldAllowed(domain,field,menus) || (Array.isArray(entry) && !entry.length));
}
