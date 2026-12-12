import {accountMenus,activeNotices,serviceSettings} from "@/repositories/users";
import {financeTabs} from "@/features/access/policy";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {cookies} from "next/headers";
import {LoginForm} from "@/components/login-form";
import { authenticatedAccount, authEnabled, loginCookiePolicy, signOut } from "@/auth";
import { WorkspaceStorage } from "@/components/workspace-data";
import { Workspace } from "@/components/workspace";
import { screens } from "@/features/navigation";
import {validDate} from "@/features/utilities/model";
import { seoulNow } from "@/features/baseball/model";
import { seoulDate } from "@/features/modules";
import { Button } from "@/components/ui/button";

export default async function Screen({params, searchParams}: {params:Promise<{screen:string}>,searchParams:Promise<{error?:string;game?:string;tab?:string;day?:string}>}) {
  const {screen} = await params;
  if (screen === "login") {
    if (authEnabled && await authenticatedAccount()) redirect("/");
    const {error} = await searchParams;
    const saved=loginCookiePolicy.savedEmail;
    const email=authEnabled ? (await cookies()).get(saved.name)?.value ?? "" : "";
    const settings=authEnabled ? await serviceSettings() : undefined;
    return <main className="login"><section className="panel">
      <h1>{settings?.name ?? "온하루"} 로그인</h1>
      {authEnabled ? <LoginForm email={email} emailCookie={saved.name} secure={saved.options.secure} error={!!error}/> : <><p>가상 데이터 체험은 계정 없이 사용할 수 있습니다.</p><Button asChild><Link href="/assistant">체험 시작</Link></Button></>}
      {settings && <Link href="/register">회원가입</Link>}
    </section></main>;
  }
  if (!Object.hasOwn(screens,screen)) notFound();
  const account=authEnabled ? await authenticatedAccount() : undefined;
  if (authEnabled && !account) redirect("/login");
  if (account?.must_change_password) redirect("/account");
  const settings=account ? await serviceSettings() : undefined;
  if (settings?.maintenance) return <main className="page"><h1>서비스 점검</h1><p>{settings.maintenance_message}</p>
    <Link href="/account">내 계정</Link>{account?.role==="admin" && <Link href="/admin">관리자 화면</Link>}</main>;
  const menus=account ? await accountMenus(account.id) : undefined;
  const codes=new Set(menus?.map(row=>row.code));
  const accessDenied=()=> <main className="page"><h1>이 업무에 접근할 권한이 없습니다</h1>
    <Link href="/account">내 계정</Link>{menus?.filter(row=>!row.parent).map(row=><p key={row.code}><Link href={row.path}>{row.name}</Link></p>)}
    {account?.role==="admin" && <Link href="/admin">관리자 화면</Link>}</main>;
  if (menus && screen!=="settings" && !codes.has(screen)) return accessDenied();
  const logout = authEnabled ? <form action={async () => {
    "use server";
    await signOut({redirectTo:"/login"});
  }}><Button variant="outline">로그아웃</Button></form> : null;
  const {game,tab,day} = ["baseball","finance","life"].includes(screen) ? await searchParams : {};
  const index=tab ? financeTabs.findIndex(value=>value===tab) : 0;
  if (screen==="finance" && menus && (index<0 || !codes.has(financeTabs[index]))) return accessDenied();
  const notices=account ? await activeNotices(account.id) : undefined;
  return <WorkspaceStorage key={account?.id ?? "demo"} remote={authEnabled} owner={account?.id}><Workspace initialLifeDay={typeof day==="string" && validDate(day) ? day : undefined} initialFinanceTab={Math.max(0,index)} menus={menus} serviceName={settings?.name} admin={account?.role==="admin"} notices={notices} initialGame={game} initialNow={seoulNow(new Date())} demo={!authEnabled} screen={screen as keyof typeof screens} logout={logout} today={seoulDate()} /></WorkspaceStorage>;
}
