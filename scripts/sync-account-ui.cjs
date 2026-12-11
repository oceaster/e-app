'use strict';
// The launcher site owns the shared account UI. Desktop/server packages need local
// copies for their CSP and offline startup; this manifest generates those copies.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const args=process.argv.slice(2);
const option=name=>{const at=args.indexOf(name);return at<0?null:args[at+1];};
const source=option('--source'),corporate=option('--corporate'),server=option('--server');
if(!source||!corporate)throw Error('Usage: node scripts/sync-account-ui.cjs --source LAUNCHER_CHECKOUT --corporate CORPORATE_CHECKOUT [--server SERVER_CHECKOUT]');
const app=path.resolve(__dirname,'..');
const components=['account-client.mjs','account-control.mjs','account-control.css','account/account.css','company-auth.mjs','company-profile.mjs','signin-options.mjs','theme-publish.mjs','user-settings.mjs','wait-feedback.mjs'];
const copy=(from,to)=>{fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(from,to);};
for(const name of components){
 const from=path.join(source,'site',name);
 copy(from,path.join(app,'desktop/vendor/account-ui',name));
 if(server)copy(from,path.join(server,'api/profile_assets',name));
}
copy(path.join(source,'desktop/profile.cjs'),path.join(app,'desktop/vendor/account-ui/profile.cjs'));
for(const [from,to] of [
 ['account-control.mjs','account-control.mjs'],
 ['account/account.css','account/account.css'],
 ['signin-options.mjs','signin-options.mjs'],
 ['account-control.css','theme/account-control.css'],
 ['launcher-light.css','theme/launcher-light.css'],
 ['launcher-light-adapter.css','theme/launcher-light-adapter.css'],
 ['launcher-bindings.css','theme/launcher-bindings.css'],
]){
 copy(path.join(source,'site',from),path.join(app,'desktop/vendor/launcher',to));
 if(server&&from==='account/account.css')copy(path.join(source,'site',from),path.join(server,'api/profile_assets',from));
}
// The corporate header is a host adapter, not a second account component. Rebase
// its only asset URL for the packaged header's asset directory.
const adapter=fs.readFileSync(path.join(corporate,'site/account-control.css'),'utf8').replaceAll('url(assets/ec-logo.svg)','url(ec-logo.svg)');
fs.writeFileSync(path.join(app,'desktop/vendor/launcher/site/account-control.css'),adapter);
copy(path.join(source,'site/assets/ec-logo.svg'),path.join(app,'desktop/vendor/launcher/site/ec-logo.svg'));
const hash=filename=>crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
const header=path.join(app,'desktop/vendor/launcher/site');
fs.writeFileSync(path.join(header,'SHA256SUMS'),['account-control.css','ec-logo.svg'].map(name=>hash(path.join(header,name))+'  '+name+'\n').join(''));
const ui=path.join(app,'desktop/vendor/account-ui');
fs.writeFileSync(path.join(ui,'SHA256SUMS'),[...components,'profile.cjs'].sort().map(name=>hash(path.join(ui,name))+'  '+name+'\n').join(''));
const manifest=path.join(app,'desktop/vendor/launcher/VENDORED.sha256');
fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace(/^([a-f0-9]{64})(\s+)(desktop\/\S+)(.*)$/gm,(_line,_old,gap,name,tail)=>hash(path.join(app,name))+gap+name+tail));
console.log('Synchronized account components and regenerated snapshot hashes.');
