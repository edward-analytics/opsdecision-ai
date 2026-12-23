require('dotenv').config();
const express = require('express');
const multer = require('multer');
const helmet = require('helmet');
const cors = require('cors');
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const { GoogleGenAI } = require('@google/genai');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'data', 'db.json');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: (Number(process.env.MAX_UPLOAD_MB) || 15) * 1024 * 1024 }, fileFilter: (_req, file, cb) => {
  const ok = /\.(xlsx|xls|csv)$/i.test(file.originalname);
  cb(ok ? null : new Error('Upload an .xlsx, .xls or .csv file.'), ok);
}});

function readDB(){ try { return JSON.parse(fs.readFileSync(DB_PATH,'utf8')); } catch { return {active:null, versions:[], overrides:[]}; } }
function writeDB(db){ fs.writeFileSync(DB_PATH, JSON.stringify(db,null,2)); }
function num(v){ if(v===null || v===undefined || v==='') return NaN; if(typeof v==='number') return v; return Number(String(v).replace(/[$,%\s,]/g,'')); }
function normalizeDate(v){
  if(v instanceof Date) return v.toISOString().slice(0,10);
  if(typeof v==='number' && v>1000 && v<100000) { const d=XLSX.SSF.parse_date_code(v); if(d) return `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`; }
  const d=new Date(v); return Number.isNaN(d.getTime()) ? String(v||'').trim() : d.toISOString().slice(0,10);
}
function parseFile(file){
  const wb=XLSX.read(file.buffer,{type:'buffer',cellDates:true});
  const sheet=wb.Sheets[wb.SheetNames[0]];
  if(!sheet) throw new Error('The workbook does not contain a worksheet.');
  const rows=XLSX.utils.sheet_to_json(sheet,{defval:null,raw:true});
  if(!rows.length) throw new Error('The selected worksheet is empty or has no header row.');
  if(rows.length>20000) throw new Error('This prototype supports a maximum of 20,000 data rows per upload. Split the file into smaller datasets.');
  const columns=Object.keys(rows[0]);
  const dateCol=columns.find(c=>/date|month|period|week|time/i.test(c)) || columns[0];
  const demandCol=columns.find(c=>/demand|sales|units|quantity|volume|output|orders|actual/i.test(c)) || columns.find(c=>c!==dateCol && rows.some(r=>Number.isFinite(num(r[c]))));
  return {columns,rows:rows.map((r,i)=>({...r,__row:i+2})),suggested:{date:dateCol,demand:demandCol||''},sheet:wb.SheetNames[0]};
}
function validateRows(rows,dateCol,demandCol){
  if(!dateCol || !demandCol) throw new Error('Select both a date/period column and a numeric demand column.');
  const errors=[], clean=[]; const seen=new Set();
  rows.forEach((r,i)=>{
    const date=normalizeDate(r[dateCol]), demand=num(r[demandCol]);
    if(!date || date==='') errors.push(`Row ${i+2}: missing date/period.`);
    if(!Number.isFinite(demand) || demand<0) errors.push(`Row ${i+2}: demand must be a non-negative number.`);
    const key=date;
    if(seen.has(key)) errors.push(`Row ${i+2}: duplicate period ${date}.`);
    seen.add(key);
    if(date && Number.isFinite(demand) && demand>=0) clean.push({date,demand,sourceRow:i+2});
  });
  clean.sort((a,b)=>a.date.localeCompare(b.date));
  return {clean,errors};
}
function saveVersion(db, rows, name, action){
  const version={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),name,action,createdAt:new Date().toISOString(),rows};
  if(db.active) db.versions.unshift({...db.active,archivedAt:new Date().toISOString()});
  db.active=version; db.versions=db.versions.slice(0,30); writeDB(db); return version;
}
function forecastSeries(values, horizon, method, window=3, alpha=.3){
  const n=values.length, result=[]; let fitted=[];
  if(method==='naive') { fitted=values.map((v,i)=>i?values[i-1]:null); }
  else if(method==='movingAverage') { fitted=values.map((v,i)=>i>=Math.min(window,n)?values.slice(i-window,i).reduce((a,b)=>a+b,0)/window:null); }
  else if(method==='weightedMovingAverage') { fitted=values.map((v,i)=>i>=Math.min(window,n)?values.slice(i-window,i).reduce((s,x,j)=>s+x*(j+1),0)/(window*(window+1)/2):null); }
  else if(method==='exponentialSmoothing') { let level=values[0]; fitted=values.map((v,i)=>{const p=i?level:null; level=alpha*v+(1-alpha)*level; return p;}); }
  else if(method==='linearTrend') { const xs=values.map((_,i)=>i), mx=(n-1)/2, my=values.reduce((a,b)=>a+b,0)/n; const den=xs.reduce((s,x)=>s+(x-mx)**2,0); const slope=den?xs.reduce((s,x,i)=>s+(x-mx)*(values[i]-my),0)/den:0; fitted=values.map((_,i)=>my+slope*(i-mx)); }
  else throw new Error('Unknown forecasting method.');
  let future=[];
  if(method==='naive') future=Array(horizon).fill(values[n-1]);
  if(method==='movingAverage') { const a=values.slice(-Math.max(1,Math.min(window,n))); for(let i=0;i<horizon;i++){const v=a.reduce((x,y)=>x+y,0)/a.length;future.push(v);a.push(v);if(a.length>window)a.shift();} }
  if(method==='weightedMovingAverage') { const a=values.slice(-Math.max(1,Math.min(window,n))); for(let i=0;i<horizon;i++){const den=a.length*(a.length+1)/2;const v=a.reduce((s,x,j)=>s+x*(j+1),0)/den;future.push(v);a.push(v);if(a.length>window)a.shift();} }
  if(method==='exponentialSmoothing') { let level=values[0]; values.forEach(v=>level=alpha*v+(1-alpha)*level); future=Array(horizon).fill(level); }
  if(method==='linearTrend') { const xs=values.map((_,i)=>i), mx=(n-1)/2,my=values.reduce((a,b)=>a+b,0)/n,den=xs.reduce((s,x)=>s+(x-mx)**2,0),slope=den?xs.reduce((s,x,i)=>s+(x-mx)*(values[i]-my),0)/den:0; future=Array.from({length:horizon},(_,i)=>my+slope*((n+i)-mx)); }
  return {fitted,future:future.map(v=>Math.max(0,v))};
}
function metrics(actual,pred){ const pairs=actual.map((v,i)=>({a:v,p:pred[i]})).filter(x=>Number.isFinite(x.p)); if(!pairs.length)return {mae:null,rmse:null,mape:null,smape:null,n:0}; const mae=pairs.reduce((s,x)=>s+Math.abs(x.a-x.p),0)/pairs.length,rmse=Math.sqrt(pairs.reduce((s,x)=>s+(x.a-x.p)**2,0)/pairs.length),valid=pairs.filter(x=>x.a!==0),mape=valid.length?valid.reduce((s,x)=>s+Math.abs((x.a-x.p)/x.a),0)/valid.length*100:null,smape=pairs.reduce((s,x)=>s+(x.a===0&&x.p===0?0:2*Math.abs(x.a-x.p)/(Math.abs(x.a)+Math.abs(x.p))),0)/pairs.length*100; return {mae,rmse,mape,smape,n:pairs.length}; }
function evaluate(values,method,window,alpha){ if(values.length<5)return metrics(values,values.map(()=>null)); const start=Math.max(3,Math.floor(values.length*.65)); let actual=[],pred=[]; for(let i=start;i<values.length;i++){ const f=forecastSeries(values.slice(0,i),1,method,window,alpha).future[0]; actual.push(values[i]);pred.push(f); } return metrics(actual,pred); }
function runForecast(rows,opts={}){
  if(!rows||rows.length<3) throw new Error('At least three valid observations are required to forecast. Five or more are recommended for meaningful validation.');
  const horizon=Math.max(1,Math.min(36,Number(opts.horizon)||6)), window=Math.max(2,Math.min(12,Number(opts.window)||3)), alpha=Math.max(.05,Math.min(.95,Number(opts.alpha)||.3));
  const values=rows.map(r=>Number(r.demand));
  const methods=['naive','movingAverage','weightedMovingAverage','exponentialSmoothing','linearTrend'];
  const comparison=methods.map(method=>({method,metrics:evaluate(values,method,window,alpha)})).sort((a,b)=>(a.metrics.mae??Infinity)-(b.metrics.mae??Infinity));
  const chosen=opts.method&&methods.includes(opts.method)?opts.method:(comparison[0].method);
  const output=forecastSeries(values,horizon,chosen,window,alpha);
  const lastDate=new Date(rows[rows.length-1].date+'T12:00:00Z');
  const dates=Array.from({length:horizon},(_,i)=>{const d=new Date(lastDate); d.setMonth(d.getMonth()+i+1); return d.toISOString().slice(0,10);});
  const err=comparison.find(x=>x.method===chosen).metrics.mae ?? 0;
  return {method:chosen,horizon,window,alpha,history:rows,forecast:dates.map((date,i)=>({date,demand:Number(output.future[i].toFixed(2)),low:Number(Math.max(0,output.future[i]-1.96*err).toFixed(2)),high:Number((output.future[i]+1.96*err).toFixed(2))})),comparison,generatedAt:new Date().toISOString(),note:rows.length<8?'Limited history: treat the forecast as indicative and collect more observations.':'Forecast intervals use historical validation MAE as an approximate error band; they are not guarantees.'};
}
function capacityPlan(input){
 const years=Math.max(1,Math.min(20,Number(input.years)||5));
 const demand=Number(input.currentDemand), growth=Number(input.growth)/100, design=Number(input.designCapacity), factor=Number(input.effectiveFactor??input.utilization??85)/100;
 if(![demand,growth,design,factor].every(Number.isFinite)||demand<0||design<=0||factor<=0||factor>1) throw new Error('Enter valid current demand, growth rate, design capacity and effective operating factor (greater than 0 and no more than 100%).');
 const effective=design*factor, lowGrowth=Number(input.lowGrowth??Math.max(0,growth*100-3))/100, highGrowth=Number(input.highGrowth??growth*100+3)/100;
 const scenarios=['low','base','high'].map(s=>{const g=s==='low'?lowGrowth:s==='high'?highGrowth:growth;return {scenario:s,years:Array.from({length:years},(_,i)=>{const y=i+1,forecast=demand*Math.pow(1+g,y-1),gap=forecast-effective;return {year:y,demand:round(forecast),capacity:round(effective),gap:round(gap),utilization:round(forecast/effective*100),shortage:gap>0};})};});
 const gap=scenarios[1].years.find(x=>x.shortage); const shortage=gap?gap.year:null;
 const shiftIncrease=Math.max(0,Number(input.shiftIncrease)||0), equipmentIncrease=Math.max(0,Number(input.equipmentIncrease)||0), outsourceIncrease=Math.max(0,Number(input.outsourceIncrease)||0);
 const capex=Math.max(0,Number(input.capex)||0), annualCost=Math.max(0,Number(input.annualCost)||0), discount=Math.max(0,Number(input.discountRate)||0)/100;
 const unitContribution=Number(input.unitContribution);
 const alternatives=[{name:'Maintain current capacity',added:0,initialCost:0,annualCost:0,leadTime:0},{name:'Add shifts / operating hours',added:shiftIncrease,initialCost:Math.max(0,Number(input.shiftCost)||0),annualCost:Math.max(0,Number(input.shiftAnnualCost)||0),leadTime:Math.max(0,Number(input.shiftLead)||0)},{name:'Purchase equipment',added:equipmentIncrease,initialCost:capex,annualCost,leadTime:Math.max(0,Number(input.equipmentLead)||0)},{name:'Outsource production',added:outsourceIncrease,initialCost:Math.max(0,Number(input.outsourceCost)||0),annualCost:Math.max(0,Number(input.outsourceAnnualCost)||0),leadTime:Math.max(0,Number(input.outsourceLead)||0)}].map(a=>{let cumulative= -a.initialCost, npv=-a.initialCost, payback=null;const annual=[];for(let i=0;i<years;i++){const y=scenarios[1].years[i],available=a.leadTime<=((i+1)*12)?a.added:0,baseShortage=Math.max(0,y.demand-effective),remainingShortage=Math.max(0,y.demand-effective-available),unitsCovered=baseShortage-remainingShortage;const grossBenefit=Number.isFinite(unitContribution)&&unitContribution>0?unitsCovered*unitContribution:null;const netCash=grossBenefit===null?null:grossBenefit-a.annualCost;annual.push({year:i+1,addedCapacity:available,capacity:round(effective+available),gap:round(y.demand-effective-available),unitsOfShortageAvoided:round(unitsCovered),grossBenefit:grossBenefit===null?null:round(grossBenefit),annualCost:a.annualCost,netCashFlow:netCash===null?null:round(netCash)});if(netCash!==null){cumulative+=netCash;npv+=netCash/Math.pow(1+discount,i+1);if(payback===null&&a.initialCost>0&&cumulative>=0)payback=i+1;}}
 return {...a,capacityAfter:round(effective+a.added),firstYearGap:annual[0].gap,annual, npv:Number.isFinite(unitContribution)&&unitContribution>0?round(npv):null,payback,financialStatus:Number.isFinite(unitContribution)&&unitContribution>0?'Illustrative, based on user-entered contribution per additional unit and costs':'Not calculated: enter a verified contribution margin per additional unit to estimate monetary benefits'};});
 return {years,currentDemand:demand,designCapacity:design,effectiveCapacity:round(effective),effectiveFactor:factor*100,shortageBeginsYear:shortage,scenarios,alternatives,assumptions:{growthRate:growth*100,lowGrowthRate:lowGrowth*100,highGrowthRate:highGrowth*100,discountRate:discount*100,unitContribution:Number.isFinite(unitContribution)&&unitContribution>0?unitContribution:null},generatedAt:new Date().toISOString(),note:'Year 1 demand is the supplied baseline; growth assumptions apply from Year 2 onward. Capacity is treated as constant unless an alternative adds capacity after its stated lead time. Financial comparisons are calculated only when a positive user-entered contribution per additional unit is supplied; benefits assume additional capacity can be sold and are not guaranteed. Add constraints, maintenance, bottlenecks and detailed cash flows for a full business case.'};
}
function round(x){return Number(x.toFixed(2));}

