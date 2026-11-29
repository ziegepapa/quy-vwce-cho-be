import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "../lib/auth";
import { useLocale } from "../lib/locale";
import { familyReleaseMode, hostedFamilyRelease } from "../lib/familyReleaseConfig";
import type { MemberScope } from "../lib/mu4SharedReader";
import AuthPage from "../pages/Auth";
const FamilyAccessScreen=lazy(()=>import("./FamilyAccessScreen"));
const OWNER_BINDING = hostedFamilyRelease ? "vault-family-hosted-owner-binding-v1" : "mu4-local-owner-binding";
type Resolved = { token:string; scope:MemberScope };
export default function LocalSharingGate({ownerApp}:{ownerApp:ReactNode}) {
  const auth=useAuth(), {locale}=useLocale();
  const session=auth.session;
  const [result,setResult]=useState<Resolved|null>(null);
  const [attempt,setAttempt]=useState(0);
  const [logoutPending,setLogoutPending]=useState(false);
  const de=locale==="de";

  useEffect(()=>{
    if(!session||!auth.vaultReady||!auth.ready){setResult(null);return;}
    // A previously server-verified owner may keep the existing local vault
    // offline on this device. Never use this binding for a different account
    // or fall back to it on an online authorization failure.
    if(familyReleaseMode&&!navigator.onLine){
      let bound=false;
      try{bound=localStorage.getItem(OWNER_BINDING)===session.user.id;}catch{/* fail closed */}
      setResult({token:session.access_token,scope:{kind:bound?"owner":"locked"}});
      return;
    }
    const controller=new AbortController();
    const timeout=setTimeout(()=>{controller.abort();setResult({token:session.access_token,scope:{kind:"locked"}});},12000);
    setResult(null);
    void import("../lib/mu4SharedReader").then(reader=>reader.resolveMemberScope(session,controller.signal)).then(scope=>{
      if(controller.signal.aborted)return;
      if(scope.kind==="owner"){
        // The existing writable Dexie store is not multi-owner. Bind this
        // disposable browser origin to one owner; never clear another cache.
        try{const previous=localStorage.getItem(OWNER_BINDING);
          if(previous&&previous!==session.user.id)scope={kind:"locked"};
          else localStorage.setItem(OWNER_BINDING,session.user.id);
        }catch{scope={kind:"locked"};}
      }
      setResult({token:session.access_token,scope});
    }).catch(()=>{if(!controller.signal.aborted)setResult({token:session.access_token,scope:{kind:"locked"}});}).finally(()=>clearTimeout(timeout));
    return()=>{controller.abort();clearTimeout(timeout);};
  },[session,auth.ready,auth.vaultReady,attempt]);
  async function logout(){
    setLogoutPending(true);
    try{await auth.signOut();}finally{setLogoutPending(false);setResult(null);setAttempt(n=>n+1);}
  }
  if(!auth.ready)return <main className="app-layout" role="status">{de?"Anmeldung wird geprüft…":"Đang kiểm tra đăng nhập…"}</main>;
  if(!session||!auth.vaultReady)return <AuthPage/>;
  const resolved=result?.token===session.access_token?result.scope:null;
  if(!logoutPending&&resolved?.kind==="owner")return <>{ownerApp}</>;
  const refresh=()=>{setResult(null);setAttempt(n=>n+1);};
  const waiting=<main className="app-layout"><div className="app-shell"><p role="status">{de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…"}</p></div></main>;
  // Online-only presentation chunks are never needed to boot the owner vault
  // offline. A member without a network connection sees no shared data.
  if(!navigator.onLine && resolved?.kind!=="member")return <main className="app-layout"><div className="app-shell"><p role="status">{de?"Vault-Zugriff offline gesperrt.":"Quyền truy cập quỹ bị khóa khi ngoại tuyến."}</p><button type="button" onClick={refresh}>{de?"Erneut prüfen":"Kiểm tra lại"}</button><button type="button" disabled={logoutPending} onClick={()=>void logout()}>{de?"Abmelden":"Đăng xuất"}</button></div></main>;
  if(!resolved)return waiting;
  return <Suspense fallback={waiting}><FamilyAccessScreen key={session.user.id} session={session} resolved={resolved} locale={locale} logoutPending={logoutPending} logout={logout} onRefresh={refresh}/></Suspense>;
}
