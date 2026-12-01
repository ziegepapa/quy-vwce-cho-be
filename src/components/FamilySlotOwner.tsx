import { useEffect, useRef, useState } from "react";
import { enrollmentUuid, familyRestEndpoint } from "../lib/mu4SharedReader";
import type { AppLocale } from "../lib/locale";
import "../styles/mu3-members.css";

type Slot = { memberId:string|null; email:string|null; status:"invited"|"pending"|"active"|null; expiresAt:string|null };
type Failure = "load"|"denied"|"rate"|"action";
function validSlot(value:unknown):value is Slot {
 if(!value||typeof value!=="object")return false;
 const s=value as Slot;
 return s.memberId===null?s.email===null&&s.status===null&&s.expiresAt===null:
 enrollmentUuid(s.memberId)&&typeof s.email==="string"&&s.email.length<=254&&
 [null,"invited","pending","active"].includes(s.status)&&(s.expiresAt===null||typeof s.expiresAt==="string");
}
export default function FamilySlotOwner({ownerId,token,locale}:{ownerId:string;token:string;locale:AppLocale}){
 const de=locale==="de";
 const [slot,setSlot]=useState<Slot|null>(null),[email,setEmail]=useState("");
 const [link,setLink]=useState(""),[copied,setCopied]=useState(false);
 const [busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false);
 const [failure,setFailure]=useState<Failure|null>(null),[retry,setRetry]=useState(0),[reload,setReload]=useState(0);
 const lock=useRef(false),linkInput=useRef<HTMLInputElement>(null);
 const headers={apikey:import.meta.env.VITE_SUPABASE_ANON_KEY as string,Authorization:"Bearer "+token};
 useEffect(()=>{
  const c=new AbortController();
  setSlot(null);setConfirm(false);
  void fetch(familyRestEndpoint+"rpc/vault_family_slot",{headers,cache:"no-store",signal:AbortSignal.any([c.signal,AbortSignal.timeout(12000)])}).then(async r=>{
   const value:unknown=await r.json();
   if(!r.ok||!validSlot(value)||value.memberId===ownerId)throw Error("slot unavailable");
   if(!c.signal.aborted){setSlot(value);setEmail(value.email??"");if(!value.memberId)setLink("");}
  }).catch(()=>{if(!c.signal.aborted)setFailure("load");});
  return()=>c.abort();
 },[ownerId,token,reload]);
 useEffect(()=>{if(!retry)return;const t=setTimeout(()=>setRetry(0),Math.max(0,retry-Date.now()));return()=>clearTimeout(t);},[retry]);
 async function mutate(remove:boolean){
  if(!slot||lock.current||!navigator.onLine||(remove?!slot.memberId:slot.status==="active"||retry>Date.now()||!email.trim()))return;
  lock.current=true;setBusy(true);setFailure(null);
  try{
   const r=await fetch(familyRestEndpoint+"rpc/"+(remove?"vault_remove_family_member":"vault_email_invite"),{
    method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(remove?{p_member:slot.memberId}:{p_email:email.trim().toLowerCase()}),
    cache:"no-store",signal:AbortSignal.timeout(12000)
   });
   if(r.status===429){setFailure("rate");setRetry(Date.now()+10000);return;}
   if(r.status===403){setFailure("denied");return;}
   const value:unknown=await r.json();
   if(!r.ok||(remove?value!==true:typeof value!=="string"||! /^[0-9a-f]{64}$/.test(value)))throw Error("action unconfirmed");
   if(remove){setEmail("");setLink("");setCopied(false);setConfirm(false);setRetry(0);}
   else{const url=new URL(import.meta.env.BASE_URL,location.origin);url.hash="family-invite="+value;setLink(url.href);setCopied(false);setRetry(Date.now()+10000);}
   setReload(n=>n+1);
  }catch{setFailure("action");setLink("");setReload(n=>n+1);}
  finally{lock.current=false;setBusy(false);}
 }
 async function copy(){try{await navigator.clipboard.writeText(link);setCopied(true);}catch{linkInput.current?.focus();linkInput.current?.select();}}
 const assigned=!!slot?.memberId,active=slot?.status==="active";
 const expired=slot?.status==="invited"&&(!slot.expiresAt||Date.parse(slot.expiresAt)<=Date.now());
 return <section className="mu3-panel family-sheet-content" aria-label={de?"Familienfreigabe":"Chia sẻ gia đình"}>
  <header><span className="mu3-kicker">{de?"Persönlicher Einladungslink":"Liên kết mời riêng"}</span><p>{de?"Ein bestehendes, bestätigtes Konto kann nach Zustimmung nur lesen.":"Tài khoản đã xác minh chỉ được xem sau khi chấp nhận lời mời."}</p></header>
  {failure?<p role="alert">{failure==="rate"?(de?"Bitte mindestens 10 Sekunden warten.":"Vui lòng đợi ít nhất 10 giây."):failure==="denied"?(de?"Aktion abgelehnt. Prüfe das bestätigte Konto und den aktuellen Status.":"Thao tác bị từ chối. Kiểm tra tài khoản đã xác minh và trạng thái hiện tại."):(de?"Aktion oder Status nicht bestätigt. Bitte erneut laden.":"Chưa xác nhận được thao tác hoặc trạng thái. Hãy tải lại.")}</p>:null}
  {!slot&&!failure?<p role="status">{de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…"}</p>:null}
  {slot?<><div className="mu3-person"><div><strong>{de?"Familienmitglied":"Thành viên gia đình"}</strong><small>{assigned?slot.email:(de?"Kein Mitglied":"Chưa có thành viên")}</small></div>{assigned?<span className="mu3-status">{de?"Nur lesen":"Chỉ xem"}</span>:null}</div>
   {assigned?<div className="mu3-confirm"><strong>{active?(de?"Aktiv · Nur lesen":"Đang hoạt động · Chỉ xem"):expired?(de?"Einladung abgelaufen":"Lời mời hết hạn"):slot.status?(de?"Zustimmung ausstehend":"Chờ chấp nhận"):(de?"Zugeordnetes Konto":"Tài khoản đã liên kết, chưa có quyền xem")}</strong>
    {confirm?<><p>{de?"Die Verknüpfung und der Einladungslink werden aufgehoben. Konten und Finanzdaten bleiben erhalten.":"Gỡ liên kết và vô hiệu hóa lời mời. Không xóa tài khoản hay dữ liệu quỹ."}</p><button disabled={busy} onClick={()=>void mutate(true)}>{de?"Entfernen bestätigen":"Xác nhận gỡ thành viên"}</button><button disabled={busy} onClick={()=>setConfirm(false)}>{de?"Abbrechen":"Hủy"}</button></>:<button disabled={busy} onClick={()=>setConfirm(true)}>{de?"Mitglied entfernen":"Gỡ thành viên"}</button>}
   </div>:null}
   {!active?<><p>{de?"Automatischer Versand nicht eingerichtet. Link direkt teilen.":"Chưa cấu hình gửi tự động. Có thể chia sẻ liên kết trực tiếp."}</p><form onSubmit={e=>{e.preventDefault();void mutate(false);}}>
    <label htmlFor="family-email">{de?"E-Mail des Mitglieds":"Email người được mời"}</label><input id="family-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254} value={email} readOnly={assigned} disabled={busy} onChange={e=>setEmail(e.target.value)}/>
    <button className="mu3-primary" type="submit" disabled={busy||confirm||retry>0||!email.trim()||!!link&&!expired}>{de?(slot.status?"Neuen Einladungslink erstellen":"Einladungslink erstellen"):(slot.status?"Tạo liên kết mời mới":"Tạo liên kết mời")}</button>
   </form></>:null}
   {link&&slot.status==="invited"&&!expired?<div className="mu3-confirm"><strong>{de?"Persönlicher Einladungslink":"Liên kết mời riêng"}</strong><p>{de?"Nur mit dem eingeladenen Konto teilen. Einmalig, bis zu 24 Stunden gültig.":"Chỉ chia sẻ với tài khoản được mời. Dùng một lần, tối đa 24 giờ."}</p><input ref={linkInput} aria-label={de?"Einladungslink":"Liên kết mời"} readOnly value={link}/><button className="mu3-primary" type="button" onClick={()=>void copy()}>{copied?(de?"Kopiert":"Đã sao chép"):(de?"Link kopieren":"Sao chép liên kết")}</button>{typeof navigator.share==="function"?<button type="button" onClick={()=>void navigator.share({url:link}).catch(()=>undefined)}>{de?"Link teilen":"Chia sẻ liên kết"}</button>:null}</div>:null}
  </>:null}
  <button type="button" disabled={busy} onClick={()=>{setFailure(null);setReload(n=>n+1);}}>{de?"Erneut laden":"Tải lại"}</button>
 </section>;
}
