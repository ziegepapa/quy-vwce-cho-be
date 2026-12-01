import { useEffect, useRef, useState } from "react";
import { enrollmentRequest, enrollmentUuid, localEnrollmentEnabled, familyReleaseMode, familyRestEndpoint } from "../lib/mu4SharedReader";
import type { AppLocale } from "../lib/locale";
import "../styles/mu3-members.css";

// Disposable consent-rehearsal UI only. Hosted release always uses FamilySlotOwner.
type Entry = { member_user_id:string; role:"member"; status:"invited"|"pending"|"active"; expires_at?:string|null };
const endpoint=familyRestEndpoint+"vault_memberships";
export default function LocalEnrollmentOwner({ownerId,token,locale}:{ownerId:string;token:string;locale:AppLocale}){
 const de=locale==="de",enabled=localEnrollmentEnabled&&!familyReleaseMode;
 const [entries,setEntries]=useState<Entry[]|null>(null),[peer,setPeer]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(false),[actionError,setActionError]=useState(false);
 const [confirm,setConfirm]=useState<string|null>(null),[reload,setReload]=useState(0);
 const lock=useRef(false);
 const headers={apikey:import.meta.env.VITE_SUPABASE_ANON_KEY as string,Authorization:"Bearer "+token};
 useEffect(()=>{
  if(!enabled)return;
  const controller=new AbortController();
  setEntries(null);setError(false);setConfirm(null);
  if(!navigator.onLine)return;
  const params=new URLSearchParams({select:"member_user_id,role,status,expires_at",owner_user_id:"eq."+ownerId,status:"in.(invited,pending,active)",limit:"2"});
  void fetch(endpoint+"?"+params,{headers,cache:"no-store",signal:controller.signal}).then(async r=>{
   const rows:unknown=await r.json();
   if(!r.ok||!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||!enrollmentUuid(row.member_user_id)||row.role!=="member"||!["invited","pending","active"].includes(row.status)))throw Error("invalid member list");
   if(!controller.signal.aborted)setEntries(rows as Entry[]);
  }).catch(()=>{if(!controller.signal.aborted)setError(true);});
  return()=>controller.abort();
 },[enabled,ownerId,token,reload]);
 async function mutate(action:"invite"|"revoke",id:string){
  if(!enabled||entries===null||lock.current||!navigator.onLine||!enrollmentUuid(id)||id===ownerId)return;
  lock.current=true;setBusy(true);setActionError(false);setConfirm(null);
  try{
   if(action==="invite"){await enrollmentRequest(token,"invite",id);setPeer("");}
   else{
    const expected=entries.find(entry=>entry.member_user_id===id)?.status;
    if(!expected)throw Error("membership state unknown");
    const params=new URLSearchParams({owner_user_id:"eq."+ownerId,member_user_id:"eq."+id,status:"eq."+expected});
    const r=await fetch(endpoint+"?"+params,{method:"PATCH",headers:{...headers,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({status:"revoked"}),cache:"no-store",signal:AbortSignal.timeout(12000)});
    const rows=await r.json();
    if(!r.ok||!Array.isArray(rows)||rows.length!==1||rows[0].status!=="revoked"||rows[0].member_user_id!==id)throw Error("revoke not confirmed");
   }
   setReload(n=>n+1);
  }catch{setActionError(true);setReload(n=>n+1);}
  finally{lock.current=false;setBusy(false);}
 }
 if(!enabled)return null;
 const target=peer.trim();
 return <section className="mu3-panel family-sheet-content" aria-label={de?"Familienfreigabe":"Chia sẻ gia đình"}>
  <header><span className="mu3-kicker">{de?"Familienfreigabe":"Chia sẻ gia đình"}</span><p>{de?"Mitglieder erhalten nur Lesezugriff nach Zustimmung.":"Thành viên chỉ được xem sau khi chấp nhận."}</p></header>
  <label htmlFor="family-own-id">{de?"Meine Konto-ID":"ID tài khoản của tôi"}</label><input id="family-own-id" value={ownerId} readOnly/>
  {error||actionError?<p role="alert">{de?"Mitgliedsstatus nicht bestätigt. Erneut laden.":"Chưa xác nhận được trạng thái. Hãy tải lại."}</p>:null}
  {entries===null&&!error?<p role="status">{de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…"}</p>:null}
  {entries!==null?<><form onSubmit={e=>{e.preventDefault();void mutate("invite",target);}}>
   <label htmlFor="family-peer-id">{de?"Konto-ID des Mitglieds":"ID tài khoản thành viên"}</label><input id="family-peer-id" value={peer} onChange={e=>setPeer(e.target.value)} autoComplete="off" maxLength={36} disabled={busy}/>
   <button type="submit" className="mu3-primary" disabled={busy||!enrollmentUuid(target)||target.toLowerCase()===ownerId||entries.some(e=>e.status==="active")}>{de?"Einladung erstellen":"Tạo lời mời"}</button>
  </form>
  {entries.map(item=><div key={item.member_user_id} className="mu3-confirm"><p>{item.member_user_id}</p><strong>{item.status==="active"?(de?"Aktiv · Nur lesen":"Đang hoạt động · Chỉ xem"):(de?"Zustimmung ausstehend":"Chờ chấp nhận")}</strong>
   {confirm===item.member_user_id?<><p>{item.status==="active"?(de?"Bereits kopierte Daten können nicht entfernt werden.":"Không thể xóa dữ liệu đã sao chép."):(de?"Die Einladung wird ungültig.":"Lời mời sẽ mất hiệu lực.")}</p><button type="button" disabled={busy} onClick={()=>void mutate("revoke",item.member_user_id)}>{item.status==="active"?(de?"Widerruf bestätigen":"Xác nhận thu hồi"):(de?"Stornierung bestätigen":"Xác nhận hủy lời mời")}</button><button type="button" onClick={()=>setConfirm(null)}>{de?"Abbrechen":"Hủy"}</button></>:<button type="button" disabled={busy} onClick={()=>setConfirm(item.member_user_id)}>{item.status==="active"?(de?"Zugriff widerrufen":"Thu hồi quyền"):(de?"Einladung stornieren":"Hủy lời mời")}</button>}
  </div>)}</>:null}
  <button type="button" disabled={busy} onClick={()=>{setActionError(false);setReload(n=>n+1);}}>{de?"Erneut laden":"Tải lại"}</button>
 </section>;
}
