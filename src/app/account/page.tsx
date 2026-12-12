import Link from "next/link";
import {redirect} from "next/navigation";
import {authenticatedAccount,signOut} from "@/auth";
import {ProfileForms} from "@/components/account-forms";
import {Button} from "@/components/ui/button";

export const dynamic="force-dynamic";
export default async function AccountPage() {
  const account=await authenticatedAccount();
  if (!account) redirect("/login");
  return <main className="page account-page"><h1>내 계정</h1>
    <section className="panel"><p>{account.name} · {account.email}</p>
      {account.must_change_password ? <p>서비스를 이용하려면 초기 비밀번호를 변경해 주세요.</p> : <Link href="/">온하루로 이동</Link>}
      <form action={async ()=>{"use server";await signOut({redirectTo:"/login"});}}><Button type="submit" variant="outline">로그아웃</Button></form>
    </section>
    <ProfileForms name={account.name} restricted={account.must_change_password}/>
  </main>;
}
