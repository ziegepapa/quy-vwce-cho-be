import { useEffect, useRef, useState } from "react";
import { enrollmentRequest, enrollmentUuid, localEnrollmentEnabled, hostedFamilyRelease, familyReleaseMode, familyRestEndpoint } from "../lib/mu4SharedReader";
import type { AppLocale } from "../lib/locale";
import "../styles/mu3-members.css";

type Entry = { member_user_id: string; role: "member"; status: "invited" | "pending" | "active"; expires_at?: string | null };
const endpoint = familyRestEndpoint + "vault_memberships";
export default function LocalEnrollmentOwner({ownerId,token,locale}:{ownerId:string;token:string;locale:AppLocale}) {
  const de=locale==="de";
  const [configured,setConfigured]=useState(false);
  const [newReady,setNewReady]=useState(false),[newEmail,setNewEmail]=useState(""),[newPending,setNewPending]=useState(false);
  const [newError,setNewError]=useState(false);
  const automatic=familyReleaseMode&&(hostedFamilyRelease?configured:import.meta.env.VITE_FAMILY_EMAIL_AUTOSEND_ENABLED==="true");
  const [mailAccepted,setMailAccepted]=useState(false);
  const [entries,setEntries]=useState<Entry[]|null>(null);
  const [peer,setPeer]=useState("");
  const [email,setEmail]=useState("");
  const [personalLink,setPersonalLink]=useState<string|null>(null);
  const [actionError,setActionError]=useState<"rate"|"send"|"denied"|"action"|null>(null);
  const [assignedEmail,setAssignedEmail]=useState<string|null>(null);
  const [copied,setCopied]=useState(false);
  const [retryAt,setRetryAt]=useState(0);
  useEffect(()=>{if(!retryAt)return;const timer=setTimeout(()=>setRetryAt(0),Math.max(0,retryAt-Date.now()));return()=>clearTimeout(timer);},[retryAt]);
  const linkInput=useRef<HTMLInputElement>(null);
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
    setEntries(null);setConfiguredPeer(null);setAssignedEmail(null);setError(false);setConfirm(null);setConfigured(false);setNewReady(false);
    if(!localEnrollmentEnabled||!navigator.onLine)return;
    const params=new URLSearchParams({select:"member_user_id,role,status,expires_at",owner_user_id:"eq."+ownerId,status:"in.(invited,pending,active)",limit:"2"});
    const lookup=familyReleaseMode ? fetch(familyRestEndpoint+"rpc/vault_family_peer",{headers,cache:"no-store",signal:controller.signal}).then(async r=>{const value:unknown=await r.json();if(!r.ok||!enrollmentUuid(value)||value===ownerId)throw new Error("configured peer unavailable");return value;}) : Promise.resolve(null);
    const mailConfig=hostedFamilyRelease?fetch(mailEndpoint,{headers,cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])}).then(async r=>r.ok?await r.json():null).catch(()=>null):Promise.resolve(null);
    const recipient=familyReleaseMode?fetch(familyRestEndpoint+"rpc/vault_assigned_recipient_email",{headers,cache:"no-store",signal:controller.signal}).then(async r=>{const value:unknown=await r.json();if(!r.ok||typeof value!=="string"||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)||value.length>254)throw new Error("assigned recipient unavailable");return value;}):Promise.resolve(null);
    void Promise.all([fetch(endpoint+"?"+params,{headers,cache:"no-store",signal:controller.signal}),lookup,mailConfig,recipient]).then(async ([r,configured,mailReady,assigned])=>{
      const rows:unknown=await r.json();
      if(!r.ok||!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||!enrollmentUuid(row.member_user_id)||row.role!=="member"||!["invited","pending","active"].includes(row.status)))throw new Error("invalid member list");
      if(configured && (rows as Entry[]).some(row=>row.member_user_id!==configured))throw new Error("unexpected peer");
      if(!controller.signal.aborted){setEntries(rows as Entry[]);setConfiguredPeer(configured);setConfigured(mailReady?.configured===true);setNewReady(mailReady?.newAccount===true);setAssignedEmail(assigned);if(assigned)setEmail(assigned);}
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return()=>controller.abort();
  },[ownerId,token,reload]);
  async function mutate(action:"invite"|"revoke",id:string){
    if((action==="invite"&&retryAt>Date.now())||(action==="invite"&&personalLink&&entries?.[0]?.expires_at&&Date.parse(entries[0].expires_at)>Date.now())||!localEnrollmentEnabled||entries===null||lock.current||!navigator.onLine||!enrollmentUuid(id)||id===ownerId||(familyReleaseMode&&id!==configuredPeer))return;
    lock.current=true;setBusy(true);setActionError(null);setConfirm(null);setMailAccepted(false);
    try{
      if(action==="invite"){
        if(familyReleaseMode){
          const recipient=assignedEmail;
          if(!recipient||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)||recipient.length>254)throw new Error("invalid recipient");
          if(automatic){
            const response=await fetch(mailEndpoint,{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({email:recipient,locale}),cache:"no-store",signal:AbortSignal.timeout(25000)});
            if(response.status===403){setActionError("denied");return;}
            if(response.status===429){setActionError("rate");setRetryAt(Date.now()+10000);return;}
            if(response.status===503){setActionError("send");setConfigured(false);return;}
            const result:unknown=await response.json();
            if(!response.ok||!result||typeof result!=="object"||!("accepted" in result)||result.accepted!==true)throw new Error("mail acceptance unconfirmed");
            setMailAccepted(true);
          }else{
          const r=await fetch(familyRestEndpoint+"rpc/vault_email_invite",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({p_email:recipient}),cache:"no-store",signal:AbortSignal.timeout(12000)});
          if(r.status===403){setActionError("denied");return;}
          if(r.status===429){setActionError("rate");setRetryAt(Date.now()+10000);return;}
          const secret:unknown=await r.json();
          if(!r.ok||typeof secret!=="string"||! /^[0-9a-f]{64}$/.test(secret))throw new Error("invite denied");
          const link=new URL(import.meta.env.BASE_URL,window.location.origin);link.hash="family-invite="+secret;
          setPersonalLink(link.href);setCopied(false);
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
        setPersonalLink(null);
      }
      if(action==="invite"&&familyReleaseMode)setRetryAt(Date.now()+10000);
      setReload(n=>n+1);
    }catch{setActionError("action");setPersonalLink(null);setReload(n=>n+1);}
    finally{lock.current=false;setBusy(false);}
  }
  useEffect(()=>{
    if(!newReady)return;
    const c=new AbortController();
    void fetch(familyRestEndpoint+"rpc/vault_new_account_status",{headers,cache:"no-store",signal:c.signal}).then(async r=>{const v=await r.json();if(!c.signal.aborted&&r.ok&&typeof v?.pending==="boolean")setNewPending(v.pending);}).catch(()=>undefined);
    return()=>c.abort();
  },[newReady,ownerId,token,reload]);
  async function newAccount(cancel:boolean){
    if(!newReady||entries===null||entries.length||lock.current)return;
    lock.current=true;setBusy(true);setNewError(false);
    try{
      const response=await fetch(cancel?familyRestEndpoint+"rpc/vault_cancel_new_account":mailEndpoint,{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(cancel?{}:{email:newEmail.trim().toLowerCase(),locale,newAccount:true}),cache:"no-store",signal:AbortSignal.timeout(30000)});
      const value=await response.json();
      if(!response.ok||(cancel?value!==true:value?.accepted!==true))throw Error("not confirmed");
      setNewPending(!cancel);setReload(n=>n+1);
    }catch{setNewError(true);setReload(n=>n+1);}
    finally{lock.current=false;setBusy(false);}
  }
  async function copyLink(){
    if(!personalLink)return;
    try{await navigator.clipboard.writeText(personalLink);setCopied(true);}catch{linkInput.current?.focus();linkInput.current?.select();}
  }
  if(!localEnrollmentEnabled)return null;
  const entry=entries?.[0];
  const expired=entry?.status==="invited" && !!entry.expires_at && Date.parse(entry.expires_at)<=Date.now();
  const target=familyReleaseMode?configuredPeer:peer.trim();
  return <section className="mu3-panel family-sheet-content" aria-label={de?"Familienfreigabe":"Chia sẻ gia đình"}>
    <header><span className="mu3-kicker">{de?"Einladung per E-Mail":"Mời qua email"}</span><p>{de?"Das Mitglied erhält einen persönlichen Link und meldet sich mit dem bestätigten Konto an. Nur Lesezugriff.":"Thành viên nhận liên kết riêng và đăng nhập đúng tài khoản đã xác minh. Chỉ có quyền xem."}</p></header>
    {familyReleaseMode?<div className="mu3-person"><div><strong>{de?"Familienmitglied":"Thành viên gia đình"}</strong><small>{configuredPeer?(de?"Zugeordnetes Konto":"Tài khoản được chỉ định; chưa chắc đã có quyền xem"):(de?"Kontozuordnung wird geprüft":"Đang kiểm tra tài khoản liên kết")}</small></div><span className="mu3-status">{de?"Nur lesen":"Chỉ xem"}</span></div>:<><label htmlFor="family-own-id">{de?"Meine Konto-ID":"ID tài khoản của tôi"}</label><input id="family-own-id" value={ownerId} readOnly /></>}
    {error?<p role="alert">{de?"Mitgliedsstatus nicht verfügbar. Erneut laden.":"Không đọc được trạng thái thành viên. Hãy tải lại."}</p>:null}
    {actionError?<p role="alert">{actionError==="rate"?(de?"Bitte mindestens 10 Sekunden warten. Die bisherige Einladung bleibt gültig, sofern sie nicht abgelaufen ist.":"Vui lòng đợi ít nhất 10 giây. Lời mời trước đó chưa bị thay thế bởi lần thử này."):actionError==="denied"?(de?"Der Server hat die Einladung abgelehnt. Die Kontozuordnung muss geprüft werden.":"Máy chủ từ chối lời mời. Cần kiểm tra liên kết tài khoản."):actionError==="send"?(de?"Automatischer Versand nicht eingerichtet. Sie können einen persönlichen Link erstellen und teilen.":"Chưa cấu hình gửi tự động. Bạn có thể tạo và chia sẻ liên kết riêng."):(de?"Aktion nicht bestätigt. Status prüfen, bevor Sie erneut senden.":"Chưa xác nhận thao tác. Kiểm tra trạng thái trước khi gửi lại.")}</p>:null}
    {entries===null&&!error?<p role="status">{de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…"}</p>:null}
    {hostedFamilyRelease&&entries!==null&&!automatic&&entry?.status!=="active"?<p>{de?"Automatischer Versand nicht eingerichtet. Link direkt teilen.":"Chưa cấu hình gửi tự động. Có thể chia sẻ liên kết trực tiếp."}</p>:null}
    {entries!==null?<><form onSubmit={e=>{e.preventDefault();if(target){setMailAccepted(false);void mutate("invite",target);}}}>
      {familyReleaseMode&&entry?.status!=="active"?<><label htmlFor="family-email">{de?"E-Mail des Mitglieds":"Email người được mời"}</label><input id="family-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required value={email} readOnly disabled={busy}/></>:null}
      {!familyReleaseMode?<><label htmlFor="family-peer-id">{de?"Konto-ID des Mitglieds":"ID tài khoản thành viên"}</label><input id="family-peer-id" value={peer} onChange={e=>setPeer(e.target.value)} autoComplete="off" maxLength={36} disabled={busy}/></>:null}
      {(familyReleaseMode?entry?.status!=="active":true)?<button type="submit" className="mu3-primary" disabled={busy||newPending||retryAt>0||!enrollmentUuid(target)||target.toLowerCase()===ownerId||entry?.status==="active"||(!!personalLink&&!expired)||(familyReleaseMode&&!assignedEmail)}>{familyReleaseMode?(automatic?(de?(entry?"Einladung erneut senden":"Einladung senden"):(entry?"Gửi lại lời mời":"Gửi lời mời")):(de?(entry?"Neuen Einladungslink erstellen":"Einladungslink erstellen"):(entry?"Tạo liên kết mời mới":"Tạo liên kết mời"))):(de?"Einladung erstellen":"Tạo lời mời")}</button>:null}
    </form>
    {automatic&&mailAccepted&&entry?.status==="invited"&&!expired?<div className="mu3-confirm" role="status"><strong>{de?"Versand angenommen":"Hệ thống gửi mail đã tiếp nhận"}</strong><p>{de?"Die E-Mail wurde dem Versanddienst übergeben. Der Empfang im Postfach ist noch nicht bestätigt.":"Email đã được chuyển cho dịch vụ gửi. Chưa xác nhận thư đã đến hộp thư."}</p></div>:null}
    {personalLink&&entry?.status==="invited"&&!expired?<div className="mu3-confirm"><strong>{de?"Persönlicher Einladungslink":"Liên kết mời riêng"}</strong><p>{de?"Teilen Sie den Link nur mit dem eingeladenen Konto. Einmalig, 24 Stunden ab erster Einladung.":"Chỉ chia sẻ với tài khoản được mời. Dùng một lần, 24 giờ kể từ lần mời đầu tiên."}</p><input ref={linkInput} aria-label={de?"Einladungslink":"Liên kết mời"} readOnly value={personalLink}/><button type="button" className="mu3-primary" onClick={()=>void copyLink()}>{copied?(de?"Kopiert":"Đã sao chép"):(de?"Link kopieren":"Sao chép liên kết")}</button>{typeof navigator.share==="function"?<button type="button" onClick={()=>void navigator.share({url:personalLink}).catch(()=>undefined)}>{de?"Link teilen":"Chia sẻ liên kết"}</button>:null}</div>:null}
    {entries.map(item=><div key={item.member_user_id} className="mu3-confirm">{!familyReleaseMode?<p>{item.member_user_id}</p>:null}<strong>{item.status==="active"?(de?"Aktiv · Nur lesen":"Đang hoạt động · Chỉ xem"):expired?(de?"Einladung abgelaufen":"Lời mời hết hạn"):(de?"Zustimmung ausstehend":"Chờ chấp nhận")}</strong>
      {item.status!=="active"&&!expired?<p>{de?"Das Mitglied öffnet den persönlichen Link und meldet sich mit dem eigenen Konto an.":"Thành viên mở liên kết riêng và đăng nhập đúng tài khoản."}</p>:null}
      {item.status!=="active"&&item.expires_at&&Number.isFinite(Date.parse(item.expires_at))?<small>{de?"Gültig bis: ":"Hết hạn: "}{new Date(item.expires_at).toLocaleString(de?"de-DE":"vi-VN",{dateStyle:"short",timeStyle:"short"})}</small>:null}
      {confirm===item.member_user_id?<><p>{item.status==="active"?(de?"Bereits kopierte Daten können nicht entfernt werden.":"Không thể xóa dữ liệu đã sao chép."):(de?"Der Einladungslink wird ungültig.":"Liên kết mời sẽ mất hiệu lực.")}</p><button type="button" disabled={busy} onClick={()=>void mutate("revoke",item.member_user_id)}>{item.status==="active"?(de?"Widerruf bestätigen":"Xác nhận thu hồi"):(de?"Stornierung bestätigen":"Xác nhận hủy lời mời")}</button><button type="button" onClick={()=>setConfirm(null)}>{de?"Abbrechen":"Hủy"}</button></>:<button type="button" disabled={busy} onClick={()=>setConfirm(item.member_user_id)}>{item.status==="active"?(de?"Zugriff widerrufen":"Thu hồi quyền"):(de?"Einladung stornieren":"Hủy lời mời")}</button>}
    </div>)}</>:null}
    {newReady&&entries?.length===0?<div className="mu3-confirm"><strong>{de?"Neues Mitglied ohne Konto":"Mời thành viên chưa có tài khoản"}</strong>{newError?<p role="alert">{de?"Aktion nicht bestätigt. Bitte Status prüfen.":"Chưa xác nhận thao tác. Kiểm tra trạng thái."}</p>:null}{newPending?<><p>{de?"Einladung offen":"Đang chờ chấp nhận"}</p><button disabled={busy} onClick={()=>void newAccount(true)}>{de?"Einladung stornieren":"Hủy lời mời"}</button></>:<form onSubmit={e=>{e.preventDefault();void newAccount(false);}}><label htmlFor="new-account-email">{de?"Neue E-Mail":"Email tài khoản mới"}</label><input id="new-account-email" type="email" required maxLength={254} value={newEmail} onChange={e=>setNewEmail(e.target.value)}/><button className="mu3-primary" disabled={busy||!newEmail.trim()}>{de?"Einladung senden":"Gửi lời mời"}</button></form>}</div>:null}
    <button type="button" disabled={busy} onClick={()=>{setActionError(null);setReload(n=>n+1);}}>{de?"Erneut laden":"Tải lại"}</button>
  </section>;
}
