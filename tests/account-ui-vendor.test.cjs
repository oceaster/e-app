'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
test('the corporate account UI snapshot matches its upstream files and recorded hashes',()=>{
 const root=path.join(__dirname,'../desktop/vendor/account-ui');
 for(const line of fs.readFileSync(path.join(root,'SHA256SUMS'),'utf8').trim().split('\n')){
  const [hash,name]=line.split('  '),bytes=fs.readFileSync(path.join(root,name));
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),hash,name);
  const upstream=path.join(process.env.EASTER_SITE||'/root/easter-co-smp.github.io',name==='profile.cjs'?'desktop':'site',name);
  if(fs.existsSync(upstream))assert.ok(bytes.equals(fs.readFileSync(upstream)),name+' must stay upstream’s own implementation');
 }
});
