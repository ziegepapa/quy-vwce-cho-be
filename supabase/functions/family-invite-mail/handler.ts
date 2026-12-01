// Exact-pair invitation transport. Never accept arbitrary mail content or link URLs.
export type MailConfig={nativeAuthReady?:boolean;url:string;anon:string;provider:string;key:string;sender:string};
const origin="https://ziegepapa.github.io";
const app=origin+"/quy-vwce-cho-be/";
const emailPattern=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin","Cache-Control":"no-store"};
const reply=(status:number,body:object)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
export function createHandler(config:MailConfig,request:typeof fetch=fetch,sendAuthInvite?:(email:string,proof:string)=>Promise<boolean>){
  return async(req:Request):Promise<Response>=>{
    if(req.headers.get("origin")!==origin)return reply(403,{accepted:false});
    if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
    if(req.method!=="POST"&&req.method!=="GET")return reply(405,{accepted:false});
    const token=req.headers.get("authorization");
    if(!token||!/^Bearer [A-Za-z0-9._-]+$/.test(token))return reply(401,{accepted:false});
    const validProject=config.url==="https://gylultvdyakhgjtyatbz.supabase.co"&&!!config.anon;
    const configured=validProject&&!!config.key&&emailPattern.test(config.sender)&&["resend","brevo"].includes(config.provider)&&!(config.provider==="resend"&&config.sender.toLowerCase().endsWith("@resend.dev"));
    if(req.method==="GET"){
      // Configuration probe only. Authenticate the owner against the existing
      // exact-pair RPC; never create an invitation or call the mail provider.
      if(!validProject)return reply(503,{configured:false});
      try{
        const peer=await request(config.url+"/rest/v1/rpc/vault_family_peer",{method:"GET",headers:{apikey:config.anon,Authorization:token},signal:AbortSignal.timeout(8000),redirect:"error"});
        if(!peer.ok)return reply(403,{configured:false});
        const id:unknown=await peer.json();
        if(typeof id!=="string"||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return reply(403,{configured:false});
        let newAccount=false;
        if(config.nativeAuthReady===true&&sendAuthInvite){const status=await request(config.url+"/rest/v1/rpc/vault_new_account_status",{method:"GET",headers:{apikey:config.anon,Authorization:token},signal:AbortSignal.timeout(8000),redirect:"error"});if(status.ok){const v=await status.json();newAccount=typeof v?.pending==="boolean";}}
        return reply(200,{configured,...(newAccount?{newAccount:true}:{})});
      }catch{return reply(503,{configured:false});}
    }
    let email:string,language:"de"|"vi",newAccount=false;
    try{
      const raw=await req.text();if(raw.length>1024)return reply(400,{accepted:false});
      const data=JSON.parse(raw);
      if(!data||!["email,locale","email,locale,newAccount"].includes(Object.keys(data).sort().join(","))||typeof data.email!=="string"||!["de","vi"].includes(data.locale))return reply(400,{accepted:false});
      if("newAccount" in data&&data.newAccount!==true)return reply(400,{accepted:false});
      newAccount=data.newAccount===true;
      email=data.email.trim().toLowerCase();language=data.locale;
      if(email.length>254||!emailPattern.test(email))return reply(400,{accepted:false});
    }catch{return reply(400,{accepted:false});}
    // Check server configuration BEFORE issuing or rotating the invitation.
    if(!validProject||(newAccount?config.nativeAuthReady!==true||!sendAuthInvite:!configured))return reply(503,{accepted:false});
    try{
      // The released RPC validates the JWT session, exact configured recipient,
      // verified email, rate limit and invitation state. No service role.
      const invite=await request(config.url+"/rest/v1/rpc/"+(newAccount?"vault_reserve_new_account":"vault_email_invite"),{method:"POST",headers:{apikey:config.anon,Authorization:token,"Content-Type":"application/json"},body:JSON.stringify({p_email:email}),signal:AbortSignal.timeout(8000),redirect:"error"});
      if(!invite.ok)return reply(invite.status===429?429:403,{accepted:false});
      const secret:unknown=await invite.json();
      if(typeof secret!=="string"||! /^[0-9a-f]{64}$/.test(secret))return reply(502,{accepted:false});
      // New accounts use Supabase Auth native invitation + configured SMTP.
      // No Auth token is generated in the owner-facing function, and no mail
      // provider API is called for this branch. The recipient template uses
      // the independently reserved proof plus the Auth-generated TokenHash.
      if(newAccount){
        if(!await sendAuthInvite!(email,secret))return reply(502,{accepted:false});
        return reply(200,{accepted:true});
      }
      const subject=language==="de"?"VWCE Vault – Familieneinladung":"VWCE Vault – Lời mời gia đình";
      const text=(language==="de"?"Öffne deinen persönlichen Link und melde dich mit deinem bestätigten Konto an. Nur Lesezugriff. Der Link ist einmalig und zeitlich begrenzt.":"Mở liên kết riêng và đăng nhập đúng tài khoản đã xác minh. Chỉ có quyền xem. Liên kết dùng một lần, có thời hạn.")+"\n\n"+app+"#family-invite="+secret;
      const resend=config.provider==="resend";
      const payload=resend?{from:"VWCE Vault <"+config.sender+">",to:[email],subject,text}:{sender:{name:"VWCE Vault",email:config.sender},to:[{email}],subject,textContent:text};
      const response=await request(resend?"https://api.resend.com/emails":"https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"Content-Type":"application/json",...(resend?{Authorization:"Bearer "+config.key}:{"api-key":config.key})},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000),redirect:"error"});
      // No automatic retry: provider may already have accepted the message.
      if(!response.ok)return reply(502,{accepted:false});
      const receipt=await response.json();
      if(typeof (resend?receipt?.id:receipt?.messageId)!=="string"||!(resend?receipt.id:receipt.messageId))return reply(502,{accepted:false});
      // No link, secret, email, provider receipt or financial data in response.
      return reply(200,{accepted:true});
    }catch{return reply(502,{accepted:false});}
  };
}
