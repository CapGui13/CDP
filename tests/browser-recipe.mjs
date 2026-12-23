import assert from "node:assert/strict";
import {chromium} from "playwright";
import AxeBuilder from "@axe-core/playwright";
import {mkdir,writeFile} from "node:fs/promises";
import {publicSnapshot} from "../src/publication.mjs";
// Real UI, synthetic data and a network boundary: no FFB/GitHub credentials.
const root=process.env.CDP_TEST_URL||"http://127.0.0.1:8765/";
const base=new URL(root);
assert.ok(["127.0.0.1","localhost","[::1]"].includes(base.hostname),"Recette réservée à un serveur local");
const rows=Array.from({length:3},(_,i)=>({session:1,center:i===2?"B":"A",score:70-i,players:[{license:"a"+i,name:"Fictif A"+i,series:"3P"},{license:"b"+i,name:"Fictif B"+i,series:"3P"}]}));
let fixtureId=0;
const fixture=publicSnapshot({completedSessions:[1],rows,previews:{},savedAt:"2026-11-26T20:00:00Z"},()=>String(++fixtureId));
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:950},serviceWorkers:"block"});
const external=[],errors=[],audits=[];
await context.route("**/*",route=>{
 const u=new URL(route.request().url());
 if(u.origin!==base.origin){external.push(u.origin);return route.abort();}
 if(u.pathname.endsWith("/data/published.json"))return route.fulfill({json:fixture});
 return route.continue();
});
await context.addInitScript(()=>{localStorage.setItem("cdp-ffb-refresh-v1","obsolete-test-token");localStorage.setItem("cdp-admin-token-v1","obsolete-test-token");});
const page=await context.newPage();
page.on("pageerror",e=>errors.push(e.message));
await mkdir("browser-report",{recursive:true});
try{
 await page.goto(root);await page.locator("#ranking tr").first().waitFor();
 const count=await page.locator("#ranking tr").count();assert.equal(count,3);
 const audit=async(name)=>{const a=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();audits.push({name,violations:a.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))});};
 assert.ok(await page.evaluate(()=>!localStorage.getItem("cdp-ffb-refresh-v1")&&!localStorage.getItem("cdp-admin-token-v1")));
 for(const id of ["navSeason","navTools","themeSwitch","installApp","advancedFilters","storagePanel","syncPanel","quickUpdate","exportMenu","resetFilters"])assert.ok(await page.locator("#"+id).isHidden(),id);
 await audit("classement");
 await page.locator("#search").fill("Fictif A1");assert.equal(await page.locator("#ranking tr").count(),1);
 await page.locator("#search").fill("");assert.equal(await page.locator("#ranking tr").count(),count);
 await page.locator("#sort-average").click();assert.match(await page.locator("#ranking tr").first().innerText(),/Fictif A0/);
 await page.locator("#sort-average").click();assert.match(await page.locator("#ranking tr").first().innerText(),/Fictif A2/);
 await page.locator("#publicSession").selectOption("1");assert.ok(await page.locator("#centerLabel").isVisible());
 await page.locator("#center").selectOption("A");assert.equal(await page.locator("#ranking tr").count(),2);
 await page.locator("#navQuotas").click();assert.ok(await page.locator("#quotaPanel").isVisible());assert.ok(await page.locator("#projectionTable h3").count()>0);await audit("qualifications");
 await page.locator("#projectionFinal").selectOption("2");assert.ok(await page.locator("#projectionTable h3").count()>0);
 await page.locator("#navProjection").click();assert.ok(await page.locator("#projectionPanel").isVisible());assert.match(await page.locator("#quotas").innerText(),/Projection sur 1\/6 séances validées/);await audit("projections");
 await page.locator("#navRanking").click();assert.equal(await page.locator("#center").inputValue(),"A");assert.equal(await page.locator("#ranking tr").count(),2);
 await page.locator("#publicSession").selectOption("all");assert.equal(await page.locator("#ranking tr").count(),count);
 assert.equal(await page.locator("#ranking .pair-name-static").count(),count);
 assert.equal(await page.locator("#ranking .pair-name-link").count(),0);
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:844});await page.screenshot({path:"browser-report/mobile-"+width+".png",fullPage:false});await audit("mobile "+width);
  assert.ok(await page.locator("#navRanking").isVisible());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1), "overflow "+width);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log("Recette Chromium : classement, filtres, tris, qualifications, projections et mobile ; zéro requête externe.");
}finally{
 await writeFile("browser-report/accessibilite.json",JSON.stringify({audits,errors,external},null,2));
 await browser.close();
}
