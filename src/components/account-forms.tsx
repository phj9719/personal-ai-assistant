"use client";
import {useActionState} from "react";
import {signupAction,profileAction} from "@/services/registration-actions";
import {PasswordField} from "./password-field";
import {Button} from "./ui/button";

export function SignupForm() {
  const [notice,submit,busy]=useActionState(signupAction,"");
  return <form action={submit} className="settings">
    <label>이메일<input type="email" name="email" autoComplete="username" required maxLength={254}/></label>
    <label>이름<input name="name" autoComplete="name" required maxLength={80}/></label>
    <PasswordField label="비밀번호" name="password" autoComplete="new-password" minLength={8} maxLength={256} required/>
    <PasswordField label="비밀번호 확인" name="confirmation" autoComplete="new-password" required/>
    <p>문자와 숫자를 포함한 8자 이상의 비밀번호를 입력해 주세요.</p>
    <Button type="submit" disabled={busy}>가입 신청</Button>
    {notice && <p role="status">{notice}</p>}
  </form>;
}
function ProfileForm({action,name}:{action:"name"|"password"|"withdraw";name?:string}) {
  const [notice,submit,busy]=useActionState(profileAction,"");
  return <form className="panel settings" action={submit}>
    <input type="hidden" name="action" value={action}/>
    <h2>{{name:"이름 변경",password:"비밀번호 변경",withdraw:"회원 탈퇴"}[action]}</h2>
    {action==="name" && <label>이름<input name="name" defaultValue={name} maxLength={80} required/></label>}
    {action==="password" && <>
      <PasswordField label="현재 비밀번호" name="current" autoComplete="current-password" required/>
      <PasswordField label="새 비밀번호" name="password" autoComplete="new-password" minLength={8} maxLength={256} required/>
      <PasswordField label="새 비밀번호 확인" name="confirmation" autoComplete="new-password" required/>
    </>}
    {action==="withdraw" && <>
      <label>현재 비밀번호<input type="password" name="current" autoComplete="current-password" required/></label>
      <p>탈퇴 시 개인 업무 문서, 채팅과 기억, 개인 설정이 삭제되고 모든 세션이 종료됩니다. 기존 백업에는 보관 기간 동안 남을 수 있습니다.</p>
      <label>확인하려면 탈퇴 입력<input name="confirm" required pattern="탈퇴"/></label></>}
    <Button type="submit" disabled={busy}>{action==="withdraw" ? "탈퇴 확정" : "저장"}</Button>
    {notice && <p role="status">{notice}</p>}
  </form>;
}
export function ProfileForms({name,restricted}:{name:string;restricted:boolean}) {
  return <>{!restricted && <ProfileForm action="name" name={name}/>}
    <ProfileForm action="password"/>{!restricted && <ProfileForm action="withdraw"/>}</>;
}
