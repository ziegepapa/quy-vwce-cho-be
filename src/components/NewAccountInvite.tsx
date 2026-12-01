import {useState,useRef} from "react";
import {supabase} from "../lib/supabase";
import {MIN_PASSWORD_LENGTH,passwordPolicyError} from "../lib/auth";
import type {Session} from "@supabase/supabase-js";
import type {AppLocale} from "../lib/locale";
export const NEW_INVITE_KEY="vwce-family-new-proof";
export type NewInvite={proof:string;authHash:string;userId?:string};
export function readNewInvite():NewInvite|null{
 const match=/^#family-new=([0-9a-f]{64})&auth=([A-Za-z0-9_-]{32,160})$/.exec(location.hash);
 if(match)return {proof:match[1],authHash:match[2]};
 try{const x=JSON.parse(sessionStorage.getItem(NEW_INVITE_KEY)??"null");if(x&&/^[0-9a-f]{64}$/.test(x.proof)&&typeof x.userId==="string")return {proof:x.proof,authHash:"",userId:x.userId};}catch{/* fail closed */}
 return null;
}
export default function NewAccountInvite({invite,session,locale,onDone}:{invite:NewInvite;session:Session|null;locale:AppLocale;onDone:()=>void}){
 const de=locale==="de",lock=useRef(false);
 const [userId,setUserId]=useState(()=>{if(invite.userId)return invite.userId;try{const stored=JSON.parse(sessionStorage.getItem(NEW_INVITE_KEY)??"null");if(stored?.proof===invite.proof&&typeof stored.userId==="string")return stored.userId;}catch{/* fail closed */}return "";});
 const [pw,setPw]=useState(""),[again,setAgain]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const valid=!!userId&&session?.user.id===userId;
 async function run(){
  if(lock.current||!supabase)return;
  lock.current=true;setBusy(true);setError(false);
  try{
   if(!userId){
    if(session||!invite.authHash)throw Error("separate recipient device required");
    const result=await supabase.auth.verifyOtp({token_hash:invite.authHash,type:"invite"});
    if(result.error||!result.data.user||!result.data.session)throw Error("invitation invalid");
    const id=result.data.user.id;
    sessionStorage.setItem(NEW_INVITE_KEY,JSON.stringify({proof:invite.proof,userId:id}));
    setUserId(id);
   }else{
    if(!valid||passwordPolicyError(pw)||pw!==again)throw Error("invalid password");
    const updated=await supabase.auth.updateUser({password:pw});
    if(updated.error||updated.data.user?.id!==userId)throw Error("password update failed");
    const claim=await supabase.rpc("vault_claim_new_account",{p_secret:invite.proof});
    if(claim.error||typeof claim.data!=="string")throw Error("claim denied");
    sessionStorage.removeItem(NEW_INVITE_KEY);onDone();
   }
  }catch{setError(true);}
  finally{lock.current=false;setBusy(false);}
 }
 return <main className="app-shell auth-shell"><section className="card auth-card">
 <h1 className="page-title">{de?"Familieneinladung":"Lời mời gia đình"}</h1>
 <p>{de?"Nur Lesezugriff. Bestätige deine Einladung und lege dein eigenes Passwort fest.":"Chỉ có quyền xem. Xác minh lời mời và tự đặt mật khẩu."}</p>
 {error?<p role="alert">{de?"Einladung oder Passwort nicht bestätigt. Bitte prüfe den Link.":"Không xác nhận được lời mời hoặc mật khẩu. Hãy kiểm tra liên kết."}</p>:null}
 {session&&!valid?<p role="status">{de?"Öffne den Link auf deinem eigenen Gerät ohne bestehende Anmeldung.":"Hãy mở liên kết trên thiết bị của bạn chưa đăng nhập tài khoản khác."}</p>:valid?<form onSubmit={e=>{e.preventDefault();void run();}}><label htmlFor="new-member-pw">{de?"Neues Passwort":"Mật khẩu mới"}</label><input id="new-member-pw" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={pw} onChange={e=>setPw(e.target.value)}/><label htmlFor="new-member-confirm">{de?"Passwort wiederholen":"Nhập lại mật khẩu"}</label><input id="new-member-confirm" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={again} onChange={e=>setAgain(e.target.value)}/><button type="submit" disabled={busy||pw!==again||!!passwordPolicyError(pw)}>{de?"Passwort festlegen und Einladung annehmen":"Đặt mật khẩu và chấp nhận lời mời"}</button></form>:<button type="button" disabled={busy||!!userId} onClick={()=>void run()}>{de?"E-Mail bestätigen":"Xác minh email"}</button>}
 <button type="button" disabled={busy} onClick={()=>{sessionStorage.removeItem(NEW_INVITE_KEY);onDone();}}>{de?"Schließen":"Đóng"}</button>
 </section></main>;
}
