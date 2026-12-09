import Link from "next/link";
import {redirect} from "next/navigation";
import {z} from "zod";
import {authenticatedAccount} from "@/auth";
import {adminData,adminSections,type AdminSection} from "@/services/admin";
import {AdminForm,AdminTheme,GrantsEditor} from "@/components/admin-forms";
import {Cards} from "@/features/shared/panel";
import type {Settings} from "@/repositories/users";

const titles:Record<AdminSection,string>={dashboard:"관리자 대시보드",members:"회원 관리",approvals:"가입 승인",menus:"메뉴 관리",permissions:"사용자별 메뉴 권한",groups:"메뉴 권한 그룹",settings:"서비스 설정",logs:"운영 로그",notices:"공지사항",ai:"AI 관리"};
const roles={admin:"관리자",member:"일반 사용자"};
const states={pending:"승인 대기",active:"활성",inactive:"비활성",rejected:"가입 거절",withdrawn:"탈퇴"};
const policies={closed:"가입 차단",approval:"승인제 가입",open:"자유 가입"};
const noticeKinds={general:"일반",maintenance:"점검",update:"업데이트"};
const format=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"medium",timeStyle:"short"});
const formatDate=(date:Date|null)=>date ? format.format(date) : "—";
const localDate=(date:Date|null)=>date ? new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul",dateStyle:"short",timeStyle:"short"}).format(date).replace(" ","T") : "";
const options=(values:Record<string,string>)=>Object.entries(values).map(([value,label])=><option key={value} value={value}>{label}</option>);
const hidden=(name:string,value:string)=><input type="hidden" name={name} value={value}/>;
const checkbox=(name:string,label:string,checked:boolean)=><label><input name={name} type="checkbox" defaultChecked={checked}/>{label}</label>;
const titleInput=(name:string,label:string,value?:string)=><label>{label}<input name={name} defaultValue={value} maxLength={80} required/></label>;
type Data=Awaited<ReturnType<typeof adminData>>;
function groupsInput(groups:Data["groups"],selected:string[]=[]) {
  return <label>권한 그룹<select name="groups" multiple size={Math.min(5,Math.max(2,groups.length))} defaultValue={selected}>
    {groups.map(group=><option key={group.id} value={group.id}>{group.name}</option>)}</select></label>;
}
function memberPicker(data:Data,name:string,blank:string,value?:string) {
  return <select name={name} defaultValue={value ?? ""}>
    <option value="">{blank}</option>{data.users.filter(row=>row.status!=="withdrawn").map(row=><option key={row.id} value={row.id}>{row.name} · {row.email}</option>)}
    {value && !data.users.some(row=>row.id===value) && <option value={value}>{value}</option>}
  </select>;
}
function dateFilter(query:Record<string,string>,section:string) {
  return <form className="panel admin-grid" action="/admin">
    {hidden("section",section)}
    <label>이름·이메일·ID<input name="q" defaultValue={query.q} maxLength={254}/></label>
    <label>역할<select name="role" defaultValue={query.role ?? ""}><option value="">전체</option>{options(roles)}</select></label>
    <label>상태<select name="status" defaultValue={query.status ?? ""}><option value="">전체</option>{options(states)}</select></label>
    <label>가입일부터<input type="date" name="from" defaultValue={query.from}/></label>
    <label>가입일까지<input type="date" name="to" defaultValue={query.to}/></label>
    <label>정렬<select name="order" defaultValue={query.order ?? ""}><option value="">최근 가입순</option><option value="oldest">오래된 가입순</option></select></label>
    <div><button className="button" type="submit">검색</button></div>
  </form>;
}

