'use strict';
// The in-app payment page (desktop/payment.cjs), in real Electron, against a pretend payment site.
// Run: npm run test:payment
const {app,BrowserWindow,session}=require('electron');
const assert=require('node:assert/strict');
const {openPayment,closePayment,outcome,BAR}=require('../desktop/payment.cjs');
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const PAGE='<title>pay</title><body>card <a id=a href="https://pay.example/next">x</a>';
let count=0;
function serve(){
 session.fromPartition('payment-'+(++count)).protocol.handle('https',request=>{
  const url=new URL(request.url);
  if(url.pathname==='/redirect')return new Response(null,{status:303,headers:{location:'https://easter.company/payment-method/saved/'}});
  if(url.pathname==='/broken')return Response.error();
  return new Response(PAGE,{headers:{'content-type':'text/html'}});
 });
}
async function until(what,test){for(let n=0;n<100;n++){if(await test())return;await pause(50);}throw Error('timed out: '+what);}
app.whenReady().then(async()=>{
 assert.equal(outcome('https://launcher.easter.company/#instance-ready/cs_1'),'done');
 assert.equal(outcome('https://launcher.easter.company/#instance-cancelled'),'cancelled');
 assert.equal(outcome('https://easter.company/payment-method/unchanged/'),'cancelled');
 assert.equal(outcome('https://easter.company.evil.example/payment-method/saved/'),'');
 const window=new BrowserWindow({show:false,width:700,height:800});await window.loadURL('data:text/html,app');
 const open=path=>{serve();const answer=openPayment(window,'https://pay.example'+path);const view=window.contentView.children.at(-1);return {answer,view,page:view.webContents};};
 const loaded=page=>until('the page',()=>page.executeJavaScript('document.title==="pay"').catch(()=>false));

 let {answer,view,page}=open('/');await loaded(page);
 assert.equal(view.getBounds().y,BAR,'the app keeps its bar');
 window.setContentSize(500,600);await until('resize',()=>view.getBounds().width===500&&view.getBounds().height===600-BAR);
 assert.equal(await page.executeJavaScript('typeof require+typeof eServerSetup+typeof process'),'undefinedundefinedundefined','the page can reach nothing of ours');
 // Moving about its own site is fine; anything that is not a secure page is not.
 await page.executeJavaScript('document.querySelector("#a").click()',true);await until('next',()=>page.getURL()==='https://pay.example/next');await loaded(page);
 await page.executeJavaScript('location.href="http://pay.example/plain"');await pause(300);assert.equal(page.getURL(),'https://pay.example/next');
 // A bank's own window opens, and goes when the payment does.
 await page.executeJavaScript('window.open("https://bank.example/check");0',true);await until('bank window',()=>BrowserWindow.getAllWindows().length===2);
 await page.executeJavaScript('location.href="https://launcher.easter.company/#instance-ready/cs_1"').catch(()=>{});
 assert.equal(await answer,'done');assert.equal(window.contentView.children.length,0,'the page is gone');
 await until('bank window closed',()=>BrowserWindow.getAllWindows().length===1);

 ({answer,page}=open('/redirect'));assert.equal(await answer,'done','a redirect back counts');
 ({answer,page}=open('/'));await loaded(page);await page.executeJavaScript('location.href="https://launcher.easter.company/#instance-cancelled"').catch(()=>{});assert.equal(await answer,'cancelled');
 for(const way of ['open("https://easter.company/payment-method/unchanged/");0','location.href="https://easter.company/account/servers/#card-unchanged";0']){
  ({answer,page}=open('/'));await loaded(page);await page.executeJavaScript(way,true).catch(()=>{});assert.equal(await answer,'cancelled');
 }
 assert.equal(outcome('https://easter.company/account/servers/#card-saved'),'done');
 ({answer,page}=open('/'));await loaded(page);closePayment();assert.equal(await answer,'closed');
 ({answer}=open('/broken'));await assert.rejects(answer,/could not be opened/);
 ({answer,page}=open('/'));await loaded(page);window.destroy();assert.equal(await answer,'closed');
 console.log('payment journey ok');app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
app.on('window-all-closed',()=>{});
