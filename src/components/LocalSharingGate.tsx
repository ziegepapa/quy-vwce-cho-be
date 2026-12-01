import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "../lib/auth";
import { useLocale } from "../lib/locale";
import { familyReleaseMode, hostedFamilyRelease } from "../lib/familyReleaseConfig";
import type { MemberScope } from "../lib/mu4SharedReader";
import AuthPage from "../pages/Auth";
import {readNewInvite,type NewInvite} from "../lib/familyInviteState";
const NewAccountInvite=lazy(()=>import("./NewAccountInvite"));
const FamilyAccessScreen=lazy(()=>import("./FamilyAccessScreen"));
const OWNER_BINDING = hostedFamilyRelease ? "vault-family-hosted-owner-binding-v1" : "mu4-local-owner-binding";
type Resolved = { token:string; scope:MemberScope };
export default function LocalSharingGate({ownerApp}:{ownerApp:ReactNode}) {
  const auth=useAuth(), {locale}=useLocale();
  const session=auth.session;
  const [result,setResult]=useState<Resolved|null>(null);
  const [attempt,setAttempt]=useState(0);
  const [newInvite,setNewInvite]=useState<NewInvite|null>(()=>familyReleaseMode?readNewInvite():null);
  const [logoutPending,setLogoutPending]=useState(false);
  const de=locale==="de";
  useEffect(()=>{
    if(!familyReleaseMode)return;
    const capture=()=>{
      const hash=window.location.hash;
      if(hash.startsWith("#family-new=")){setNewInvite(readNewInvite());window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search+"#/");return;}
      if(!hash.startsWith("#family-invite="))return;
      const secret=hash.slice(15);
      try{
        sessionStorage.removeItem("vwce-family-link");
        if(/^[0-9a-f]{64}$/.test(secret))sessionStorage.setItem("vwce-family-link",secret);
      }catch{/* fail closed */}
      window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search+"#/");
      window.dispatchEvent(new Event("vwce-family-link"));
    };
    capture();
    window.addEventListener("hashchange",capture);
    return()=>window.removeEventListener("hashchange",capture);
  },[]);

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
    const save=(scope:MemberScope)=>setResult({token:session.access_token,scope});
    const lock=()=>save({kind:"locked"});
    const timeout=setTimeout(()=>{controller.abort();lock();},12000);
    setResult(null);
    void import("../lib/mu4SharedReader").then(reader=>reader.resolveBoundMemberScope(session,controller.signal,OWNER_BINDING))
      .then(scope=>{if(!controller.signal.aborted)save(scope);})
      .catch(()=>{if(!controller.signal.aborted)lock();})
      .finally(()=>clearTimeout(timeout));
    return()=>{controller.abort();clearTimeout(timeout);};
  },[session,auth.ready,auth.vaultReady,attempt]);
  async function logout(){
    setLogoutPending(true);
    try{sessionStorage.removeItem("vwce-family-link");}catch{/* storage unavailable */}
    try{await auth.signOut();}finally{setLogoutPending(false);setResult(null);setAttempt(n=>n+1);}
  }
  const status=de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…";
  if(!auth.ready)return <main role="status">{status}</main>;
  if(newInvite&&(!session||auth.vaultReady))return navigator.onLine?<Suspense fallback={<main role="status">{status}</main>}><NewAccountInvite invite={newInvite} session={session} locale={locale} onDone={()=>{setNewInvite(null);setResult(null);setAttempt(n=>n+1);}}/></Suspense>:<main role="status">{de?"Offline":"Ngoại tuyến"}<button onClick={()=>setNewInvite(null)}>{de?"Schließen":"Đóng"}</button></main>;
  if(!session||!auth.vaultReady)return <AuthPage/>;
  const resolved=result?.token===session.access_token?result.scope:null;
  if(!logoutPending&&resolved?.kind==="owner")return <>{ownerApp}</>;
  const refresh=()=>setAttempt(n=>n+1);
  // The owner shell is already precached; never load online-only screens on an offline cold start.
  const waiting=<main className="app-layout"><p role="status">{status}</p></main>;
  if(!navigator.onLine && resolved?.kind!=="member")return <main className="app-layout"><p role="status">{de?"Offline":"Ngoại tuyến"}</p><button onClick={refresh}>{de?"Erneut prüfen":"Kiểm tra lại"}</button><button disabled={logoutPending} onClick={logout}>{de?"Abmelden":"Đăng xuất"}</button></main>;
  if(!resolved)return waiting;
  return <Suspense fallback={waiting}><FamilyAccessScreen key={session.user.id} session={session} resolved={resolved} locale={locale} logoutPending={logoutPending} logout={logout} onRefresh={refresh}/></Suspense>;
}
