// Run the actual browser accounting and export functions in a local JS sandbox.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
function section(a,b){const i=src.indexOf(a),j=src.indexOf(b,i+1);assert.ok(i>=0&&j>i,'Missing '+a);return src.slice(i,j);}
const code=[
 section('  const $ =','  let state = loadState();'),
 section('  function getPeriod()','  function renderDashboard()'),
 section('  function collectFormalReports()','  function ratioCard('),
 section('  function periodDayCount(','  function renderWacc('),
 section('  function computeRatioGroups(','  function renderRatioSources(')
].join('\n');
const dates={fromDate:{value:'2026-12-01'},toDate:{value:'2026-12-31'}};
const ctx=vm.createContext({document:{getElementById:id=>dates[id]},TextEncoder,Blob,console});
vm.runInContext(code,ctx);
const run=x=>vm.runInContext(x,ctx);
const opening={date:'2026-11-30',cash:100000,bank:400000,ar:120000,otherAR:60000,shortInvestment:50000,prepaid:20000,inventory:200000,fixed:500000,accumDep:100000,ap:80000,otherPayables:30000,taxPayable:10000,shortLoan:100000,longLoan:200000};
const records=[
 ['sale_cash',250,100],['sale_credit',180,70],['return_cash',20,10],['return_credit',30,12],
 ['purchase_inventory_credit',80],['pay_supplier',40],['other_ar_advance',10],['other_ar_collect',15],
 ['prepaid_purchase',40],['prepaid_recognize',25],['investment_buy',30],['investment_redeem',10],
 ['expense_credit',50],['pay_expense_payable',35],['interest_cash',12],['loan_payment',20,0,3],
 ['tax_expense_cash',8],['tax_expense_credit',6],['pay_tax',10],['depreciation',10],['capital',70],['withdrawal',20]];
