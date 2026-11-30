import { useEffect, useRef, useState } from "react";
import { enrollmentRequest, enrollmentUuid, localEnrollmentEnabled, hostedFamilyRelease, familyReleaseMode, familyRestEndpoint } from "../lib/mu4SharedReader";
import type { AppLocale } from "../lib/locale";
import "../styles/mu3-members.css";

type Entry = { member_user_id: string; role: "member"; status: "invited" | "pending" | "active"; expires_at?: string | null };
const endpoint = familyRestEndpoint + "vault_memberships";
export default function LocalEnrollmentOwner({ownerId,token,locale}:{ownerId:string;token:string;locale:AppLocale}) {
  const de=locale==="de";
  const [entries,setEntries]=useState<Entry[]|null>(null);
  const [peer,setPeer]=useState("");
  const [configuredPeer,setConfiguredPeer]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [confirm,setConfirm]=useState<string|null>(null);
  const [reload,setReload]=useState(0);
  const lock=useRef(false);
  const headers={apikey:import.meta.env.VITE_SUPABASE_ANON_KEY as string,Authorization:"Bearer "+token};
  useEffect(()=>{
    const controller=new AbortController();
    setEntries(null);setConfiguredPeer(null);setError(false);setConfirm(null);
    if(!localEnrollmentEnabled||!navigator.onLine)return;
    const params=new URLSearchParams({select:"member_user_id,role,status,expires_at",owner_user_id:"eq."+ownerId,status:"in.(invited,pending,active)",limit:"2"});
    const lookup=familyReleaseMode ? fetch(familyRestEndpoint+"rpc/vault_family_peer",{headers,cache:"no-store",signal:controller.signal}).then(async r=>{const value:unknown=await r.json();if(!r.ok||!enrollmentUuid(value)||value===ownerId)throw new Error("configured peer unavailable");return value;}) : Promise.resolve(null);
    void Promise.all([fetch(endpoint+"?"+params,{headers,cache:"no-store",signal:controller.signal}),lookup]).then(async ([r,configured])=>{
      const rows:unknown=await r.json();
      if(!r.ok||!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||!enrollmentUuid(row.member_user_id)||row.role!=="member"||!["invited","pending","active"].includes(row.status)))throw new Error("invalid member list");
      if(configured && (rows as Entry[]).some(row=>row.member_user_id!==configured))throw new Error("unexpected peer");
      if(!controller.signal.aborted){setEntries(rows as Entry[]);setConfiguredPeer(configured);}
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return()=>controller.abort();
  },[ownerId,token,reload]);
  async function mutate(action:"invite"|"revoke",id:string){
    if(!localEnrollmentEnabled||entries===null||lock.current||!navigator.onLine||!enrollmentUuid(id)||id===ownerId||(familyReleaseMode&&id!==configuredPeer))return;
    lock.current=true;setBusy(true);setError(false);setConfirm(null);
    try{
      if(action==="invite"){await enrollmentRequest(token,"invite",id);setPeer("");}
      else{
        const params=new URLSearchParams({owner_user_id:"eq."+ownerId,member_user_id:"eq."+id,status:"in.(invited,pending,active)"});
        const r=await fetch(endpoint+"?"+params,{method:"PATCH",headers:{...headers,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({status:"revoked"}),cache:"no-store",signal:AbortSignal.timeout(12000)});
        const rows=await r.json();
        if(!r.ok||!Array.isArray(rows)||rows.length!==1||rows[0].status!=="revoked"||rows[0].member_user_id!==id)throw new Error("revoke not confirmed");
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
    <header><span className="mu3-kicker">{hostedFamilyRelease?(de?"Geschützter Zugang":"Quyền truy cập bảo mật"):(de?"Lokaler Test · keine echten Einladungen":"Thử nghiệm local · không gửi lời mời thật")}</span><p>{de?"Sie verwalten den Vault. Das freigegebene Familienmitglied kann nach Zustimmung nur lesen.":"Bạn quản lý quỹ. Thành viên chỉ được xem sau khi tự chấp nhận."}</p></header>
    {familyReleaseMode?<div className="mu3-person"><div><strong>{de?"Familienmitglied":"Thành viên gia đình"}</strong><small>{configuredPeer?(de?"Bestätigtes, zugeordnetes Konto":"Tài khoản đã xác minh và liên kết"):(de?"Kontozuordnung wird geprüft":"Đang kiểm tra tài khoản liên kết")}</small></div><span className="mu3-status">{de?"Nur lesen":"Chỉ xem"}</span></div>:<><label htmlFor="family-own-id">{de?"Meine Konto-ID":"ID tài khoản của tôi"}</label><input id="family-own-id" value={ownerId} readOnly /></>}
    {error?<p role="alert">{de?"Aktion nicht bestätigt. Bitte erneut laden.":"Chưa xác nhận thao tác. Hãy tải lại."}</p>:null}
    {entries===null&&!error?<p role="status">{de?"Zugriff wird geprüft…":"Đang kiểm tra quyền…"}</p>:null}
    {entries!==null?<><form onSubmit={e=>{e.preventDefault();if(target)void mutate("invite",target);}}>
      {!familyReleaseMode?<><label htmlFor="family-peer-id">{de?"Konto-ID des Mitglieds":"ID tài khoản thành viên"}</label><input id="family-peer-id" value={peer} onChange={e=>setPeer(e.target.value)} autoComplete="off" maxLength={36} disabled={busy}/></>:null}
      {(!entry||expired||!familyReleaseMode)?<button type="submit" className="mu3-primary" disabled={busy||!enrollmentUuid(target)||target.toLowerCase()===ownerId||entry?.status==="active"}>{de?"Einladung erstellen":"Tạo lời mời"}</button>:null}
    </form>
    {entries.map(item=><div key={item.member_user_id} className="mu3-confirm">{!familyReleaseMode?<p>{item.member_user_id}</p>:null}<strong>{item.status==="active"?(de?"Aktiv · Nur lesen":"Đang hoạt động · Chỉ xem"):expired?(de?"Einladung abgelaufen":"Lời mời hết hạn"):(de?"Zustimmung ausstehend":"Chờ chấp nhận")}</strong>
      {item.status!=="active"&&!expired?<p>{de?"Das Mitglied meldet sich mit dem eigenen Konto an und nimmt die Einladung an.":"Thành viên đăng nhập tài khoản riêng và chấp nhận lời mời."}</p>:null}
      {confirm===item.member_user_id?<><p>{de?"Bereits kopierte Daten können nicht entfernt werden.":"Không thể xóa dữ liệu đã sao chép."}</p><button type="button" disabled={busy} onClick={()=>void mutate("revoke",item.member_user_id)}>{de?"Widerruf bestätigen":"Xác nhận thu hồi"}</button><button type="button" onClick={()=>setConfirm(null)}>{de?"Abbrechen":"Hủy"}</button></>:<button type="button" disabled={busy} onClick={()=>setConfirm(item.member_user_id)}>{de?"Zugriff widerrufen":"Thu hồi quyền"}</button>}
    </div>)}</>:null}
    <button type="button" disabled={busy} onClick={()=>setReload(n=>n+1)}>{de?"Erneut laden":"Tải lại"}</button>
  </section>;
}
