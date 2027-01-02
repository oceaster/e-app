'use strict';
// My Servers and the shop are the website's own (corporate site, site/account/servers). The apps carry copies, because
// their pages load nothing from the network. Change them there, then:
//   node scripts/sync-servers.cjs --corporate CORPORATE_CHECKOUT
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const at=process.argv.indexOf('--corporate');
if(at<0||!process.argv[at+1])throw Error('Usage: node scripts/sync-servers.cjs --corporate CORPORATE_CHECKOUT');
const from=path.join(process.argv[at+1],'site/account/servers'),to=path.resolve(__dirname,'../desktop/vendor/servers');
fs.mkdirSync(to,{recursive:true});
const files={};
for(const name of ['badges.mjs','card.mjs','carousel.mjs','coupon.mjs','rack.mjs','shop.mjs','zones.mjs'])files[name]=fs.readFileSync(path.join(from,name),'utf8');
// One sheet, for the four places these are drawn here, without the rules for the website's own page.
files['servers.css']=['portal.css','rack.css','shop.css'].map(name=>fs.readFileSync(path.join(from,name),'utf8')).join('')
 .replace(/\/\* page:[\s\S]*?\/\* end page \*\/\n/g,'').replaceAll('#server-account',':is(#server-rack,#server-shop,#checkout-card,#checkout-coupon,#current-plan)')
 // The page's heading and its cards are the workspace's own elements.
 +fs.readFileSync(path.join(from,'cards.css'),'utf8').replaceAll('#server-account','.client-servers');
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
for(const [name,text] of Object.entries(files))fs.writeFileSync(path.join(to,name),text);
fs.writeFileSync(path.join(to,'SHA256SUMS'),Object.entries(files).sort().map(([name,text])=>hash(text)+'  '+name+'\n').join(''));
console.log('Synchronized My Servers and the shop.');
