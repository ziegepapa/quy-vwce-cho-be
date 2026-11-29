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
  const acceptLock=useRef(false);
  useEffect(()=>{setAcceptFailed(false);},[session.user.id]);
  if(!logoutPending&&resolved.kind==="member")return <Suspense fallback={<main className="mu4-shell" role="status">{de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…"}</main>}><SharedMemberVault key={session.user.id+":"+resolved.ownerId} session={session} ownerId={resolved.ownerId} locale={locale} onLogout={logout}/></Suspense>;
  if(!logoutPending&&resolved?.kind==="invited")return <main className="mu4-shell"><section className="mu4-card" aria-label={de?"Familieneinladung":"Lời mời gia đình"}>
    <h1>{de?"Familieneinladung":"Lời mời gia đình"}</h1>
    <p>{de?"Nur Lesezugriff. Prüfen Sie die Konto-ID des Eigentümers vor der Annahme.":"Chỉ có quyền xem. Hãy đối chiếu ID tài khoản chủ quỹ trước khi chấp nhận."}</p>
    <small>{de?"Eigentümer-ID":"ID chủ quỹ"}</small><p>{resolved.ownerId}</p>
    {acceptFailed?<p role="alert">{de?"Annahme nicht bestätigt. Prüfen Sie die Einladung erneut.":"Chưa xác nhận được lời mời. Hãy kiểm tra lại."}</p>:null}
    <button type="button" disabled={accepting} onClick={async()=>{
      if(acceptLock.current)return;
      acceptLock.current=true;setAccepting(true);setAcceptFailed(false);
      try{const {enrollmentRequest}=await import("../lib/mu4SharedReader");await enrollmentRequest(session.access_token,"accept",resolved.ownerId,resolved.invitationId);onRefresh();}
      catch{setAcceptFailed(true);}
      finally{acceptLock.current=false;setAccepting(false);}
    }}>{de?"Einladung annehmen":"Chấp nhận lời mời"}</button>
    <button type="button" disabled={accepting} onClick={()=>{setAcceptFailed(false);onRefresh();}}>{de?"Erneut prüfen":"Kiểm tra lại"}</button>
    <button type="button" disabled={accepting} onClick={()=>void logout()}>{de?"Abmelden":"Đăng xuất"}</button>
  </section></main>;
  return <main className="mu4-shell"><section className="mu4-card" role="status"><h1>{de?"Vault-Zugriff":"Quyền truy cập quỹ"}</h1><p>{resolved?.kind==="locked"?(de?"Kein freigegebener Zugriff. Verwenden Sie ein separates Browserprofil für einen anderen Eigentümer.":"Không có quyền chia sẻ. Dùng hồ sơ trình duyệt riêng cho chủ quỹ khác."):(de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…")}</p>{familyReleaseMode&&resolved?.kind==="locked"?<><label htmlFor="family-waiting-id">{de?"Meine Konto-ID":"ID tài khoản của tôi"}</label><input id="family-waiting-id" value={session.user.id} readOnly/></>:null}<button type="button" disabled={logoutPending} onClick={()=>onRefresh()}>{de?"Erneut prüfen":"Kiểm tra lại"}</button><button type="button" disabled={logoutPending} onClick={()=>void logout()}>{de?"Abmelden":"Đăng xuất"}</button></section></main>;
}
