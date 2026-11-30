import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import type { AppLocale } from "../lib/locale";
import type { MemberScope } from "../lib/mu4SharedReader";
import { familyReleaseMode } from "../lib/familyReleaseConfig";
import "../styles/mu4-shared.css";
const SharedMemberVault=lazy(()=>import("./SharedMemberVault"));
export default function FamilyAccessScreen({session,resolved,locale,logoutPending,logout,onRefresh}:{session:Session;resolved:MemberScope;locale:AppLocale;logoutPending:boolean;logout:()=>Promise<void>;onRefresh:()=>void}){
  const de=locale==="de";
  const [accepting,setAccepting]=useState(false);
  const [acceptFailed,setAcceptFailed]=useState(false);
  const [linkSecret,setLinkSecret]=useState<string|null>(null);
  useEffect(()=>{if(!familyReleaseMode)return;const read=()=>{try{const value=sessionStorage.getItem("vwce-family-link");setLinkSecret(value&&/^[0-9a-f]{64}$/.test(value)?value:null);}catch{setLinkSecret(null);}};read();window.addEventListener("vwce-family-link",read);return()=>window.removeEventListener("vwce-family-link",read);},[]);
  const acceptLock=useRef(false);
  useEffect(()=>{setAcceptFailed(false);},[session.user.id]);
  if(!logoutPending&&resolved.kind==="member")return <Suspense fallback={<main className="mu4-shell" role="status">{de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…"}</main>}><SharedMemberVault key={session.user.id+":"+resolved.ownerId} session={session} ownerId={resolved.ownerId} locale={locale} onLogout={logout}/></Suspense>;
  if(!logoutPending&&resolved?.kind==="invited")return <main className="mu4-shell"><section className="mu4-card" aria-label={de?"Familieneinladung":"Lời mời gia đình"}>
    <h1>{de?"Familieneinladung":"Lời mời gia đình"}</h1>
    <p>{de?"Sie erhalten nur Lesezugriff auf den freigegebenen Vault.":"Bạn chỉ có quyền xem quỹ được chia sẻ."}</p>
    {!familyReleaseMode?<><small>{de?"Eigentümer-ID":"ID chủ quỹ"}</small><p>{resolved.ownerId}</p></>:null}
    {familyReleaseMode&&!linkSecret?<p role="status">{de?"Öffnen Sie den persönlichen Einladungslink in Ihrer E-Mail.":"Hãy mở liên kết mời riêng trong email của bạn."}</p>:null}
    {acceptFailed?<p role="alert">{de?"Annahme nicht bestätigt. Prüfen Sie die Einladung erneut.":"Chưa xác nhận được lời mời. Hãy kiểm tra lại."}</p>:null}
    <button type="button" disabled={accepting||(familyReleaseMode&&!linkSecret)} onClick={async()=>{
      if(acceptLock.current)return;
      acceptLock.current=true;setAccepting(true);setAcceptFailed(false);
      try{const {enrollmentRequest,acceptFamilyEmailLink}=await import("../lib/mu4SharedReader");if(familyReleaseMode){if(!linkSecret)throw new Error("link required");await acceptFamilyEmailLink(session.access_token,resolved.ownerId,linkSecret);try{sessionStorage.removeItem("vwce-family-link");}catch{/* storage unavailable */}setLinkSecret(null);}else await enrollmentRequest(session.access_token,"accept",resolved.ownerId,resolved.invitationId);onRefresh();}
      catch{setAcceptFailed(true);}
      finally{acceptLock.current=false;setAccepting(false);}
    }}>{de?"Einladung annehmen":"Chấp nhận lời mời"}</button>
    <button type="button" disabled={accepting} onClick={()=>{setAcceptFailed(false);onRefresh();}}>{de?"Erneut prüfen":"Kiểm tra lại"}</button>
    <button type="button" disabled={accepting} onClick={()=>void logout()}>{de?"Abmelden":"Đăng xuất"}</button>
  </section></main>;
  return <main className="mu4-shell"><section className="mu4-card" role="status"><h1>{de?"Vault-Zugriff":"Quyền truy cập quỹ"}</h1><p>{resolved?.kind==="locked"?(de?"Kein freigegebener Zugriff. Melden Sie sich mit dem eingeladenen Konto an und öffnen Sie den persönlichen Link.":"Chưa có quyền truy cập. Đăng nhập đúng tài khoản được mời và mở liên kết riêng."):(de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…")}</p><button type="button" disabled={logoutPending} onClick={()=>onRefresh()}>{de?"Erneut prüfen":"Kiểm tra lại"}</button><button type="button" disabled={logoutPending} onClick={()=>void logout()}>{de?"Abmelden":"Đăng xuất"}</button></section></main>;
}