app.get('/health',(_req,res)=>res.json({ok:true,service:'OpsDecision AI',timestamp:new Date().toISOString()}));
app.get('/api/status',(_req,res)=>{const db=readDB();res.json({ok:true,name:'OpsDecision AI',geminiConfigured:!!process.env.GEMINI_API_KEY,model:process.env.GEMINI_MODEL||'gemini-3.5-flash-lite',hasDataset:!!db.active,activeVersion:db.active?.id||null});});
app.post('/api/upload/preview',upload.single('file'),(req,res)=>{try{if(!req.file)throw new Error('Choose an Excel or CSV file.');const parsed=parseFile(req.file);res.json({fileName:req.file.originalname,...parsed,preview:parsed.rows.slice(0,12)});}catch(e){res.status(400).json({error:e.message});}});
app.post('/api/upload/commit',upload.single('file'),(req,res)=>{try{if(!req.file)throw new Error('Choose an Excel or CSV file.');const parsed=parseFile(req.file);const dateCol=req.body.dateCol||parsed.suggested.date,demandCol=req.body.demandCol||parsed.suggested.demand;const {clean,errors}=validateRows(parsed.rows,dateCol,demandCol);if(errors.length) return res.status(400).json({error:'The file needs correction before it can be activated.',errors:errors.slice(0,30),totalErrors:errors.length});const db=readDB();let rows=clean;const action=req.body.action||'replace';if(action==='append'&&db.active){const merged=new Map(db.active.rows.map(r=>[r.date,r]));clean.forEach(r=>merged.set(r.date,r));rows=[...merged.values()].sort((a,b)=>a.date.localeCompare(b.date));}const version=saveVersion(db,rows,req.file.originalname,action);res.json({ok:true,version:{id:version.id,name:version.name,action,createdAt:version.createdAt,count:rows.length},rows:rows.slice(0,10)});}catch(e){res.status(400).json({error:e.message});}});
app.get('/api/dataset',(req,res)=>{const db=readDB();res.json({active:db.active?{...db.active,rows:db.active.rows}:null,versions:db.versions.map(v=>({id:v.id,name:v.name,createdAt:v.createdAt,action:v.action,count:v.rows?.length||0})),overrides:db.overrides});});
app.post('/api/dataset/restore',(req,res)=>{const db=readDB();const v=db.versions.find(x=>x.id===req.body.id);if(!v)return res.status(404).json({error:'Version not found.'});const restored=saveVersion(db,v.rows,v.name,'restore');res.json({ok:true,version:restored.id});});
app.post('/api/dataset/override',(req,res)=>{const db=readDB();if(!db.active)return res.status(400).json({error:'Upload a dataset first.'});const date=String(req.body.date||''), demand=num(req.body.demand);if(!date||!Number.isFinite(demand)||demand<0)return res.status(400).json({error:'Enter a valid date and non-negative demand value.'});const idx=db.active.rows.findIndex(r=>r.date===date);if(idx<0)return res.status(404).json({error:'That date is not in the active dataset. Use a new upload to add a period.'});const old=db.active.rows[idx].demand;db.overrides.unshift({date,oldValue:old,newValue:demand,at:new Date().toISOString(),datasetId:db.active.id});db.active.rows[idx].demand=demand;db.active.overridden=true;writeDB(db);res.json({ok:true,oldValue:old,newValue:demand});});
app.post('/api/dataset/undo-override',(req,res)=>{const db=readDB();const o=db.overrides.shift();if(!o)return res.status(404).json({error:'There is no override to undo.'});if(db.active&&db.active.rows.some(r=>r.date===o.date)){db.active.rows.find(r=>r.date===o.date).demand=o.oldValue;writeDB(db);return res.json({ok:true});}res.status(404).json({error:'The affected dataset is no longer active.'});});
app.post('/api/forecast',(req,res)=>{try{const db=readDB();if(!db.active)throw new Error('Upload a dataset first.');res.json(runForecast(db.active.rows,req.body||{}));}catch(e){res.status(400).json({error:e.message});}});
app.post('/api/capacity',(req,res)=>{try{res.json(capacityPlan(req.body||{}));}catch(e){res.status(400).json({error:e.message});}});
app.post('/api/ai/explain',async(req,res)=>{try{if(!process.env.GEMINI_API_KEY) return res.status(503).json({error:'Gemini is not configured. Add GEMINI_API_KEY to your .env file to enable AI explanations. All numerical analysis remains available.'});const ai=new GoogleGenAI({apiKey:process.env.GEMINI_API_KEY});const prompt=`You are an Operations Management decision-support analyst. Explain the following application-calculated results for a manager. Treat every supplied number as authoritative; do not change, recalculate, or invent numerical facts. Clearly distinguish observations, calculations, assumptions, uncertainty and recommendations. Identify missing inputs and risks. Give a concise executive summary, findings, operational implications, conditional recommendations, and next information to collect. State that management retains final authority.\n\nAnalysis type: ${req.body.type}\nContext: ${JSON.stringify(req.body.context).slice(0,18000)}`;const response=await ai.models.generateContent({model:process.env.GEMINI_MODEL||'gemini-3.5-flash-lite',contents:prompt});res.json({text:response.text||'No explanation was returned.'});}catch(e){console.error('Gemini error:',e.message);res.status(502).json({error:'Gemini could not complete the explanation. Check the API key, model availability and service limits.',detail:e.message});}});
app.post('/api/export',(req,res)=>{try{const {type,rows,sheets,filename}=req.body;const wb=XLSX.utils.book_new();if(type==='csv'){if(!Array.isArray(rows)||!rows.length)throw new Error('There are no results to export.');const ws=XLSX.utils.json_to_sheet(rows);const csv=XLSX.utils.sheet_to_csv(ws);res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Content-Disposition',`attachment; filename="${(filename||'opsdecision-results').replace(/[^a-z0-9-_]/gi,'_')}.csv"`);return res.send('\uFEFF'+csv);}if(Array.isArray(sheets)&&sheets.length){sheets.forEach(s=>{if(Array.isArray(s.rows)&&s.rows.length)XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(s.rows),String(s.name||'Results').slice(0,31));});}else if(Array.isArray(rows)&&rows.length){XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),'Results');}else throw new Error('There are no results to export.');const buf=XLSX.write(wb,{type:'buffer',bookType:'xlsx'});res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');res.setHeader('Content-Disposition',`attachment; filename="${(filename||'opsdecision-results').replace(/[^a-z0-9-_]/gi,'_')}.xlsx"`);res.send(buf);}catch(e){res.status(400).json({error:e.message});}});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err,_req,res,_next)=>{res.status(400).json({error:err.message||'Request failed.'});});
app.listen(PORT,()=>console.log(`OpsDecision AI running at http://localhost:${PORT}`));
