import { useEffect, useRef, useState } from "react";
import { enrollmentRequest, enrollmentUuid, localEnrollmentEnabled, hostedFamilyRelease, familyReleaseMode, familyRestEndpoint } from "../lib/mu4SharedReader";
import type { AppLocale } from "../lib/locale";
import "../styles/mu3-members.css";

type Entry = { member_user_id: string; role: "member"; status: "invited" | "pending" | "active"; expires_at?: string | null };
const endpoint = familyRestEndpoint + "vault_memberships";
export default function LocalEnrollmentOwner({ownerId,token,locale}:{ownerId:string;token:string;locale:AppLocale}) {
  const de=locale==="de";
  const [configured,setConfigured]=useState(false);
  const automatic=familyReleaseMode&&(hostedFamilyRelease?configured:import.meta.env.VITE_FAMILY_EMAIL_AUTOSEND_ENABLED==="true");
  const [mailAccepted,setMailAccepted]=useState(false);
  const [entries,setEntries]=useState<Entry[]|null>(null);
  const [peer,setPeer]=useState("");
  const [email,setEmail]=useState("");
  const [mailDraft,setMailDraft]=useState<{email:string;link:string}|null>(null);
  const [configuredPeer,setConfiguredPeer]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [confirm,setConfirm]=useState<string|null>(null);
  const [reload,setReload]=useState(0);
  const lock=useRef(false);
  const headers={apikey:import.meta.env.VITE_SUPABASE_ANON_KEY as string,Authorization:"Bearer "+token};
  const mailEndpoint=new URL("/functions/v1/family-invite-mail",familyRestEndpoint);
  useEffect(()=>{
    const controller=new AbortController();
    setEntries(null);setConfiguredPeer(null);setError(false);setConfirm(null);setConfigured(false);
    if(!localEnrollmentEnabled||!navigator.onLine)return;
    const params=new URLSearchParams({select:"member_user_id,role,status,expires_at",owner_user_id:"eq."+ownerId,status:"in.(invited,pending,active)",limit:"2"});
    const lookup=familyReleaseMode ? fetch(familyRestEndpoint+"rpc/vault_family_peer",{headers,cache:"no-store",signal:controller.signal}).then(async r=>{const value:unknown=await r.json();if(!r.ok||!enrollmentUuid(value)||value===ownerId)throw new Error("configured peer unavailable");return value;}) : Promise.resolve(null);
    const mailConfig=hostedFamilyRelease?fetch(mailEndpoint,{headers,cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])}).then(async r=>r.ok&&(await r.json()).configured===true).catch(()=>false):Promise.resolve(false);
    void Promise.all([fetch(endpoint+"?"+params,{headers,cache:"no-store",signal:controller.signal}),lookup,mailConfig]).then(async ([r,configured,mailReady])=>{
      const rows:unknown=await r.json();
      if(!r.ok||!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||!enrollmentUuid(row.member_user_id)||row.role!=="member"||!["invited","pending","active"].includes(row.status)))throw new Error("invalid member list");
      if(configured && (rows as Entry[]).some(row=>row.member_user_id!==configured))throw new Error("unexpected peer");
      if(!controller.signal.aborted){setEntries(rows as Entry[]);setConfiguredPeer(configured);setConfigured(mailReady);}
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return()=>controller.abort();
  },[ownerId,token,reload]);
  async function mutate(action:"invite"|"revoke",id:string){
    if(!localEnrollmentEnabled||entries===null||lock.current||!navigator.onLine||!enrollmentUuid(id)||id===ownerId||(familyReleaseMode&&id!==configuredPeer))return;
    lock.current=true;setBusy(true);setError(false);setConfirm(null);setMailAccepted(false);
    try{
      if(action==="invite"){
        if(familyReleaseMode){
          const recipient=email.trim().toLowerCase();
          if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)||recipient.length>254)throw new Error("invalid recipient");
          if(automatic){
            const response=await fetch(mailEndpoint,{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({email:recipient,locale}),cache:"no-store",signal:AbortSignal.timeout(25000)});
            const result:unknown=await response.json();
            if(!response.ok||!result||typeof result!=="object"||!("accepted" in result)||result.accepted!==true)throw new Error("mail acceptance unconfirmed");
            setMailAccepted(true);
          }else{
          const r=await fetch(familyRestEndpoint+"rpc/vault_email_invite",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({p_email:recipient}),cache:"no-store",signal:AbortSignal.timeout(12000)});
          const secret:unknown=await r.json();
          if(!r.ok||typeof secret!=="string"||! /^[0-9a-f]{64}$/.test(secret))throw new Error("invite denied");
          const link=new URL(import.meta.env.BASE_URL,window.location.origin);link.hash="family-invite="+secret;
          setMailDraft({email:recipient,link:link.href});
          }
        }else{await enrollmentRequest(token,"invite",id);setPeer("");}
      }
      else{
        const expected=entries.find(entry=>entry.member_user_id===id)?.status;
        if(!expected)throw new Error("membership state unknown");
        const params=new URLSearchParams({owner_user_id:"eq."+ownerId,member_user_id:"eq."+id,status:"eq."+expected});
        const r=await fetch(endpoint+"?"+params,{method:"PATCH",headers:{...headers,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({status:"revoked"}),cache:"no-store",signal:AbortSignal.timeout(12000)});
        const rows=await r.json();
        if(!r.ok||!Array.isArray(rows)||rows.length!==1||rows[0].status!=="revoked"||rows[0].member_user_id!==id)throw new Error("revoke not confirmed");
        setMailDraft(null);
      }
      setReload(n=>n+1);
    }catch{setError(true);setEntries(null);}
    finally{lock.current=false;setBusy(false);}
  }
  if(!localEnrollmentEnabled)return null;
  const entry=entries?.[0];
  const expired=entry?.status==="invited" && !!entry.expires_at && Date.parse(entry.expires_at)<=Date.now();
  const target=familyReleaseMode?configuredPeer:peer.trim();
  return <section className="mu3-panel family-sheet-content" aria-label={de?"Familienfreigabe":"Chia sẻ gia đình"}>
    <header><span className="mu3-kicker">{de?"Einladung per E-Mail":"Mời qua email"}</span><p>{de?"Das Mitglied erhält einen persönlichen Link und meldet sich mit dem bestätigten Konto an. Nur Lesezugriff.":"Thành viên nhận liên kết riêng và đăng nhập đúng tài khoản đã xác minh. Chỉ có quyền xem."}</p></header>
    {familyReleaseMode?<div className="mu3-person"><div><strong>{de?"Familienmitglied":"Thành viên gia đình"}</strong><small>{configuredPeer?(de?"Bestätigtes, zugeordnetes Konto":"Tài khoản đã xác minh và liên kết"):(de?"Kontozuordnung wird geprüft":"Đang kiểm tra tài khoản liên kết")}</small></div><span className="mu3-status">{de?"Nur lesen":"Chỉ xem"}</span></div>:<><label htmlFor="family-own-id">{de?"Meine Konto-ID":"ID tài khoản của tôi"}</label><input id="family-own-id" value={ownerId} readOnly /></>}
    {error?<p role="alert">{automatic?(de?"Versand oder Aktion nicht bestätigt. Erneut laden; ein neuer Versand ersetzt einen früheren Link.":"Chưa xác nhận gửi mail hoặc thao tác. Tải lại; lần gửi mới thay thế liên kết cũ."):(de?"Aktion nicht bestätigt. Prüfen Sie die E-Mail des verknüpften Kontos und laden Sie erneut.":"Chưa xác nhận thao tác. Kiểm tra email đúng tài khoản liên kết và tải lại.")}</p>:null}
    {entries===null&&!error?<p role="status">{de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…"}</p>:null}
    {hostedFamilyRelease&&entries!==null&&!automatic&&entry?.status!=="active"?<p>{de?"Automatischer Versand noch nicht eingerichtet.":"Chưa cấu hình gửi email tự động."}</p>:null}
    {entries!==null?<><form onSubmit={e=>{e.preventDefault();if(target){setMailDraft(null);setMailAccepted(false);void mutate("invite",target);}}}>
      {familyReleaseMode&&entry?.status!=="active"?<><label htmlFor="family-email">{de?"E-Mail des Mitglieds":"Email người được mời"}</label><input id="family-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required value={email} onChange={e=>{setEmail(e.target.value);setMailDraft(null);setMailAccepted(false);}} disabled={busy}/></>:null}
      {!familyReleaseMode?<><label htmlFor="family-peer-id">{de?"Konto-ID des Mitglieds":"ID tài khoản thành viên"}</label><input id="family-peer-id" value={peer} onChange={e=>setPeer(e.target.value)} autoComplete="off" maxLength={36} disabled={busy}/></>:null}
      {(familyReleaseMode?entry?.status!=="active":true)?<button type="submit" className="mu3-primary" disabled={busy||!enrollmentUuid(target)||target.toLowerCase()===ownerId||entry?.status==="active"||(familyReleaseMode&&!email.trim())}>{familyReleaseMode?(automatic?(de?(entry?"Einladung erneut senden":"Einladung senden"):(entry?"Gửi lại lời mời":"Gửi lời mời")):(de?(entry?"Neuen Einladungslink erstellen":"Einladungslink erstellen"):(entry?"Tạo liên kết mời mới":"Tạo liên kết mời"))):(de?"Einladung erstellen":"Tạo lời mời")}</button>:null}
    </form>
    {automatic&&mailAccepted&&entry?.status==="invited"&&!expired?<div className="mu3-confirm" role="status"><strong>{de?"Versand angenommen":"Hệ thống gửi mail đã tiếp nhận"}</strong><p>{de?"Die E-Mail wurde dem Versanddienst übergeben. Der Empfang im Postfach ist noch nicht bestätigt.":"Email đã được chuyển cho dịch vụ gửi. Chưa xác nhận thư đã đến hộp thư."}</p></div>:null}
    {mailDraft&&entry?.status==="invited"&&!expired?<div className="mu3-confirm"><strong>{de?"E-Mail bereit":"Email đã soạn sẵn"}</strong><p>{de?"Öffnen Sie Mail und tippen Sie auf Senden. Der Link wird nicht automatisch verschickt.":"Mở Mail và bấm Gửi. App không tự gửi email."}</p><a className="mu3-primary family-mail" href={"mailto:"+encodeURIComponent(mailDraft.email)+"?subject="+encodeURIComponent("VWCE Vault – "+(de?"Familieneinladung":"Lời mời gia đình"))+"&body="+encodeURIComponent((de?"Ich lade dich ein, unseren Vault anzusehen. Melde dich mit deinem bestätigten Konto an. Der Link ist persönlich und zeitlich begrenzt.":"Mời bạn xem quỹ gia đình. Đăng nhập bằng tài khoản đã xác minh. Liên kết riêng có thời hạn.")+"\n\n"+mailDraft.link)}>{de?"Mail öffnen":"Mở Mail để gửi"}</a></div>:null}
    {entries.map(item=><div key={item.member_user_id} className="mu3-confirm">{!familyReleaseMode?<p>{item.member_user_id}</p>:null}<strong>{item.status==="active"?(de?"Aktiv · Nur lesen":"Đang hoạt động · Chỉ xem"):expired?(de?"Einladung abgelaufen":"Lời mời hết hạn"):(de?"Zustimmung ausstehend":"Chờ chấp nhận")}</strong>
      {item.status!=="active"&&!expired?<p>{de?"Das Mitglied öffnet den persönlichen Link aus der E-Mail und meldet sich mit dem eigenen Konto an.":"Thành viên mở liên kết trong email và đăng nhập đúng tài khoản."}</p>:null}
      {item.status!=="active"&&item.expires_at&&Number.isFinite(Date.parse(item.expires_at))?<small>{de?"Gültig bis: ":"Hết hạn: "}{new Date(item.expires_at).toLocaleString(de?"de-DE":"vi-VN",{dateStyle:"short",timeStyle:"short"})}</small>:null}
      {confirm===item.member_user_id?<><p>{item.status==="active"?(de?"Bereits kopierte Daten können nicht entfernt werden.":"Không thể xóa dữ liệu đã sao chép."):(de?"Der Einladungslink wird ungültig.":"Liên kết mời sẽ mất hiệu lực.")}</p><button type="button" disabled={busy} onClick={()=>void mutate("revoke",item.member_user_id)}>{item.status==="active"?(de?"Widerruf bestätigen":"Xác nhận thu hồi"):(de?"Stornierung bestätigen":"Xác nhận hủy lời mời")}</button><button type="button" onClick={()=>setConfirm(null)}>{de?"Abbrechen":"Hủy"}</button></>:<button type="button" disabled={busy} onClick={()=>setConfirm(item.member_user_id)}>{item.status==="active"?(de?"Zugriff widerrufen":"Thu hồi quyền"):(de?"Einladung stornieren":"Hủy lời mời")}</button>}
    </div>)}</>:null}
    <button type="button" disabled={busy} onClick={()=>setReload(n=>n+1)}>{de?"Erneut laden":"Tải lại"}</button>
  </section>;
}
