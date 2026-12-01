import {createHandler,type MailConfig} from "./handler.ts";
const cfg:MailConfig={url:"https://gylultvdyakhgjtyatbz.supabase.co",anon:"synthetic",provider:"resend",key:"synthetic",sender:"vault@example.invalid"};
const origin="https://ziegepapa.github.io",secret="a".repeat(64),recipient="member@example.invalid";
const req=(body:unknown={email:recipient,locale:"de"},o=origin,token="Bearer synthetic.jwt.token")=>new Request(cfg.url+"/functions/v1/family-invite-mail",{method:"POST",headers:{origin:o,authorization:token,"Content-Type":"application/json"},body:JSON.stringify(body)});
function check(condition:unknown){if(!condition)throw Error("contract assertion failed");}
Deno.test("missing config, wrong origin, wrong body and invalid bearer never issue invite",async()=>{
  let calls=0;const mock:typeof fetch=async()=>{calls++;throw Error("unexpected request");};
  check((await createHandler({...cfg,key:""},mock)(req())).status===503);
  check((await createHandler({...cfg,sender:"onboarding@resend.dev"},mock)(req())).status===503);
  const h=createHandler(cfg,mock);
  check((await h(req({email:recipient,locale:"de"},"https://other.invalid"))).status===403);
  check((await h(req({email:recipient,locale:"de",link:"evil"}))).status===400);
  check((await h(req(undefined,origin,"invalid"))).status===401);
  check(calls===0);
});
Deno.test("denied or rate limited recipient never reaches provider",async()=>{
  for(const status of [403,429]){
    let calls=0;const mock:typeof fetch=async()=>{calls++;return new Response(null,{status});};
    check((await createHandler(cfg,mock)(req())).status===status);check(calls===1);
  }
});
Deno.test("exact pair RPC precedes provider, link never returned to client",async()=>{
  for(const provider of ["resend","brevo"]){
    const urls:string[]=[];
    const mock:typeof fetch=async(input,init)=>{
      urls.push(String(input));const body=JSON.parse(String(init?.body));
      if(urls.length===1){check(body.p_email===recipient);check(new Headers(init?.headers).get("authorization")==="Bearer synthetic.jwt.token");return Response.json(secret);}
      check((provider==="resend"?body.to[0]:body.to[0].email)===recipient);
      check((body.text??body.textContent).endsWith("/quy-vwce-cho-be/#family-invite="+secret));
      return Response.json(provider==="resend"?{id:"synthetic"}:{messageId:"synthetic"});
    };
    const result=await createHandler({...cfg,provider},mock)(req());
    check(result.status===200);check(JSON.stringify(await result.json())==='{"accepted":true}');
    check(urls.length===2);check(urls[0]===cfg.url+"/rest/v1/rpc/vault_email_invite");
    check(urls[1]===(provider==="resend"?"https://api.resend.com/emails":"https://api.brevo.com/v3/smtp/email"));
  }
});
Deno.test("ambiguous provider response is not success and is never retried",async()=>{
  let calls=0;const mock:typeof fetch=async()=>{calls++;if(calls===1)return Response.json(secret);return new Response(null,{status:503});};
  check((await createHandler(cfg,mock)(req())).status===502);check(calls===2);
});

Deno.test("read-only configuration probe authenticates exact owner and does not issue mail or invite",async()=>{
  const probe=new Request(cfg.url+"/functions/v1/family-invite-mail",{method:"GET",headers:{origin,authorization:"Bearer synthetic.jwt.token"}});
  for(const [key,expected] of [["synthetic",true],["",false]] as const){
    let calls=0;
    const mock:typeof fetch=async(input,init)=>{
      calls++;
      check(String(input)===cfg.url+"/rest/v1/rpc/vault_family_peer");
      check(init?.method==="GET");
      return Response.json("11111111-1111-4111-8111-111111111111");
    };
    const result=await createHandler({...cfg,key},mock)(probe);
    check(result.status===200);check((await result.json()).configured===expected);check(calls===1);
  }
  const denied=await createHandler(cfg,async()=>Response.json(null))(probe);
  check(denied.status===403);
  const failed=await createHandler(cfg,async()=>new Response(null,{status:503}))(probe);
  check(failed.status===403);
});

Deno.test("new account: no provisioning on missing sender, denied reservation, or invalid origin",async()=>{
  let authCalls=0,netCalls=0;
  const provision=async()=>{authCalls++;return "b".repeat(64);};
  const mock:typeof fetch=async()=>{netCalls++;return new Response(null,{status:403});};
  const body={email:recipient,locale:"de",newAccount:true};
  check((await createHandler({...cfg,key:""},mock,provision)(req(body))).status===503);
  check((await createHandler(cfg,mock,provision)(req(body,"https://other.invalid"))).status===403);
  check(netCalls===0);
  check((await createHandler(cfg,mock,provision)(req(body))).status===403);
  check(netCalls===1&&authCalls===0);
});
Deno.test("new account: owner reservation precedes private Auth invite and mail delivery",async()=>{
  for(const provider of ["resend","brevo"]){
    const steps:string[]=[];const authHash="b".repeat(64);
    const provision=async(email:string)=>{check(email===recipient);check(steps.join(",")==="reserve");steps.push("auth");return authHash;};
    const mock:typeof fetch=async(input,init)=>{
      const url=String(input),body=JSON.parse(String(init?.body));
      if(url===cfg.url+"/rest/v1/rpc/vault_reserve_new_account"){
        check(body.p_email===recipient);check(new Headers(init?.headers).get("authorization")==="Bearer synthetic.jwt.token");
        steps.push("reserve");return Response.json(secret);
      }
      check(steps.join(",")==="reserve,auth");
      check(url===(provider==="resend"?"https://api.resend.com/emails":"https://api.brevo.com/v3/smtp/email"));
      check((provider==="resend"?body.to[0]:body.to[0].email)===recipient);
      check((body.text??body.textContent).endsWith("#family-new="+secret+"&auth="+authHash));
      steps.push("mail");return Response.json(provider==="resend"?{id:"synthetic"}:{messageId:"synthetic"});
    };
    const result=await createHandler({...cfg,provider},mock,provision)(req({email:recipient,locale:"vi",newAccount:true}));
    check(result.status===200);check(JSON.stringify(await result.json())==='{"accepted":true}');
    check(steps.join(",")==="reserve,auth,mail");
  }
});
Deno.test("new account: failed Auth provisioning never sends email",async()=>{
  let requests=0;
  const mock:typeof fetch=async()=>{requests++;return Response.json(secret);};
  const result=await createHandler(cfg,mock,async()=>null)(req({email:recipient,locale:"de",newAccount:true}));
  check(result.status===502);check(requests===1);
});
