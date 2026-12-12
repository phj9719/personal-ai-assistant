import assert from "node:assert/strict";
import test from "node:test";
import {authTokenMaxAge,activeSession,loginCookies,rememberSeconds,sessionCookieHeader,sessionCookieIndex,sessionExpiry} from "../src/features/auth/session-policy.ts";

test("remembered JWTs have an absolute 30-day deadline and ordinary JWTs retain their max age",()=>{
  const now=Date.UTC(2026,11,12);
  const deadline=sessionExpiry("on",now)!;
  assert.equal(deadline,now/1000+rememberSeconds);
  assert.equal(sessionExpiry(null,now),undefined);
  assert.equal(sessionExpiry("true",now),undefined);
  assert.equal(authTokenMaxAge(undefined,now),rememberSeconds);
  assert.equal(authTokenMaxAge(deadline,now+86_400_000),rememberSeconds-86400);
  assert.equal(activeSession(deadline,deadline*1000-1),true);
  assert.equal(activeSession(deadline,deadline*1000),false);
});

test("canonical origins separate sessions, CSRF, callback and email across ports",()=>{
  const dev=loginCookies("http://localhost:3002");
  const prod=loginCookies("http://localhost:3001");
  const tls=loginCookies("https://onharu.example.invalid");
  assert.notEqual(dev.savedEmail.name,prod.savedEmail.name);
  for (const key of ["sessionToken","csrfToken","callbackUrl"] as const) {
    assert.notEqual(dev.cookies[key].name,prod.cookies[key].name);
    assert.equal(tls.cookies[key].options.httpOnly,true);
    assert.equal(tls.cookies[key].options.secure,true);
    assert.equal(tls.cookies[key].options.sameSite,"lax");
    assert.equal(Object.hasOwn(tls.cookies[key].options,"domain"),false);
  }
  assert.match(tls.cookies.csrfToken.name,/^__Host-/);
  assert.equal(tls.savedEmail.options.path,"/");
});

test("cookie reissue keeps ordinary sessions transient and preserves sign-out and cookie chunk semantics",()=>{
  const line="session=encrypted; Path=/; HttpOnly; SameSite=Lax; Secure; Expires=Sat, 12 Dec 2026 00:00:00 GMT; Max-Age=30";
  const ordinary="session=encrypted; Path=/; HttpOnly; SameSite=Lax; Secure";
  assert.equal(sessionCookieHeader(line,undefined),ordinary);
  const deadline=Date.UTC(2027,0,11)/1000;
  assert.equal(sessionCookieHeader(line,deadline),ordinary+"; Expires=Mon, 11 Jan 2027 00:00:00 GMT");
  const cleared="session=; Path=/; Max-Age=0";
  assert.equal(sessionCookieHeader(cleared,deadline),cleared);
  assert.equal(sessionCookieIndex("session.2","session"),2);
  assert.equal(sessionCookieIndex("session-other","session"),-1);
});
