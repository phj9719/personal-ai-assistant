import Link from "next/link";
import {redirect} from "next/navigation";
import {authEnabled} from "@/auth";
import {serviceSettings} from "@/repositories/users";
import {SignupForm} from "@/components/account-forms";

export const dynamic="force-dynamic";
export default async function RegisterPage() {
  if (!authEnabled) redirect("/login");
  const settings=await serviceSettings();
  return <main className="login"><section className="panel">
    <h1>{settings.name} 회원가입</h1>
    {settings.signup==="closed" ? <p>현재 회원가입이 차단되어 있습니다.</p> : <SignupForm/>}
    <Link href="/login">로그인으로 이동</Link>
  </section></main>;
}
