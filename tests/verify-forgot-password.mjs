// Forgot-password-by-email: runs the REAL handler code extracted from server.ts against an in-memory user table.
// Run: npm run test:forgot
import { transformSync } from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
const s=fs.readFileSync('server.ts','utf8');
const a=s.indexOf('const PASSWORD_RESET_TTL_MS'), b=s.indexOf("app.post('/api/auth/recovery-code'");
let block=s.slice(a,b);
const consume=s.slice(s.indexOf('function consumeRateLimit'), s.indexOf('function getFriendRelationStatus'));
const js=transformSync(consume+block,{loader:'ts',target:'es2020'}).code;
const routes={};
const app={post:(p,h)=>routes[p]=h};
const db={users:{
 alice:{id:'u1',username:'alice',email:'Alice@Mail.com',passwordHash:'old',createdAt:'2025-01-01'},
 bob:{id:'u2',username:'bob',email:'bob@mail.com',passwordHash:'oldb',credentialReviewRequired:true,createdAt:'2025-01-01'}}};
const sent=[];
const env={...process.env,NODE_ENV:'development'};
let fetchImpl=async()=>({ok:true});const fetchStub=null;const ctxSetFetch=f=>{fetchImpl=async(...a)=>f(...a)};
const logs=[];
const ctx={app,db,prodDb:{},crypto,process:{env},console:{log:(m)=>logs.push(m)},fetch:(...a)=>fetchImpl(...a),
 isLockedAccountUsername:()=>false,isTestDbRequest:()=>true,hydrateSingleProductionUserFromSupabase:async()=>null,
 hashPasswordScrypt:p=>'scrypt:'+p,ensureUserFields:()=>{},saveDatabase:()=>{},syncProductionUserToSupabase:async()=>{},Buffer,Map,Date};
new Function(...Object.keys(ctx),js)(...Object.values(ctx));
const call=async(path,body,ip='1.1.1.1')=>{let out={};const res={status(c){out.status=c;return res},json(j){out.body=j;out.status=out.status||200;return res}};
 await routes[path]({body,headers:{'x-forwarded-for':ip},socket:{}},res);return out};
const ok=(n,c)=>{console.log((c?'PASS':'FAIL')+' '+n);if(!c)process.exitCode=1};
(async()=>{
 let r=await call('/api/auth/forgot-password',{email:'nope'});ok('bad email 400',r.status===400);
 r=await call('/api/auth/forgot-password',{email:'ghost@x.com'});ok('unknown email -> generic success',r.body.success===true&&logs.length===0);
 r=await call('/api/auth/forgot-password',{email:'bob@mail.com'});ok('review-required account not resettable (generic, no code)',r.body.success===true&&logs.length===0);
 r=await call('/api/auth/forgot-password',{email:'ALICE@mail.com'});ok('known email (case-insens) ok',r.body.success===true&&logs.length===1);
 const code=logs[0].match(/: (\d{6})$/)[1];
 r=await call('/api/auth/reset-password',{email:'alice@mail.com',code:'000000',newPassword:'newpass1'});ok('wrong code rejected',r.status===400&&db.users.alice.passwordHash==='old');
 r=await call('/api/auth/reset-password',{email:'alice@mail.com',code,newPassword:'abc'});ok('short password rejected',r.status===400);
 r=await call('/api/auth/reset-password',{email:'alice@mail.com',code,newPassword:'newpass1'});ok('correct code resets password',r.body.success===true&&db.users.alice.passwordHash==='scrypt:newpass1');
 r=await call('/api/auth/reset-password',{email:'alice@mail.com',code,newPassword:'another1'});ok('code is single-use',r.status===400&&db.users.alice.passwordHash==='scrypt:newpass1');
 logs.length=0;
 db.users.carol={id:'u3',username:'carol',email:'carol@mail.com',passwordHash:'oldc',createdAt:'2025-02-01'};
 r=await call('/api/auth/forgot-password',{email:'carol@mail.com'},'3.3.3.3');
 const c1=logs[0].match(/: (\d{6})$/)[1];
 r=await call('/api/auth/forgot-password',{email:'carol@mail.com'},'3.3.3.3');ok('resend within 60s: no second code',logs.length===1);
 let rej=0;for(let i=0;i<5;i++){r=await call('/api/auth/reset-password',{email:'carol@mail.com',code:c1==='111111'?'222222':'111111',newPassword:'newpass1'},'3.3.3.4');if(r.status===400)rej++}
 ok('5 wrong guesses rejected',rej===5);
 r=await call('/api/auth/reset-password',{email:'carol@mail.com',code:c1,newPassword:'newpass1'},'3.3.3.4');ok('after 5 wrong attempts even the right code is dead',r.status===400&&db.users.carol.passwordHash==='oldc');
 // expiry
 logs.length=0;db.users.dave={id:'u4',username:'dave',email:'dave@mail.com',passwordHash:'oldd',createdAt:'2025-03-01'};
 await call('/api/auth/forgot-password',{email:'dave@mail.com'},'4.4.4.4');const c2=logs[0].match(/: (\d{6})$/)[1];
 const realNow=Date.now;Date.now=()=>realNow()+16*60*1000;
 r=await call('/api/auth/reset-password',{email:'dave@mail.com',code:c2,newPassword:'newpass1'},'4.4.4.5');Date.now=realNow;
 ok('expired code rejected (15 min)',r.status===400&&db.users.dave.passwordHash==='oldd');
 // production without email config => honest 503, no code kept
 env.NODE_ENV='production';db.users.erin={id:'u5',username:'erin',email:'erin@mail.com',passwordHash:'olde',createdAt:'2025-04-01'};
 r=await call('/api/auth/forgot-password',{email:'erin@mail.com'},'5.5.5.5');ok('production + e-mail not configured => 503',r.status===503);
 // Brevo configured: request goes to Brevo from the verified sender, the code is never in the API response
 env.BREVO_API_KEY='k';env.PASSWORD_RESET_FROM_EMAIL='فتّشها <me@gmail.com>';
 let sentTo=null;ctxSetFetch((u,o)=>{sentTo={u,b:JSON.parse(o.body)};return {ok:true}});
 r=await call('/api/auth/forgot-password',{email:'erin@mail.com'},'6.6.6.6');
 ok('Brevo: sends from the verified address; code only inside the e-mail',r.status===200&&sentTo&&sentTo.u.includes('brevo')&&sentTo.b.sender.email==='me@gmail.com'&&/\d{6}/.test(sentTo.b.htmlContent)&&!JSON.stringify(r.body).match(/\d{6}/));
})().then(() => {
  const auth = fs.readFileSync('src/screens/AuthScreen.tsx', 'utf8');
  const client = fs.readFileSync('src/services/supabaseClient.ts', 'utf8');
  ok('login screen has the forgot-password link and 2-step panel', auth.includes('forgot-password-link') && auth.includes('forgot-send-code') && auth.includes('forgot-reset-submit'));
  ok('client calls forgot-password / reset-password endpoints', client.includes('/api/auth/forgot-password') && client.includes('/api/auth/reset-password'));
});