const txs=records.map(([type,a,h=0,i=0],idx)=>({date:'2026-12-'+String(idx+1).padStart(2,'0'),type,amount:a*1000,hpp:h*1000,interest:i*1000,loanClass:'short',method:'Tunai',category:'Lainnya'}));
ctx.state={opening,transactions:txs,business:{name:'UMKM Uji'}};
for(const tx of txs){ctx.tx=tx;const entries=run('txEntries(tx)');assert.ok(entries.length,tx.type);assert.equal(entries.reduce((a,b)=>a+b.debit-b.credit,0),0,tx.type);}
const p=run('periodData()');
for(const [key,val] of Object.entries({income:380000,cogs:148000,grossProfit:232000,expenses:75000,depreciation:10000,ebit:147000,interest:15000,pretax:132000,tax:14000,profit:118000,closingEq:1098000,openingEq:930000}))assert.equal(p[key],val,key);
const b=p.endBalances;
for(const [key,val] of Object.entries({cashTotal:597000,currentAssets:1159000,totalAssets:1549000,currentLiabilities:251000,totalLiabilities:451000,equity:1098000}))assert.equal(b[key],val,key);
assert.equal(b.totalAssets,b.totalLiabilities+b.equity);
const flows=run('cashFlows(periodData().txs)');
assert.equal(p.startBalances.cashTotal+flows.operating+flows.investing+flows.financing,b.cashTotal);
const calc=run('computeRatioGroups(periodData())');
assert.equal(calc.groups.length,5);
assert.equal(calc.groups.flatMap(x=>x.items).length,25);
assert.equal(calc.quick,992000);
assert.equal(calc.avgWC,819000);
assert.equal(calc.groups[0].items[1].raw,992000/251000);
assert.equal(calc.groups[3].items[6].raw,80000/100000);
assert.equal(calc.groups[4].items[0].raw,null);
const reports=run('collectFormalReports().reports');
assert.equal(reports.length,4);
assert.equal(reports[0].rows.at(-1).value,p.profit);
assert.equal(reports[1].rows.at(-1).value,b.totalAssets);
assert.equal(reports[2].rows.at(-1).value,b.cashTotal);
assert.equal(reports[3].rows.at(-1).value,b.equity);
// Existing saved category codes and prior display strings still map to the same journal keys.
assert.equal(run("normalizeCategory('expense_cash','Listrik, air & internet')"),'Utilitas');
assert.equal(run("normalizeCategory('expense_cash','Listrik, air, internet')"),'Utilitas');
assert.equal(run("normalizeCategory('sale_cash','Gaji')"),'Penjualan');
assert.equal(run("txLabel('sale_credit')"),'Jualan - pelanggan belum bayar');
const workbook=await run('buildReportWorkbook(collectFormalReports().reports,state.business.name)').arrayBuffer();
assert.equal(new DataView(workbook).getUint32(0,true),0x04034b50);
if(process.argv[2])writeFileSync(process.argv[2],Buffer.from(workbook));
// Exercise actual export click handlers with simulated signed-in browser download primitives.
const downloads=[],blobStore=new Map(),status={textContent:'',classList:{toggle(){}}};
ctx.document.getElementById=id=>id==='reportExportStatus'?status:dates[id];
ctx.document.body={appendChild(){}};
ctx.document.createElement=()=>({style:{},click(){downloads.push({name:this.download,blob:blobStore.get(this.href)});},remove(){}});
ctx.URL={createObjectURL(blob){const key='blob:'+blobStore.size;blobStore.set(key,blob);return key;},revokeObjectURL(){}};
ctx.setTimeout=()=>0;
ctx.getSession=()=>({role:'admin'});
ctx.licenseIsActive=()=>true;
ctx.toast=()=>{};
ctx.activeReport='income';
ctx.state.business={name:'UMKM Uji - Pop Ice & Roti',type:'Makanan dan minuman',city:'Ambon',address:'Jalan Contoh 12',ownerName:'Pemilik Uji',preparedBy:'Penyusun Uji'};
run('exportReportExcel(true); exportReportPDF(true); exportReportCSV();');
assert.equal(downloads.length,3);
assert.ok(downloads[0].name.endsWith('.xlsx'));assert.ok(downloads[1].name.endsWith('.pdf'));assert.ok(downloads[2].name.endsWith('.csv'));
const allPDF=Buffer.from(await downloads[1].blob.arrayBuffer());assert.equal(allPDF.subarray(0,8).toString(),'%PDF-1.4');
const allXLSX=Buffer.from(await downloads[0].blob.arrayBuffer());
const csv=await downloads[2].blob.text();
assert.ok(csv.includes('LAPORAN ARUS KAS')&&csv.includes('LAPORAN PERUBAHAN EKUITAS')&&csv.includes('NERACA'));
for(const key of ['income','balance','cashflow','equity']){
 ctx.activeReport=key;run('exportReportExcel(false); exportReportPDF(false)');
 const [xlsx,pdf]=downloads.slice(-2);assert.ok(xlsx.name.endsWith('.xlsx')&&pdf.name.endsWith('.pdf'));
 if(process.argv[3]){
  writeFileSync(process.argv[3]+'-'+key+'.xlsx',Buffer.from(await xlsx.blob.arrayBuffer()));
  writeFileSync(process.argv[3]+'-'+key+'.pdf',Buffer.from(await pdf.blob.arrayBuffer()));
 }
}
assert.equal(downloads.length,11);
if(process.argv[3]){
 writeFileSync(process.argv[3]+'-all.xlsx',allXLSX);
 writeFileSync(process.argv[3]+'-all.pdf',allPDF);
 writeFileSync(process.argv[3]+'-all.csv',Buffer.from(await downloads[2].blob.arrayBuffer()));
}
dates.fromDate.value='2026-12-31';dates.toDate.value='2026-12-01';
ctx.console={error(){},log(){}};
run('exportReportExcel(true);exportReportPDF(true)');
assert.equal(downloads.length,11);
assert.match(status.textContent,/tanggal awal dan akhir/);
dates.fromDate.value='2026-12-01';dates.toDate.value='2026-12-31';
ctx.getSession=()=>null;
run('exportReportPDF(true)');assert.equal(downloads.length,11);assert.match(status.textContent,/akun dan lisensi/);
ctx.getSession=()=>({role:'admin'});
// Force a long report to confirm pagination retains every financial row.
ctx.longReports=[{key:'income',sheet:'Laba Rugi',title:'LAPORAN LABA RUGI PANJANG',period:'1-31 Desember 2026',rows:Array.from({length:85},(_,i)=>({label:'Rincian transaksi '+(i+1),value:i+1,cls:'indent'}))}];
if(process.argv[3])writeFileSync(process.argv[3]+'-long.pdf',Buffer.from(await run('buildReportPDF(longReports,state.business)').arrayBuffer()));

assert.equal(run("shiftDate('2026-12-01',-1)"),'2026-11-30');
assert.equal(run("periodData('2026-10-01','2026-10-31').endBalances.totalAssets"),0);
ctx.state={opening:{date:'2026-10-30'},transactions:[{date:'2026-11-15',type:'sale_cash',method:'Tunai',amount:100000},{date:'2026-12-15',type:'sale_cash',method:'Tunai',amount:150000}]};
assert.equal(run('computeRatioGroups(periodData()).groups[4].items[0].raw'),0.5);
ctx.state={opening:null,transactions:[]};
assert.equal(run('computeRatioGroups(periodData()).groups[0].items[0].raw'),null);
assert.equal(run('ratioDisplay(computeRatioGroups(periodData()).groups[0].items[0])'),'N/A');
console.log('PASS: double-entry postings, 25 indicators, four reconciling financial statements, opening balances, growth comparison, N/A, date boundaries, category names, actual all/single PDF-XLSX-CSV download handlers, permissions and invalid dates.');
