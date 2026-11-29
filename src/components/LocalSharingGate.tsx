import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../lib/auth";
import { useLocale } from "../lib/locale";
import { familyReleaseMode, hostedFamilyRelease } from "../lib/familyReleaseConfig";
import type { MemberScope } from "../lib/mu4SharedReader";
import AuthPage from "../pages/Auth";
import "../styles/mu4-shared.css";
const SharedMemberVault = lazy(() => import("./SharedMemberVault"));
const OWNER_BINDING = hostedFamilyRelease ? "vault-family-hosted-owner-binding-v1" : "mu4-local-owner-binding";
type Resolved = { token:string; scope:MemberScope };
export default function LocalSharingGate({ownerApp}:{ownerApp:ReactNode}) {
  const auth=useAuth(), {locale}=useLocale();
  const session=auth.session;
  const [result,setResult]=useState<Resolved|null>(null);
  const [attempt,setAttempt]=useState(0);
  const [logoutPending,setLogoutPending]=useState(false);
  const de=locale==="de";
  const [accepting,setAccepting]=useState(false);
  const [acceptFailed,setAcceptFailed]=useState(false);
  const acceptLock=useRef(false);
  useEffect(()=>{setAcceptFailed(false);},[session?.user.id]);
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
  if(!auth.ready)return <main className="mu4-shell" role="status">{de?"Anmeldung wird geprüft…":"Đang kiểm tra đăng nhập…"}</main>;
  if(!session||!auth.vaultReady)return <AuthPage/>;
  const resolved=result?.token===session.access_token?result.scope:null;
  if(!logoutPending&&resolved?.kind==="owner")return <>{ownerApp}</>;
  if(!logoutPending&&resolved?.kind==="member")return <Suspense fallback={<main className="mu4-shell" role="status">{de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…"}</main>}><SharedMemberVault key={session.user.id+":"+resolved.ownerId} session={session} ownerId={resolved.ownerId} locale={locale} onLogout={logout}/></Suspense>;
  if(!logoutPending&&resolved?.kind==="invited")return <main className="mu4-shell"><section className="mu4-card" aria-label={de?"Familieneinladung":"Lời mời gia đình"}>
    <h1>{de?"Familieneinladung":"Lời mời gia đình"}</h1>
    <p>{de?"Nur Lesezugriff. Prüfen Sie die Konto-ID des Eigentümers vor der Annahme.":"Chỉ có quyền xem. Hãy đối chiếu ID tài khoản chủ quỹ trước khi chấp nhận."}</p>
    <small>{de?"Eigentümer-ID":"ID chủ quỹ"}</small><p>{resolved.ownerId}</p>
    {acceptFailed?<p role="alert">{de?"Annahme nicht bestätigt. Prüfen Sie die Einladung erneut.":"Chưa xác nhận được lời mời. Hãy kiểm tra lại."}</p>:null}
    <button type="button" disabled={accepting} onClick={async()=>{
      if(acceptLock.current)return;
      acceptLock.current=true;setAccepting(true);setAcceptFailed(false);
      try{const {enrollmentRequest}=await import("../lib/mu4SharedReader");await enrollmentRequest(session.access_token,"accept",resolved.ownerId,resolved.invitationId);setResult(null);setAttempt(n=>n+1);}
      catch{setAcceptFailed(true);}
      finally{acceptLock.current=false;setAccepting(false);}
    }}>{de?"Einladung annehmen":"Chấp nhận lời mời"}</button>
    <button type="button" disabled={accepting} onClick={()=>{setAcceptFailed(false);setAttempt(n=>n+1);}}>{de?"Erneut prüfen":"Kiểm tra lại"}</button>
    <button type="button" disabled={accepting} onClick={()=>void logout()}>{de?"Abmelden":"Đăng xuất"}</button>
  </section></main>;
  return <main className="mu4-shell"><section className="mu4-card" role="status"><h1>{de?"Vault-Zugriff":"Quyền truy cập quỹ"}</h1><p>{resolved?.kind==="locked"?(de?"Kein freigegebener Zugriff. Verwenden Sie ein separates Browserprofil für einen anderen Eigentümer.":"Không có quyền chia sẻ. Dùng hồ sơ trình duyệt riêng cho chủ quỹ khác."):(de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…")}</p>{familyReleaseMode&&resolved?.kind==="locked"?<><label htmlFor="family-waiting-id">{de?"Meine Konto-ID":"ID tài khoản của tôi"}</label><input id="family-waiting-id" value={session.user.id} readOnly/></>:null}<button type="button" disabled={logoutPending} onClick={()=>setAttempt(n=>n+1)}>{de?"Erneut prüfen":"Kiểm tra lại"}</button><button type="button" disabled={logoutPending} onClick={()=>void logout()}>{de?"Abmelden":"Đăng xuất"}</button></section></main>;
}
