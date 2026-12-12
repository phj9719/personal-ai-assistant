"use server";

import {AuthError} from "next-auth";
import {cookies} from "next/headers";
import {redirect} from "next/navigation";
import {authEnabled,loginCookiePolicy,persistentSessionDeadline,signIn} from "@/auth";
import {sessionCookieIndex} from "@/features/auth/session-policy";
import {emailSchema} from "./passwords";

export async function login(data:FormData) {
  if (!authEnabled) redirect("/login");
  const email=emailSchema.safeParse(data.get("email"));
  if (!email.success) redirect("/login?error=1");
  const remember=data.get("remember");
  try {
    await signIn("credentials",{email:email.data,password:data.get("password"),remember,redirectTo:"/",redirect:false});
  } catch (error) {
    if (error instanceof AuthError) redirect("/login?error=1");
    throw error;
  }

  const jar=await cookies();
  const {sessionToken}=loginCookiePolicy.cookies;
  const session=jar.getAll().filter(cookie=>cookie.value && sessionCookieIndex(cookie.name,sessionToken.name)>=0)
    .sort((a,b)=>sessionCookieIndex(a.name,sessionToken.name)-sessionCookieIndex(b.name,sessionToken.name));
  if (!session.length) redirect("/login?error=1");
  const expires=await persistentSessionDeadline(session.map(cookie=>cookie.value).join(""));
  for (const cookie of session) {
    jar.set(cookie.name,cookie.value,{...sessionToken.options,...(expires!==undefined && {expires:new Date(expires*1000)})});
  }

  const saved=loginCookiePolicy.savedEmail;
  if (data.get("saveEmail")==="on") jar.set(saved.name,email.data,saved.options);
  else jar.set(saved.name,"",{...saved.options,maxAge:0});
  redirect("/");
}