export const dynamic="force-dynamic";
export default async function AdminPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const user=await authenticatedAccount();
  if (!user) redirect("/login");
  if (user.must_change_password) redirect("/account");
  if (user.role!=="admin") return <main className="page"><h1>접근 권한이 없습니다</h1><Link href="/">온하루로 이동</Link></main>;
  const raw=await searchParams;
  const query=Object.fromEntries(Object.entries(raw).filter((entry):entry is [string,string]=>typeof entry[1]==="string"));
  const section=adminSections.includes(query.section as AdminSection) ? query.section as AdminSection : "dashboard";
  const id=z.uuid().safeParse(query.id);
  const data=await adminData(section,query,id.success ? id.data : undefined);
  const totalAI=data.ai.find(row=>row.id===null);
  return <div className="admin-shell">
    <aside className="panel admin-side"><Link href="/admin" className="brand">{data.settings.name} 관리자</Link>
      <nav aria-label="관리자 메뉴">{adminSections.map(item=><Link key={item} href={"/admin?section="+item} aria-current={item===section ? "page" : undefined}>{titles[item]}</Link>)}</nav>
    </aside>
    <div className="admin-main"><header className="panel admin-header"><Link href="/">개인 온하루</Link><Link href="/account">내 계정</Link><AdminTheme/></header>
      <main><h1>{titles[section]}</h1>
      {section==="dashboard" && <>
        <Cards items={[["전체 회원",String(data.dashboard.reduce((sum,row)=>sum+row.total,0))],
          ...Object.entries(states).map(([key,label]):[string,string]=>[label,String(data.dashboard.find(row=>row.status===key)?.total ?? 0)]),
          ["오늘 가입",String(data.dashboard.reduce((sum,row)=>sum+row.today,0))],["오늘 AI 요청",String(totalAI?.requests ?? 0)],
          ["AI 성공",String(totalAI?.success ?? 0)],["AI 실패",String(totalAI?.failure ?? 0)]]}/>
        <p className="panel">PostgreSQL 연결 정상 · AI {data.settings.ai_enabled ? "이용 가능" : "중지"} · {process.env.AI_PROVIDER==="ollama" ? (process.env.OLLAMA_MODEL ?? "gemma3:4b") : "Mock 모델"}</p>
        <section className="panel"><h2>최근 가입 회원</h2><ul className="rows">{data.users.slice(0,8).map(row=><li key={row.id}>{row.name}<time>{formatDate(row.created_at)}</time></li>)}</ul></section>
      </>}
      {(section==="members" || section==="approvals" || section==="permissions" || section==="ai") && <>
        {dateFilter(query,section)}
        {section==="members" && <details><summary>회원 직접 등록</summary><AdminForm action="create">
          {titleInput("name","이름")}<label>이메일<input name="email" type="email" required/></label>
          <label>초기 비밀번호<input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={256} required/></label>
          <label>역할<select name="role" defaultValue="member">{options(roles)}</select></label>
          {checkbox("active","활성 계정",true)}{checkbox("mustChange","첫 로그인 시 비밀번호 변경 요구",true)}
          {groupsInput(data.groups)}<GrantsEditor menus={data.menus}/>
        </AdminForm></details>}
        {data.users.map(row=><details className="panel" key={row.id} open={id.success && row.id===id.data || undefined}>
          <summary>{row.name} · {row.email} · {roles[row.role]} · {states[row.status]}</summary>
          <p>ID {row.id} · 가입 {formatDate(row.created_at)} · 승인 {formatDate(row.approved_at)} · 최근 로그인 {formatDate(row.last_login_at)}</p>
          <p>그룹 {row.groups.map(group=>data.groups.find(item=>item.id===group)?.name).filter(Boolean).join(", ") || "미지정"}</p>
          {row.status!=="withdrawn" && <>
            {(section==="members" || section==="approvals") && <AdminForm action="profile">{hidden("id",row.id)}
              {titleInput("name","이름",row.name)}<label>이메일<input type="email" name="email" defaultValue={row.email} required/></label>
              <label>역할<select name="role" defaultValue={row.role}>{options(roles)}</select></label>
              <label>계정 상태<select name="status" defaultValue={row.status}>{options({pending:states.pending,active:states.active,inactive:states.inactive,rejected:states.rejected})}</select></label>
              <label>가입 거절 사유<input name="reason" defaultValue={row.rejection_reason ?? ""} maxLength={500}/></label>
              {section==="approvals" && <>{hidden("withGrants","yes")}{groupsInput(data.groups,row.groups)}
                <GrantsEditor key={JSON.stringify(row.permissions)} menus={data.menus} values={row.permissions}/></>}
            </AdminForm>}
            {section==="members" && <>
              <Link href={"/admin?section=logs&id="+row.id}>로그인 이력 보기</Link>
              <AdminForm action="reset" label="초기화">{hidden("id",row.id)}<label>새 초기 비밀번호<input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={256} required/></label></AdminForm>
              <AdminForm action="remove" label="계정과 개인 데이터 삭제">{hidden("id",row.id)}
                <p>업무 문서, 채팅과 기억, 개인 설정을 삭제하고 모든 세션을 종료합니다.</p><label>확인하려면 삭제 입력<input name="confirm" pattern="삭제" required/></label>
              </AdminForm>
            </>}
            {section==="permissions" && <AdminForm action="permissions">
              {hidden("id",row.id)}
              {groupsInput(data.groups,row.groups)}
              <GrantsEditor key={JSON.stringify(row.permissions)} menus={data.menus} values={row.permissions}/>
              <label>다른 사용자의 권한 복사{memberPicker(data,"copyFrom","직접 지정")}</label>
              {checkbox("clear","신규 회원 기본 권한으로 초기화",false)}
            </AdminForm>}
            {section==="ai" && <AdminForm action="quota">{hidden("id",row.id)}
              <label>일일 AI 한도<input name="limit" type="number" min="0" max="100000" defaultValue={row.ai_limit ?? ""} placeholder="서비스 기본값"/></label>
              <p>오늘 요청 {data.ai.find(item=>item.id===row.id)?.requests ?? 0}건</p>
            </AdminForm>}
          </>}
        </details>)}
        <nav className="row-actions" aria-label="페이지 이동">
          {data.page>0 && <Link href={"/admin?"+new URLSearchParams({...query,section,page:String(data.page-1)})}>이전 페이지</Link>}
          {data.hasNext && <Link href={"/admin?"+new URLSearchParams({...query,section,page:String(data.page+1)})}>다음 페이지</Link>}
        </nav>
      </>}
      {section==="menus" && data.menus.map(row=><details className="panel" key={row.code}><summary>{row.name} · {row.enabled ? "활성" : "비활성"}</summary>
        <AdminForm action="menu">{hidden("code",row.code)}<p>메뉴 코드 {row.code} · 경로 {row.path} · 아이콘 {row.icon}</p>
          {titleInput("name","표시 이름",row.name)}
          <label>상위 메뉴<select name="parent" defaultValue={row.parent ?? ""}><option value="">최상위</option>
            {data.menus.filter(menu=>menu.code!==row.code).map(menu=><option key={menu.code} value={menu.code}>{menu.name}</option>)}</select></label>
          <label>표시 순서<input type="number" name="position" defaultValue={row.position} min="0" max="10000" required/></label>
          {checkbox("enabled","업무 메뉴 활성",row.enabled)}{checkbox("newMember","신규 회원에게 기본 제공",row.new_member)}
          <label>비고<input name="note" defaultValue={row.note} maxLength={500}/></label>
        </AdminForm>
      </details>)}
      {section==="groups" && <>
        <GroupForm data={data}/>
        {data.groups.map(group=><details key={group.id} className="panel" open={query.id===group.id || undefined}>
          <summary>{group.name} · 회원 {group.members}명</summary>
          <Link href={"/admin?section=groups&id="+group.id}>소속 회원 조회</Link>
          {query.id===group.id && <ul>{data.members.map(member=><li key={member.id}>{member.name} · {member.email}</li>)}</ul>}
          <GroupForm data={data} group={group}/>
          <AdminForm action="group-delete" label="그룹 삭제">{hidden("id",group.id)}
            <label>대체 그룹<select name="replace"><option value="">연결 해제</option>
              {data.groups.filter(item=>item.id!==group.id).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label>
          </AdminForm>
        </details>)}
      </>}
      {section==="settings" && <SettingsForm data={data}/>}
      {section==="ai" && <section className="panel"><h2>오늘 AI 이용 현황</h2>
        <p>{process.env.AI_PROVIDER==="ollama" ? (process.env.OLLAMA_MODEL ?? "gemma3:4b") : "Mock"} · {totalAI?.requests ?? 0}건 · 성공 {totalAI?.success ?? 0}건 · 실패 {totalAI?.failure ?? 0}건</p>
        <ul className="rows">{data.ai.filter(row=>row.id).map(row=><li key={row.id}>{data.users.find(user=>user.id===row.id)?.name ?? row.id} · {row.requests}건 · 평균 {row.duration ?? "—"}ms · {formatDate(row.recent)}</li>)}</ul>
      </section>}
      {section==="logs" || section==="dashboard" ? <>
        <section className="panel"><h2>로그인 이력</h2><ul className="rows">{data.logins.map((row,index)=><li key={index}>{row.name ?? "알 수 없는 계정"} · {row.result}<time>{formatDate(row.created_at)}</time></li>)}</ul></section>
        <section className="panel"><h2>관리자 작업 이력</h2><ul className="rows">{data.auditRows.map((row,index)=><li key={index}><div>{row.action} · {row.actor ?? "—"} → {row.target ?? "서비스"}
          {section==="logs" && <small>{JSON.stringify(row.detail)}</small>}</div><time>{formatDate(row.created_at)}</time></li>)}</ul></section>
      </> : null}
      {section==="notices" && <NoticeForm data={data}/>}
      {(section==="notices" || section==="dashboard") && <section className="panel"><h2>최근 공지사항</h2>
        {data.notices.map(row=><details key={row.id}><summary>{row.title} · {formatDate(row.starts_at)}</summary><p>{row.body}</p>
          {section==="notices" && <><NoticeForm data={data} item={row}/><AdminForm action="notice-delete" label="공지 삭제">{hidden("id",row.id)}</AdminForm></>}
        </details>)}
      </section>}
      </main>
    </div>
  </div>;
}
function GroupForm({data,group}:{data:Data;group?:Data["groups"][number]}) {
  return <AdminForm action="group" label={group ? "그룹 저장" : "그룹 등록"}>{hidden("id",group?.id ?? "")}{titleInput("name","그룹 이름",group?.name)}
    <label>그룹 권한 복사<select name="copyFrom"><option value="">직접 지정</option>
      {data.groups.filter(item=>item.id!==group?.id).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <GrantsEditor key={JSON.stringify(group?.permissions)} menus={data.menus} values={group?.permissions}/>
  </AdminForm>;
}
function SettingsForm({data}:{data:Data}) {
  const settings=data.settings;
  const number=(key:keyof Settings,label:string,min:number,max:number)=><label>{label}<input type="number" name={key} defaultValue={Number(settings[key])} min={min} max={max} required/></label>;
  return <AdminForm action="settings">{titleInput("name","서비스 이름",settings.name)}
    <label>회원가입 정책<select name="signup" defaultValue={settings.signup}>{options(policies)}</select></label>
    <label>기본 권한 그룹<select name="default_group" defaultValue={settings.default_group ?? ""}><option value="">메뉴 관리의 신규 회원 기본값 사용</option>
      {data.groups.map(group=><option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
    {checkbox("auto_existing","새 업무 메뉴를 기존 회원에게 기본 부여",settings.auto_existing)}
    {checkbox("maintenance","점검 모드",settings.maintenance)}
    <label>점검 안내<input name="maintenance_message" defaultValue={settings.maintenance_message} maxLength={500} required/></label>
    {checkbox("ai_enabled","AI 서비스 활성화",settings.ai_enabled)}
    {number("ai_daily","회원 기본 일일 제한",0,100000)}{number("ai_global_daily","서비스 전체 일일 제한",0,1000000)}
    {number("ai_parallel","동시 처리 제한",1,8)}
  </AdminForm>;
}
function NoticeForm({data,item}:{data:Data;item?:Data["notices"][number]}) {
  return <AdminForm action="notice" label={item ? "공지 저장" : "공지 등록"}>{hidden("id",item?.id ?? "")}
    {titleInput("title","공지 제목",item?.title)}<label>유형<select name="kind" defaultValue={item?.kind ?? "general"}>{options(noticeKinds)}</select></label>
    <label>대상{memberPicker(data,"audience","전체 회원",item?.audience ?? undefined)}</label>
    <label>게시 시작 (한국 시간)<input type="datetime-local" name="starts" defaultValue={localDate(item?.starts_at ?? new Date())} required/></label>
    <label>게시 종료 (한국 시간)<input type="datetime-local" name="ends" defaultValue={localDate(item?.ends_at ?? null)}/></label>
    <label>공지 내용<textarea name="body" defaultValue={item?.body} maxLength={4000} required/></label>
    {checkbox("enabled","게시 활성",item?.enabled ?? true)}{checkbox("important","중요 공지",item?.important ?? false)}
  </AdminForm>;
}
