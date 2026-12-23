// Execute the real administrator click handlers with a simulated browser DOM and API.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const part=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert.ok(i>=0&&j>i);return src.slice(i,j);};
for(const id of ['adminActivateDirect','adminCreateCode','existingLicenseUser','checkDirectLicense','confirmExistingActivation']){
 assert.equal((src.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
}
const elements=new Map();
function element(id){
 if(!elements.has(id)){
  const classes=new Set(),node={id,value:'',textContent:'',innerHTML:'',disabled:false,open:false,classList:{add(x){classes.add(x)},remove(x){classes.delete(x)},contains(x){return classes.has(x)},toggle(x,b){if(b===undefined)b=!classes.has(x);if(b)classes.add(x);else classes.delete(x)}},reset(){},focus(){},showModal(){this.open=true},close(){this.open=false}};
  elements.set(id,node);
 }
 return elements.get(id);
}
element('adminLicenseUser').value='umkmtest';
element('adminLicenseDays').value='30';element('adminLicensePlan').value='Basic';
let requests=[],responses=[],confirmation=true;
const ctx=vm.createContext({
 $:element,Date,console,encodeURIComponent,escapeHtml:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
 feedback:(id,message)=>{element(id).textContent=message},toast:()=>{},confirm:()=>confirmation,displayDate:x=>String(x),
 currentRole:'admin',onlineLicenses:[],accounts:{users:[{id:'a',username:'umkmtest',businessName:'UMKM Test',status:'approved'}]},
 refreshAdmin:async()=>{},renderAdminIssuedLicenses:()=>{},
 handleAdminLicenseSubmit:null,handleAdminIssuedLicenseAction:null,
 api:async(path,method,payload)=>{requests.push({path,method,payload});return responses.shift();}
});
vm.runInContext(part('  function syncDirectActivationButton(){','  handleUserAdminAction=async e=>'),ctx);
const submit=direct=>ctx.handleAdminLicenseSubmit({preventDefault(){},submitter:{dataset:{direct:String(direct)}}});
vm.runInContext('syncDirectActivationButton()',ctx);
assert.equal(element('adminActivateDirect').disabled,false);
element('adminLicenseUser').value='';vm.runInContext('syncDirectActivationButton()',ctx);
assert.equal(element('adminActivateDirect').disabled,true);
await submit(true);assert.equal(requests.length,0);
element('adminLicenseUser').value='umkmtest';
confirmation=false;await submit(true);assert.equal(requests.length,0);confirmation=true;
responses.push({license:{id:'direct1',status:'active',plan:'Basic',days:30,activatedBy:'umkmtest',assignedUsername:'umkmtest',expiresAt:1234,code:'MFIN-••••-ABCDEF'},activated:true});
await submit(true);
assert.equal(requests[0].payload.activateNow,true);
assert.equal(requests[0].payload.assignedUsername,'umkmtest');
assert.ok(element('copyGeneratedLicense').classList.contains('hidden'));
assert.match(element('adminLicenseGeneratedCode').textContent,/@umkmtest/);
assert.doesNotMatch(element('adminLicenseGeneratedCode').textContent,/MFIN-/);
responses.push({license:{id:'old',status:'unused',code:'MFIN-TEST-CODE',plan:'Basic'}});
await submit(false);
assert.equal(requests[1].payload.activateNow,false);
assert.equal(element('copyGeneratedLicense').classList.contains('hidden'),false);
assert.equal(element('adminLicenseGeneratedCode').textContent,'MFIN-TEST-CODE');
// Frontend must not report a successful activation with an outdated backend.
responses.push({license:{id:'old2',status:'unused',code:'MFIN-OLD-SERVER',plan:'Basic'}});
await submit(true);
assert.match(element('adminLicenseFeedback').textContent,/belum mendukung/);
const unused={id:'unused-1',status:'unused',plan:'Pro',days:90,assignedUsername:'umkmtest',code:'MFIN-••••-123456'};
ctx.unused=unused;
vm.runInContext('openExistingActivation(unused)',ctx);
assert.equal(element('directExistingLicenseModal').open,true);
assert.equal(element('existingLicenseUser').value,'umkmtest');
responses.push({license:{...unused,status:'active',activatedBy:'umkmtest',expiresAt:5678}});
await vm.runInContext('confirmExistingActivation({preventDefault(){}})',ctx);
assert.equal(requests.at(-1).path,'/api/admin/licenses/unused-1/activate');
assert.equal(element('directExistingLicenseModal').open,false);
ctx.currentRole='user';
const count=requests.length;await submit(true);assert.equal(requests.length,count);
// Temporary login prompts for replacement without accepting a workspace session.
let accepted=0,cleared=0,recoveryOpened=0;
Object.assign(ctx,{
 handleLogin:null,
 clearSessionUI:()=>cleared++,
 showRegistration:()=>{},
 toggleLoginRole:()=>{},
 openUserRecoveryForm:()=>recoveryOpened++,
 acceptSession:async()=>accepted++
});
const button={disabled:false};element('loginForm').querySelector=()=>button;
element('loginRole').value='user';element('loginUsername').value='umkmtest';element('loginPassword').value='MFIN-R-TEST-TEMPORARY';
vm.runInContext(part('  handleLogin=async e=>','  handleRegistration=async e=>'),ctx);
responses.push({requiresPasswordChange:true,username:'umkmtest'});
await ctx.handleLogin({preventDefault(){}});
assert.equal(cleared,1);assert.equal(recoveryOpened,1);assert.equal(accepted,0);
assert.equal(element('recoveryCode').value,'MFIN-R-TEST-TEMPORARY');assert.equal(element('loginPassword').value,'');
console.log('PASS: direct/issuance actions, account selection, confirmation, old server warning, existing license activation, admin-only actions and temporary credential login flow.');
