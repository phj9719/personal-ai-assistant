"use server";
import {authenticatedAccount,authEnabled,signOut} from "@/auth";
import {AccountError,changeProfile,register} from "./accounts";

export async function signupAction(_state:string,data:FormData) {
  if (!authEnabled) return "이 환경에서는 계정을 만들 수 없습니다.";
  try {
    const status=await register(Object.fromEntries(data));
    return status==="pending" ? "가입 신청을 받았습니다. 새 계정은 관리자 승인 후 로그인할 수 있습니다." : "요청을 처리했습니다. 로그인 화면에서 확인해 주세요.";
  } catch(error) {
    return error instanceof AccountError ? error.message : "회원가입을 처리하지 못했습니다.";
  }
}
export async function profileAction(_state:string,data:FormData) {
  const user=await authenticatedAccount();
  if (!user) return "다시 로그인해 주세요.";
  let logout=false;
  try {logout=await changeProfile(user,Object.fromEntries(data));}
  catch(error) {return error instanceof AccountError ? error.message : "계정을 변경하지 못했습니다.";}
  if (logout) await signOut({redirectTo:"/login"});
  return "저장했습니다.";
}
