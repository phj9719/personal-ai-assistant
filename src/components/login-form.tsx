"use client";

import {PasswordField} from "./password-field";
import {Button} from "@/components/ui/button";
import {login} from "@/services/login-actions";

export function LoginForm({email,emailCookie,secure,error}:{email:string;emailCookie:string;secure:boolean;error:boolean}) {
  return <form action={login}>
    <label htmlFor="login-email">이메일<input id="login-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
      defaultValue={email} maxLength={254} required/></label>
    <PasswordField label="비밀번호" name="password" autoComplete="current-password" maxLength={256} required/>
    <label><input type="checkbox" name="saveEmail" defaultChecked={!!email} onChange={event=>{
      if (!event.currentTarget.checked) document.cookie=emailCookie+"=; Path=/; Max-Age=0; SameSite=Lax"+(secure ? "; Secure" : "");
    }}/>아이디 저장</label>
    <label><input type="checkbox" name="remember"/>자동 로그인 (30일)</label>
    {error && <p role="alert">로그인 정보를 확인해 주세요. 가입 승인 대기, 비활성 또는 탈퇴 상태에서는 로그인할 수 없습니다.</p>}
    <Button type="submit">로그인</Button>
    <p className="muted">비밀번호를 저장하려면 브라우저나 휴대폰의 비밀번호 관리자를 사용하세요.</p>
  </form>;
}
