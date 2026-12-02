import {redirect} from "next/navigation";
import {authenticatedAccount,authEnabled} from "@/auth";
import {accountMenus} from "@/repositories/users";
import {screens} from "@/features/navigation";

export const dynamic="force-dynamic";
export default async function Home() {
  if (!authEnabled) redirect("/assistant");
  const user=await authenticatedAccount();
  if (!user) redirect("/login");
  if (user.must_change_password) redirect("/account");
  const menus=await accountMenus(user.id);
  redirect(menus.find(row=>Object.hasOwn(screens,row.code))?.path ?? "/settings");
}
