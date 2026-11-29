import { useEffect, useRef, useState } from "react";
import { enrollmentRequest, enrollmentUuid, localEnrollmentEnabled, hostedFamilyRelease, familyRestEndpoint } from "../lib/mu4SharedReader";
import type { AppLocale } from "../lib/locale";
import "../styles/mu3-members.css";

type Entry = { member_user_id: string; role: "member"; status: "invited" | "pending" | "active" };
const endpoint = familyRestEndpoint + "vault_memberships";
export default function LocalEnrollmentOwner({ownerId,token,locale}:{ownerId:string;token:string;locale:AppLocale}) {
  const de=locale==="de";
  const [entries,setEntries]=useState<Entry[]|null>(null);
  const [peer,setPeer]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [confirm,setConfirm]=useState<string|null>(null);
  const [reload,setReload]=useState(0);
  const lock=useRef(false);
  const headers={apikey:import.meta.env.VITE_SUPABASE_ANON_KEY as string,Authorization:"Bearer "+token};
  useEffect(()=>{
    const controller=new AbortController();
    setEntries(null);setError(false);setConfirm(null);
    if(!localEnrollmentEnabled||!navigator.onLine)return;
    const params=new URLSearchParams({select:"member_user_id,role,status",owner_user_id:"eq."+ownerId,status:"in.(invited,pending,active)",limit:"2"});
    void fetch(endpoint+"?"+params,{headers,cache:"no-store",signal:controller.signal}).then(async r=>{
      const rows:unknown=await r.json();
      if(!r.ok||!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||!enrollmentUuid(row.member_user_id)||row.role!=="member"||!["invited","pending","active"].includes(row.status)))throw new Error("invalid member list");
      if(!controller.signal.aborted)setEntries(rows as Entry[]);
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return()=>controller.abort();
  },[ownerId,token,reload]);
  async function mutate(action:"invite"|"revoke",id:string){
    if(!localEnrollmentEnabled||entries===null||lock.current||!navigator.onLine||!enrollmentUuid(id)||id===ownerId)return;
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
  return <section className="mu3-panel" aria-label={de?"Familienfreigabe":"Chia sẻ gia đình"}>
    <header><span className="mu3-kicker">{hostedFamilyRelease?(de?"Geschützte Familienfreigabe":"Chia sẻ gia đình bảo mật"):(de?"Lokaler Test · keine echten Einladungen":"Thử nghiệm local · không gửi lời mời thật")}</span><h2>{de?"Familienfreigabe":"Chia sẻ gia đình"}</h2><p>{de?"Ein Familienmitglied mit bestätigtem Konto kann nach eigener Zustimmung nur lesen.":"Một thành viên có tài khoản đã xác minh chỉ được xem sau khi tự chấp nhận."}</p></header>
    <label htmlFor="family-own-id">{de?"Meine Konto-ID":"ID tài khoản của tôi"}</label><input id="family-own-id" value={ownerId} readOnly />
    {error?<p role="alert">{de?"Aktion nicht bestätigt. Bitte erneut laden.":"Chưa xác nhận thao tác. Hãy tải lại."}</p>:null}
    <button type="button" disabled={busy} onClick={()=>setReload(n=>n+1)}>{de?"Erneut laden":"Tải lại"}</button>
    {entries!==null?<><form onSubmit={e=>{e.preventDefault();void mutate("invite",peer.trim());}}>
      <label htmlFor="family-peer-id">{de?"Konto-ID des Mitglieds":"ID tài khoản thành viên"}</label>
      <input id="family-peer-id" value={peer} onChange={e=>setPeer(e.target.value)} autoComplete="off" maxLength={36} disabled={busy}/>
      <button type="submit" className="mu3-primary" disabled={busy||!enrollmentUuid(peer.trim())||peer.trim().toLowerCase()===ownerId||entries.some(e=>e.status==="active")}>{de?"Einladung erstellen":"Tạo lời mời"}</button>
    </form>
    {entries.map(entry=><div key={entry.member_user_id} className="mu3-confirm"><p>{entry.member_user_id}</p><strong>{entry.status==="active"?(de?"Aktiv · Nur lesen":"Đang hoạt động · Chỉ xem"):(de?"Zustimmung ausstehend":"Chờ chấp nhận")}</strong>
      {confirm===entry.member_user_id?<><p>{de?"Bereits kopierte Daten können nicht entfernt werden.":"Không thể xóa dữ liệu đã sao chép."}</p><button type="button" disabled={busy} onClick={()=>void mutate("revoke",entry.member_user_id)}>{de?"Widerruf bestätigen":"Xác nhận thu hồi"}</button><button type="button" onClick={()=>setConfirm(null)}>{de?"Abbrechen":"Hủy"}</button></>:<button type="button" disabled={busy} onClick={()=>setConfirm(entry.member_user_id)}>{de?"Zugriff widerrufen":"Thu hồi quyền"}</button>}
    </div>)}</>:null}
  </section>;
}
