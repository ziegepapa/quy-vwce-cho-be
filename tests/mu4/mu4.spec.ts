import { expect,test,type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
const base="http://127.0.0.1:4173/quy-vwce-cho-be/";
test("MU4 actual app two synthetic accounts, isolated reader and revocation",async({browser},info)=>{
  const url=process.env.SUPABASE_URL,anon=process.env.SUPABASE_ANON_KEY,service=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(url!=="http://127.0.0.1:54321"||!anon||!service||process.env.CI!=="true")throw new Error("MU4 refuses non-local test");
  const projected=process.env.VITE_MU5_PROJECTED_READER==="true";
  const consent=process.env.VITE_MU6_ENROLLMENT_REHEARSAL==="true";
  const release=process.env.VITE_MU6_RELEASE_REHEARSAL==="true";
  const opts={auth:{persistSession:false,autoRefreshToken:false}};
  const privileged=createClient(url,service,opts);
  const stamp=randomUUID(),password=randomUUID()+"Aa!9";
  async function identity(label:string){
    const email="mu4-"+label+"-"+stamp+"@example.invalid";
    const created=await privileged.auth.admin.createUser({email,password,email_confirm:true});
    expect(created.error).toBeNull();
    const client=createClient(url!,anon!,opts);
    const login=await client.auth.signInWithPassword({email,password});
    expect(login.error).toBeNull();
    return {id:login.data.user!.id,email,client,token:login.data.session!.access_token};
  }
  const owner=await identity("owner"),member=await identity("member");
  if(release){
    const pair=await privileged.rpc("mu6_test_pair",{p_owner:owner.id,p_member:member.id});
    expect(pair.error).toBeNull();
    const pending=await member.client.rpc("vault_family_scope");
    expect(pending.data?.[0]?.kind).toBe("locked");
    const peer=await owner.client.rpc("vault_family_peer");
    expect(peer.error).toBeNull();expect(peer.data).toBe(member.id);
    const forbidden=await member.client.rpc("vault_family_peer");
    expect(forbidden.error).toBeNull();expect(forbidden.data).toBeNull();
    const anonymous=createClient(url,anon,opts);
    expect((await anonymous.rpc("vault_family_peer")).error).not.toBeNull();
    console.log("PASS exact release pair blocks member before invitation");
  }
  const now=new Date().toISOString(),date=now.slice(0,10);
  const seed=async(table:string,id:string,data:object)=>{
    const result=await owner.client.from(table).insert({id,user_id:owner.id,version:1,data:{id,...data}});
    expect(result.error).toBeNull();
  };
  await seed("app_settings","settings",{planName:"Synthetischer Familienplan",childName:"Test",accountType:"parent",currency:"EUR",contributionY1:120,contributionY2:120,vwceReturn:.05,safeReturn:.015,inflationRate:.02,bufferPct:.1,endMode:"flexible",startDate:"2026-08-01",endDate:"2042-08-01",latestVwcePrice:0,latestPriceDate:"",trackInAppCash:false,onboardingDone:true,disclaimerAccepted:true,createdAt:now,updatedAt:now});
  const tx=(id:string,isin:string,quantity:number,unitPrice:number)=>({id,date,type:"buy_security",amount:quantity*unitPrice,instrumentIsin:isin,quantity,unitPrice,fee:0,tax:0,notes:"",createdAt:now,updatedAt:now,source:"manual"});
  await seed("transactions","mu4-vwce",tx("mu4-vwce","IE00BK5BQT80",2,100));
  await seed("transactions","mu4-vall",tx("mu4-vall","IE000VAHT5T0",10,5));
  await seed("goals","mu4-goal",{name:"Testziel",dueDate:"2042-08-01",amount:1000,mode:"nominal",baseYear:2026,inflationRate:0,bufferPct:0,urgency:"hard",protectedAmount:0,notes:"",createdAt:now,updatedAt:now});
  await seed("monthly_snapshots","mu4-month",{year:2026,month:11,totalValue:250,vwceValue:250,cashValue:0,contributed:250,withdrawn:0,createdAt:now,updatedAt:now});
  await seed("annual_checklists","mu4-check",{year:2026,items:[],createdAt:now,updatedAt:now});
  const membership={owner_user_id:owner.id,member_user_id:member.id};
  let releaseLink:string|null=null;
  if(release){const invite=await owner.client.rpc("vault_email_invite",{p_email:member.email});expect(invite.error).toBeNull();expect(invite.data).toMatch(/^[0-9a-f]{64}$/);releaseLink=invite.data as string;}
  else if(consent){const invite=await owner.client.rpc("vault_enrollment",{p_action:"invite",p_peer:member.id});expect(invite.error).toBeNull();expect(typeof invite.data).toBe("string");}
  else expect((await privileged.from("vault_memberships").insert({...membership,role:"member",status:"active",activated_at:now})).error).toBeNull();
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
  await ctx.addInitScript(()=>{if(!localStorage.getItem("vwce-locale"))localStorage.setItem("vwce-locale","de");});
  await ctx.route("**/data/quotes.json",r=>r.fulfill({json:{schemaVersion:2,generatedAt:now,quotes:[{instrumentIsin:"IE00BK5BQT80",currency:"EUR",price:100,asOf:date},{instrumentIsin:"IE000VAHT5T0",currency:"EUR",price:5,asOf:date}]}}));
  const page=await ctx.newPage();
  const writes:string[]=[];
  const consentWrites:string[]=[];
  const projectedReads:string[]=[];
  const rawReads:string[]=[];
  page.on("request",r=>{const path=new URL(r.url()).pathname; if(r.method()==="GET" && path==="/rest/v1/rpc/vault_member_projection")projectedReads.push(path); if(r.method()==="GET" && /\/rest\/v1\/(app_settings|goals|transactions|annual_checklists|monthly_snapshots)$/.test(path))rawReads.push(path);});
  page.on("request",r=>{if(r.url().includes("/rest/v1/")&&r.method()!=="GET"&&r.method()!=="HEAD"&&r.method()!=="OPTIONS"){if(consent&&["/rest/v1/rpc/vault_enrollment","/rest/v1/rpc/vault_accept_email_link"].includes(new URL(r.url()).pathname)&&r.method()==="POST")consentWrites.push(r.method());else writes.push(r.method());}});
  async function signIn(p:Page,email:string){
    await p.goto(base);
    // The dev-only exception must be present before a real browser Auth request.
    const policy=await p.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    const connect=policy?.split(";").find(d=>d.trim().startsWith("connect-src "))?.trim();
    expect(connect).toBe("connect-src 'self' https://*.supabase.co wss://*.supabase.co http://127.0.0.1:54321");
    await p.locator("#email").fill(email);
    await p.locator("#password").fill(password);
    const [loginResponse]=await Promise.all([
      p.waitForResponse(r=>{const u=new URL(r.url());return u.origin===url && u.pathname==="/auth/v1/token" && r.request().method()==="POST";},{timeout:5000}),
      p.locator("form").getByRole("button",{name:"Anmelden",exact:true}).click(),
    ]);
    expect(loginResponse.status()).toBe(200);
  }
  const failures:string[]=[];
  page.on("pageerror",e=>failures.push(e.name+": "+e.message.slice(0,200)));
  page.on("response",r=>{const u=new URL(r.url());if(u.pathname.startsWith("/auth/v1/")||u.pathname.startsWith("/rest/v1/")) failures.push(r.request().method()+" "+u.pathname+" "+r.status());});
  page.on("requestfailed",r=>{const u=new URL(r.url());if(u.origin===url && (u.pathname.startsWith("/auth/v1/")||u.pathname.startsWith("/rest/v1/"))) failures.push("requestfailed "+r.method()+" "+u.pathname+" "+(r.failure()?.errorText??"unknown"));});
  page.on("console",m=>{if(/Content Security Policy/i.test(m.text())&&m.text().includes("127.0.0.1:54321"))failures.push("local Auth/REST blocked by CSP");});
  try {
    await signIn(page,member.email);
    if(consent){
      await expect(page.getByRole("heading",{name:"Familieneinladung",exact:true})).toBeVisible();
      if(release){
        await expect(page.getByRole("button",{name:"Einladung annehmen",exact:true})).toBeDisabled();
        await page.goto(base+"#family-invite="+releaseLink);
        await expect(page.getByRole("button",{name:"Einladung annehmen",exact:true})).toBeEnabled();
        expect(await page.evaluate(()=>location.hash)).not.toContain("family-invite=");
      }else await expect(page.getByText(owner.id,{exact:true})).toBeVisible();
      await expect(page.locator(".mu4-total,.set-wrap,.bottom-dock")).toHaveCount(0);
      expect(projectedReads).toEqual([]);expect(consentWrites).toEqual([]);expect(writes).toEqual([]);
      expect(await page.evaluate(async()=> (await indexedDB.databases()).some(db=>db.name==="quy_vwce_cho_be"||db.name==="quy_vwce_mu4_local_owner"))).toBe(false);
      await page.screenshot({path:info.outputPath("mu4-member-consent.png")});
      await page.getByRole("button",{name:"Einladung annehmen",exact:true}).click();
      await expect(page.getByText("Nur Lesen",{exact:true})).toBeVisible();
      expect(consentWrites).toEqual(["POST"]);
      console.log("PASS actual recipient explicitly accepts before read-only app");
    }
    await expect(page.getByText("Nur Lesen",{exact:true})).toBeVisible();
    console.log("PASS real browser password Auth HTTP 200 and German member view");
  } catch(e) {
    console.log("MU4 login diagnostics",JSON.stringify(failures),await page.locator("body").innerText());
    throw e;
  }
  await expect(page.getByText("Synthetischer Familienplan",{exact:true})).toBeVisible();
  await expect(page.locator(".mu4-total")).toContainText("250,00");
  await expect(page.locator(".ovb2-summary .ovb2-hero .mu4-total")).toBeVisible();
  await expect(page.locator(".ovb2-comp")).toContainText("Eingezahlt");
  await expect(page.locator(".ovb2-comp")).toContainText("250,00");
  await expect(page.locator(".mu4-tabs button svg")).toHaveCount(4);
  if(projected){
    // Regression: hold a periodic projection response open and verify the
    // previously authorized view remains mounted, including navigation.
    const projectionPattern="**/rest/v1/rpc/vault_member_projection?*";
    let releaseRefresh:()=>void=()=>{};
    const holdRefresh=new Promise<void>(resolve=>{releaseRefresh=resolve;});
    await ctx.route(projectionPattern,async route=>{await holdRefresh;await route.continue();});
    try{
      await page.waitForRequest(r=>new URL(r.url()).pathname==="/rest/v1/rpc/vault_member_projection",{timeout:10000});
      // Let the browser render while the automatic read is still in flight.
      await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await expect(page.locator(".mu4-total")).toContainText("250,00");
      await expect(page.locator(".mu4-tabs")).toBeVisible();
    }finally{releaseRefresh();await ctx.unroute(projectionPattern);}
    console.log("PASS automatic revalidation preserves the authorized snapshot");
    // A missing/failed RPC may not silently fall back to broad raw owner data.
    await ctx.route("**/rest/v1/rpc/vault_member_projection?*",r=>r.fulfill({status:403,json:{code:"42501"}}));
    await page.getByRole("button",{name:"Erneut prüfen",exact:true}).click();
    await expect(page.locator(".mu4-total,.mu4-tabs")).toHaveCount(0);
    expect(rawReads).toEqual([]);
    await ctx.unroute("**/rest/v1/rpc/vault_member_projection?*");
    await page.getByRole("button",{name:"Erneut prüfen",exact:true}).click();
    await expect(page.locator(".mu4-total")).toContainText("250,00");
    console.log("PASS projected RPC failure clears UI without raw fallback");
  }
  await expect(page.getByRole("heading",{name:"VWCE",exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"VALL",exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("mu4-member-overview.png")});
  await page.getByRole("button",{name:"Verlauf",exact:true}).click();
  await expect(page.locator(".ct-trades h2")).toBeVisible();
  await expect(page.locator(".ct-trades .ct-events li")).toHaveCount(2);
  await expect(page.locator(".ct-event-note")).toHaveCount(0);
  await page.screenshot({path:info.outputPath("mu4-member-history.png")});
  await page.getByRole("button",{name:"Simulation",exact:true}).click();
  await page.getByTestId("simulation-projection-details").locator("summary").first().click();
  await page.getByTestId("simulation-etf-details").locator("summary").first().click();
  await expect(page.getByTestId("simulation-growth-chart")).toBeVisible();
  await expect(page.getByTestId("simulation-hero-amount")).not.toHaveText("—");
  await expect(page.locator("#sim-quick-monthly")).toHaveValue("120");
  await expect(page.locator(".sim-save-cta")).toHaveCount(0);
  const before=await page.getByTestId("simulation-hero-amount").innerText();
  await page.locator("#sim-quick-monthly").fill("200");
  await expect(page.getByTestId("simulation-hero-amount")).not.toHaveText(before);
  await page.locator("#sim-quick-monthly").fill("120");
  await page.screenshot({path:info.outputPath("mu4-member-simulation.png")});
  await page.getByRole("button",{name:"Ziele",exact:true}).click();
  await expect(page.getByText("Testziel",{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("mu4-member-goals.png")});
  await page.evaluate(()=>localStorage.setItem("vwce-locale","vi"));
  await page.reload();
  await expect(page.getByText("Chỉ xem",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Tổng quan",exact:true})).toBeVisible();
  await expect(page.locator(".mu4-total")).toContainText("250");
  await page.getByRole("button",{name:"Mục tiêu",exact:true}).click();
  await expect(page.getByText("Testziel",{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("mu4-member-goals-vi.png")});
  await page.evaluate(()=>localStorage.setItem("vwce-locale","de"));
  await page.reload();
  console.log("PASS German and Vietnamese member views");
  for(const hash of ["#/settings","#/transactions","#/notfallmappe","#/goals"]){
    await page.goto(base+hash);
    await expect(page.getByText("Nur Lesen",{exact:true})).toBeVisible();
    await expect(page.locator(".mu4-tabs")).toBeVisible();
    await expect(page.locator(".set-wrap,.tx-ledger-workspace,.bottom-dock,.mu3-panel")).toHaveCount(0);
    await expect(page.getByRole("button",{name:/Einladung|löschen|hinzufügen|bearbeiten|wiederherstellen|exportieren/i})).toHaveCount(0);
  }
  // Member never opens the legacy writable owner database, even on deep links.
  expect(await page.evaluate(async()=> (await indexedDB.databases()).some(db=>db.name==="quy_vwce_cho_be"||db.name==="quy_vwce_mu4_local_owner"))).toBe(false);
  expect(writes).toEqual([]);
  if(projected){expect(projectedReads.length).toBeGreaterThanOrEqual(4);expect(rawReads).toEqual([]);console.log("PASS projected member UI used GET RPC only; no raw owner entity reads");}
  else {expect(projectedReads).toEqual([]);}
  console.log("PASS real member app overview, ETFs, history, simulation, goals, deep links; no writable store or REST mutations");
  const tables=["app_settings","goals","transactions","annual_checklists","monthly_snapshots"];
  const ids=["settings","mu4-goal","mu4-vwce","mu4-check","mu4-month"];
  for(let i=0;i<tables.length;i++){
    const table=tables[i],id=ids[i];
    const before=await owner.client.from(table).select("*").eq("user_id",owner.id).eq("id",id).single();
    expect(before.error).toBeNull();
    expect((await member.client.from(table).select("id").eq("user_id",owner.id).eq("id",id)).data).toHaveLength(projected?0:1);
    expect((await member.client.from(table).insert({id:"forged",user_id:owner.id,version:1,data:{id:"forged"}})).error?.code).toBe("42501");
    const patch=await member.client.from(table).update({data:{id,forged:true}}).eq("user_id",owner.id).eq("id",id).select();
    expect(patch.error?.code==="42501"||patch.data?.length===0).toBe(true);
    const del=await member.client.from(table).delete().eq("user_id",owner.id).eq("id",id).select();
    expect(del.error?.code==="42501"||del.data?.length===0).toBe(true);
    const after=await owner.client.from(table).select("*").eq("user_id",owner.id).eq("id",id).single();
    expect(after.data).toEqual(before.data);
  }
  const promote=await member.client.from("vault_memberships").update({role:"admin"}).match(membership).select();
  expect(promote.error?.code==="42501"||promote.data?.length===0).toBe(true);
  console.log("PASS five entity tables deny member INSERT/UPDATE/DELETE and self-promotion; exact owner rows unchanged");
  await page.getByRole("button",{name:"Übersicht",exact:true}).click();
  await seed("transactions","mu4-owner-new",tx("mu4-owner-new","IE000VAHT5T0",2,5));
  await page.getByRole("button",{name:"Erneut prüfen",exact:true}).click();
  await expect(page.locator(".mu4-total")).toContainText("260,00");
  console.log("PASS owner write reflected by next member refresh");
  await ctx.setOffline(true);
  await page.getByRole("button",{name:"Erneut prüfen",exact:true}).click();
  await expect(page.locator(".mu4-total,.mu4-holdings,.mu4-tabs")).toHaveCount(0);
  expect(writes).toEqual([]);
  console.log("PASS offline refresh fails closed without writable owner store");
  await ctx.setOffline(false);
  await page.reload();
  await expect(page.locator(".mu4-total")).toContainText("260,00");
  const rev=await owner.client.from("vault_memberships").update({status:"revoked"}).match(membership).select();
  expect(rev.error).toBeNull();expect(rev.data?.[0]?.status).toBe("revoked");
  expect((await member.client.auth.getUser(member.token)).error).toBeNull();
  expect((await member.client.from("transactions").select("id").eq("user_id",owner.id)).data).toHaveLength(0);
  await expect(page.getByText(/Vault nicht verfügbar oder Zugriff widerrufen/)).toBeVisible({timeout:15000});
  await expect(page.locator(".mu4-total,.mu4-holdings,.mu4-tabs")).toHaveCount(0);
  await page.screenshot({path:info.outputPath("mu4-member-revoked.png")});
  await page.reload();
  await expect(page.getByText(/Kein freigegebener Zugriff/)).toBeVisible();
  await expect(page.locator(".mu4-total,.set-wrap,.bottom-dock")).toHaveCount(0);
  expect(writes).toEqual([]);
  console.log("PASS old member JWT valid but owner rows denied; visible member snapshot cleared, reload locked");
  await page.getByRole("button",{name:"Abmelden",exact:true}).click();
  await expect(page.locator("#email")).toBeVisible();
  await signIn(page,owner.email);
  await expect(page.locator(".app-layout,.onboarding")).toBeVisible({timeout:20000});
  await expect(page.getByText("Nur Lesen",{exact:true})).toHaveCount(0);
  expect((await owner.client.from("transactions").select("id").eq("user_id",owner.id)).data).toHaveLength(3);
  console.log("PASS owner normal app mounts after member logout; owner three transactions preserved");
  if(consent){
    const start=page.getByRole("button",{name:"Starten",exact:true});
    if(await start.isVisible())await start.click();
    let mailCalls=0;
    await ctx.route("**/functions/v1/family-invite-mail",async route=>{mailCalls++;await route.abort();});
    await page.goto(base+"#/settings");
    await page.getByRole("button",{name:"Familienfreigabe",exact:true}).click();
    const panel=page.getByRole("region",{name:"Familienfreigabe"});
    await expect(panel).toBeVisible({timeout:15000});
    await expect(panel.getByText(/Automatischer Versand|Chưa cấu hình gửi tự động|Einladung per E-Mail|Mời qua email|Versand angenommen/i)).toHaveCount(0);
    await expect(panel.getByRole("button",{name:/^Einladung (erneut )?senden$|^Gửi (lại )?lời mời$/i})).toHaveCount(0);
    if(release){
      // Existing assigned-but-revoked account must be removable, not merely hidden.
      await expect(panel.getByText("Zugeordnetes Konto")).toBeVisible();
      await expect(panel.getByLabel("E-Mail des Mitglieds")).toHaveValue(member.email);
      await page.screenshot({path:info.outputPath("mu4-member-before-remove.png")});
      expect((await member.client.rpc("vault_remove_family_member",{p_member:member.id})).error?.code).toBe("42501");
      expect((await owner.client.rpc("vault_remove_family_member",{p_member:owner.id})).error?.code).toBe("42501");
      expect((await privileged.rpc("vault_remove_family_member",{p_member:member.id})).error).not.toBeNull();
      expect((await member.client.rpc("vault_family_slot")).data).toBeNull();
      await panel.getByRole("button",{name:"Mitglied entfernen",exact:true}).click();
      await panel.getByRole("button",{name:"Entfernen bestätigen",exact:true}).click();
      await expect(panel.getByText("Kein Mitglied",{exact:true})).toBeVisible();
      await expect(panel.getByLabel("E-Mail des Mitglieds")).toHaveValue("");
      const empty=await owner.client.rpc("vault_family_slot");
      expect(empty.error).toBeNull();expect(empty.data).toEqual({memberId:null,email:null,status:null,expiresAt:null});
      expect((await owner.client.rpc("vault_family_peer")).data).toBeNull();
      expect((await owner.client.rpc("vault_assigned_recipient_email")).data).toBeNull();
      expect((await member.client.rpc("vault_family_scope")).data).toEqual([]);
      expect((await owner.client.rpc("vault_family_scope")).data?.[0]?.kind).toBe("owner");
      await page.reload();
      await expect(page.locator(".app-layout")).toBeVisible({timeout:20000});
      try{await expect(page.getByRole("button",{name:"Familienfreigabe",exact:true})).toBeVisible({timeout:15000});}catch(error){
        console.log("Family reload diagnostic",JSON.stringify({route:new URL(page.url()).hash,body:(await page.locator("body").innerText()).slice(0,2500)}));throw error;
      }
      await page.getByRole("button",{name:"Familienfreigabe",exact:true}).click();
      await expect(panel.getByText("Kein Mitglied",{exact:true})).toBeVisible();
      await expect(panel.getByLabel("E-Mail des Mitglieds")).toHaveValue("");
      await page.screenshot({path:info.outputPath("mu4-member-after-remove-reload.png")});
      console.log("PASS assigned member removed on server; blank email persists across full app reload; owner preserved");
      const replacement=await identity("replacement");
      await expect(panel.getByLabel("E-Mail des Mitglieds")).toBeEditable();
      await panel.getByLabel("E-Mail des Mitglieds").fill(replacement.email);
      const send=panel.getByRole("button",{name:"Einladungslink erstellen",exact:true});
      await ctx.route("**/rest/v1/rpc/vault_email_invite",r=>r.fulfill({status:429,json:{code:"PT429"}}));
      await send.click();
      await expect(panel.getByRole("alert")).toContainText("10 Sekunden");
      await expect(panel.getByLabel("E-Mail des Mitglieds")).toHaveValue(replacement.email);
      await expect(send).toBeDisabled();
      await expect(send).toBeEnabled({timeout:15000});
      await ctx.unroute("**/rest/v1/rpc/vault_email_invite");
      console.log("PASS HTTP 429 keeps invitation form and recipient available");
      await send.click();
      const link=panel.getByLabel("Einladungslink",{exact:true});
      await expect(link).toBeVisible();
      const href=await link.inputValue();
      expect(href).toMatch(/#family-invite=[0-9a-f]{64}$/);
      expect(mailCalls).toBe(0);
      expect((await owner.client.rpc("vault_family_peer")).data).toBe(replacement.id);
      expect((await owner.client.rpc("vault_email_invite",{p_email:member.email})).error?.code).toBe("42501");
      expect((await member.client.rpc("vault_accept_email_link",{p_owner:owner.id,p_secret:href.split("=").at(-1)})).error?.code).toBe("42501");
      await page.screenshot({path:info.outputPath("mu4-member-owner-invite.png")});
      const recipientContext=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
      try{
        await recipientContext.addInitScript(()=>localStorage.setItem("vwce-locale","de"));
        await recipientContext.route("**/data/quotes.json",r=>r.fulfill({json:{schemaVersion:2,generatedAt:now,quotes:[{instrumentIsin:"IE00BK5BQT80",currency:"EUR",price:100,asOf:date},{instrumentIsin:"IE000VAHT5T0",currency:"EUR",price:5,asOf:date}]}}));
        const rp=await recipientContext.newPage();
        await rp.goto(href);
        await rp.locator("#email").fill(replacement.email);
        await rp.locator("#password").fill(password);
        await rp.locator("form").getByRole("button",{name:"Anmelden",exact:true}).click();
        await rp.getByRole("button",{name:"Einladung annehmen",exact:true}).click();
        await expect(rp.getByText("Nur Lesen",{exact:true})).toBeVisible({timeout:15000});
        await panel.getByRole("button",{name:"Erneut laden",exact:true}).click();
        await expect(panel.getByText("Aktiv · Nur lesen",{exact:true})).toBeVisible();
        await page.screenshot({path:info.outputPath("mu4-member-before-active-remove.png")});
        await panel.getByRole("button",{name:"Mitglied entfernen",exact:true}).click();
        await panel.getByRole("button",{name:"Entfernen bestätigen",exact:true}).click();
        await expect(panel.getByText("Kein Mitglied",{exact:true})).toBeVisible();
        await expect(rp.getByText(/Vault nicht verfügbar oder Zugriff widerrufen/)).toBeVisible({timeout:15000});
        expect((await replacement.client.rpc("vault_member_projection",{p_owner:owner.id,p_domain:"transactions",p_offset:0,p_limit:10})).error?.code).toBe("42501");
        expect((await replacement.client.rpc("vault_accept_email_link",{p_owner:owner.id,p_secret:href.split("=").at(-1)})).error?.code).toBe("42501");
      }finally{await recipientContext.close();}
      await page.reload();
      await expect(page.locator(".app-layout")).toBeVisible({timeout:20000});
      await expect(page.getByRole("button",{name:"Familienfreigabe",exact:true})).toBeVisible({timeout:15000});
      await page.getByRole("button",{name:"Familienfreigabe",exact:true}).click();
      await expect(panel.getByText("Kein Mitglied",{exact:true})).toBeVisible();
      await expect(panel.getByLabel("E-Mail des Mitglieds")).toHaveValue("");
      await page.screenshot({path:info.outputPath("mu4-member-after-active-remove-reload.png")});
      expect((await owner.client.from("transactions").select("id").eq("user_id",owner.id)).data).toHaveLength(3);
      console.log("PASS manual add existing verified account, consent, active removal, old link denied, reload empty, ledger unchanged and no email transport");
    }else{
      await expect(panel.getByLabel("Meine Konto-ID")).toHaveValue(owner.id);
      await panel.getByLabel("Konto-ID des Mitglieds").fill(member.id);
      await panel.getByRole("button",{name:"Einladung erstellen",exact:true}).click();
      await expect(panel.getByText("Zustimmung ausstehend")).toBeVisible();
      await page.screenshot({path:info.outputPath("mu4-member-owner-invite.png")});
      const invited=await owner.client.from("vault_memberships").select("status").match(membership).single();
      expect(invited.data?.status).toBe("invited");
      await panel.getByRole("button",{name:"Einladung stornieren",exact:true}).click();
      await panel.getByRole("button",{name:"Stornierung bestätigen",exact:true}).click();
      await expect(panel.getByText("Zustimmung ausstehend")).toHaveCount(0);
      const revoked=await owner.client.from("vault_memberships").select("status").match(membership).single();
      expect(revoked.data?.status).toBe("revoked");
    }
    expect(mailCalls).toBe(0);
    console.log("PASS family settings contains no obsolete mail UI and makes zero family mail requests");
    console.log("PASS actual owner creates and revokes invitation in Settings");
  }
  await ctx.close();
});
