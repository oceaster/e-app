'use strict';
// PAYMENTS STAY IN THE APP (Owen, 2026-12-28). The payment company's own page is shown inside this
// window, under a bar the app draws, and closes by itself when it is finished. The card is typed on
// that page and never reaches the app: the page has no preload, no access to anything of ours, and
// a private session that is thrown away when it closes.
const {WebContentsView,Menu}=require('electron');
const {externalURL}=require('./security.cjs');
const {attachContextMenu}=require('./context-menu.cjs');
/** The height of the bar above the page, which desktop/shell.css draws. */
const BAR=56;
let opened=null,count=0;

/** What an address the page goes to means: the service returns people to its own site when they
 *  finish or give up (e-cloud api/instance_plans.py, INSTANCE_SUCCESS_URL and CARD_SAVED_URL). */
function outcome(value){
 let url;try{url=new URL(value);}catch{return '';}
 if(url.protocol!=='https:'||!/^(launcher\.|www\.)?easter\.company$/.test(url.hostname))return '';
 return /^#(instance-ready\/|card-saved$)/.test(url.hash)||/^\/payment-method\/saved\/?$/.test(url.pathname)?'done':'cancelled';
}
/** Show a payment page over `window`. Resolves to `done`, `cancelled` or `closed`. */
function openPayment(window,value){
 const address=externalURL(value);
 closePayment();
 return new Promise((resolve,reject)=>{
  const preferences={partition:'payment-'+(++count),sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false};
  const view=new WebContentsView({webPreferences:preferences}),contents=view.webContents;
  // The card form is a field a person pastes into: the same right-click menu as the app's windows.
  attachContextMenu(contents,{Menu,window});
  const place=()=>{const [width,height]=window.getContentSize();view.setBounds({x:0,y:BAR,width,height:Math.max(0,height-BAR)});};
  const children=new Set();
  let over=false;
  const finish=(answer,error)=>{
   if(over)return;over=true;opened=null;
   window.removeListener('resize',place);window.removeListener('closed',closed);
   for(const child of children)if(!child.isDestroyed())child.destroy();
   if(!window.isDestroyed())window.contentView.removeChildView(view);
   if(!contents.isDestroyed())contents.close();
   if(error)reject(error);else resolve(answer);
  };
  const closed=()=>finish('closed');
  const guard=(event,url)=>{
   const answer=outcome(url);
   if(answer){event.preventDefault();finish(answer);return;}
   try{externalURL(url);}catch{event.preventDefault();}
  };
  contents.session.setPermissionRequestHandler((_,permission,done)=>done(false));
  contents.on('will-navigate',event=>guard(event,event.url));
  contents.on('will-redirect',event=>{if(event.isMainFrame)guard(event,event.url);});
  // However else it got there, a page of our own never stays in this window.
  contents.on('did-navigate',(_,url)=>{const answer=outcome(url);if(answer)finish(answer);});
  // A bank's check may open its own small window. It shares the page's private session.
  contents.setWindowOpenHandler(({url})=>{
   const answer=outcome(url);
   if(answer){setImmediate(finish,answer);return {action:'deny'};}
   try{if(url!=='about:blank')externalURL(url);}catch{return {action:'deny'};}
   return {action:'allow',overrideBrowserWindowOptions:{parent:window,width:520,height:720,autoHideMenuBar:true,webPreferences:preferences}};
  });
  contents.on('did-create-window',child=>{children.add(child);child.setMenu(null);child.webContents.setWindowOpenHandler(()=>({action:'deny'}));child.on('closed',()=>children.delete(child));});
  contents.on('did-fail-load',(_,code,__,___,mainFrame)=>{if(mainFrame&&code!==-3)finish('',Error('The payment page could not be opened. Check your connection and try again.'));});
  opened={finish};
  place();window.contentView.addChildView(view);window.on('resize',place);window.on('closed',closed);
  contents.loadURL(address).then(()=>{if(!over)contents.focus();},()=>{});
 });
}
function closePayment(){opened?.finish('closed');}
module.exports={openPayment,closePayment,outcome,BAR};
