"use client";
import {useState,type ReactNode} from "react";
import {useRouter} from "next/navigation";
import {Button} from "./ui/button";
import type {Grants,Menu} from "@/features/access/policy";

export function AdminForm({action,children,label="저장"}:{action:string;children:ReactNode;label?:string}) {
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const router=useRouter();
  return <form className="panel settings" onSubmit={async event=>{
    event.preventDefault();
    if (busy) return;
    const form=event.currentTarget;
    const data=new FormData(form);
    const value=(key:string)=>String(data.get(key) ?? "");
    const nullable=(key:string)=>value(key) || null;
    const all=Object.fromEntries(data);
    const permissions=Object.fromEntries([...data.entries()].filter(([key,value])=>key.startsWith("grant:") && value!=="")
      .map(([key,value])=>[key.slice(6),value==="allow"]));
    const groups=data.getAll("groups");
    let payload:Record<string,unknown>={...all,action};
    if (action==="create") payload={action,email:value("email"),name:value("name"),password:value("password"),role:value("role"),active:data.has("active"),mustChange:data.has("mustChange"),groups,permissions};
    if (action==="profile" && data.has("withGrants")) payload={action,id:value("id"),email:value("email"),name:value("name"),role:value("role"),status:value("status"),reason:value("reason"),groups,permissions};
    if (action==="permissions") payload={action,id:value("id"),groups,permissions,copyFrom:nullable("copyFrom"),clear:data.has("clear")};
    if (action==="group") payload={action,id:nullable("id"),name:value("name"),permissions,copyFrom:nullable("copyFrom")};
    if (action==="group-delete") payload={action,id:value("id"),replace:nullable("replace")};
    if (action==="menu") payload={action,code:value("code"),name:value("name"),parent:nullable("parent"),position:Number(value("position")),enabled:data.has("enabled"),newMember:data.has("newMember"),note:value("note")};
    if (action==="settings") payload={action,settings:{name:value("name"),signup:value("signup"),default_group:nullable("default_group"),
      auto_existing:data.has("auto_existing"),maintenance:data.has("maintenance"),maintenance_message:value("maintenance_message"),
      ai_enabled:data.has("ai_enabled"),ai_daily:Number(value("ai_daily")),ai_global_daily:Number(value("ai_global_daily")),ai_parallel:Number(value("ai_parallel"))}};
    if (action==="quota") payload={action,id:value("id"),limit:nullable("limit")===null ? null : Number(value("limit"))};
    if (action==="notice") payload={action,id:nullable("id"),audience:nullable("audience"),kind:value("kind"),title:value("title"),body:value("body"),
      starts:value("starts")+":00+09:00",ends:nullable("ends") ? value("ends")+":00+09:00" : null,enabled:data.has("enabled"),important:data.has("important")};
    setBusy(true);setStatus("");
    try {
      const response=await fetch("/api/admin",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const result=await response.json() as {message?:string;error?:string};
      setStatus(result.message ?? result.error ?? "요청에 실패했습니다.");
      if (response.ok) {
        for (const field of form.querySelectorAll<HTMLInputElement>('input[type="password"]')) field.value="";
        if (["create","notice","group"].includes(action) && !value("id")) form.reset();
        router.refresh();
      }
    } catch {setStatus("요청에 실패했습니다.");}
    finally {setBusy(false);}
  }}>
    {children}<div><Button type="submit" disabled={busy}>{label}</Button></div>
    {status && <p role="status">{status}</p>}
  </form>;
}

export function GrantsEditor({menus,values={}}:{menus:Menu[];values?:Grants}) {
  const [grants,setGrants]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(values).map(([key,allowed])=>[key,allowed ? "allow" : "deny"])));
  function set(codes:string[],value:string) {
    setGrants(current=>({...current,...Object.fromEntries(codes.map(code=>[code,value]))}));
  }
  function descendants(parent:string):string[] {
    const children=menus.filter(row=>row.parent===parent);
    return [parent,...children.flatMap(row=>descendants(row.code))];
  }
  return <fieldset className="settings"><legend>메뉴 권한</legend>
    <div className="row-actions">
      <Button type="button" variant="outline" onClick={()=>set(menus.map(row=>row.code),"allow")}>전체 허용</Button>
      <Button type="button" variant="outline" onClick={()=>set(menus.map(row=>row.code),"deny")}>전체 차단</Button>
      <Button type="button" variant="outline" onClick={()=>set(menus.map(row=>row.code),"")}>개별 설정 지우기</Button>
    </div>
    <div className="admin-grid">{menus.map(menu=><div key={menu.code}>
      <label>{menu.name}{menu.parent && " · 하위 메뉴"}<select name={"grant:"+menu.code} value={grants[menu.code] ?? ""} onChange={event=>set([menu.code],event.target.value)}>
        <option value="">상속</option><option value="allow">허용</option><option value="deny">차단</option>
      </select></label>
      {menus.some(row=>row.parent===menu.code) && <div className="row-actions">
        <Button type="button" variant="outline" onClick={()=>set(descendants(menu.code),"allow")}>하위까지 허용</Button>
        <Button type="button" variant="outline" onClick={()=>set(descendants(menu.code),"deny")}>하위까지 차단</Button>
      </div>}
    </div>)}</div>
  </fieldset>;
}
export function AdminTheme() {
  const [dark,setDark]=useState(false);
  return <Button variant="ghost" onClick={()=>{
    document.documentElement.dataset.theme=dark ? "light" : "dark";
    setDark(!dark);
  }}>{dark ? "라이트 모드" : "다크 모드"}</Button>;
}
