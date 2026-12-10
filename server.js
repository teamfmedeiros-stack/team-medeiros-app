"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { FOODS, FOOD_COLUMNS, EXERCISES } = require("./seed");

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DATABASE_PATH || process.env.DB_PATH || path.join(__dirname, "data", "team-medeiros.db");
// Fotos de check-in: arquivos no volume persistente (Railway: /data/uploads).
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(path.dirname(DB_PATH), "uploads");
const PHOTO_MAX_BYTES = Math.max(1, Number(process.env.PHOTO_MAX_MB || 5)) * 1024 * 1024;
const AI_PROVIDER = (process.env.AI_PROVIDER || "").trim().toLowerCase();
const AI_API_KEY = (process.env.AI_API_KEY || "").trim();
const AI_MODEL_RAW = (process.env.AI_MODEL || "").trim();
const AI_MODEL = /^[A-Za-z0-9._-]+$/.test(AI_MODEL_RAW) ? AI_MODEL_RAW : "gemini-3.5-flash-lite";
// Gemini é o provedor ligado: AI_PROVIDER pode ficar vazio se houver chave,
// mas um provedor diferente não é aceito silenciosamente.
const AI_CONFIGURED = Boolean(AI_API_KEY && (!AI_PROVIDER || AI_PROVIDER === "gemini"));
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
db.exec(`
CREATE TABLE IF NOT EXISTS coach(id INTEGER PRIMARY KEY CHECK(id=1),name TEXT,username TEXT UNIQUE NOT NULL,pass_hash TEXT NOT NULL,salt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS students(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,username TEXT UNIQUE NOT NULL,pass_hash TEXT NOT NULL,salt TEXT NOT NULL,phone TEXT DEFAULT '',email TEXT DEFAULT '',goal TEXT DEFAULT '',plan TEXT DEFAULT '',plan_value REAL DEFAULT 0,due_day INTEGER DEFAULT 10,status TEXT DEFAULT 'ativo',notes TEXT DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,role TEXT NOT NULL,user_id INTEGER NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS workouts(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,title TEXT NOT NULL,day_label TEXT DEFAULT '',notes TEXT DEFAULT '',published INTEGER DEFAULT 1,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS workout_exercises(id INTEGER PRIMARY KEY AUTOINCREMENT,workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,exercise_name TEXT NOT NULL,muscle_group TEXT DEFAULT '',video_url TEXT DEFAULT '',sort INTEGER DEFAULT 0,warmup_sets INTEGER DEFAULT 0,warmup_reps TEXT DEFAULT '',warmup_rest TEXT DEFAULT '',warmup_load TEXT DEFAULT '',prep_sets INTEGER DEFAULT 0,prep_reps TEXT DEFAULT '',prep_rest TEXT DEFAULT '',prep_load TEXT DEFAULT '',work_sets INTEGER DEFAULT 0,work_reps TEXT DEFAULT '',work_rest TEXT DEFAULT '',work_load TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS exercise_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,workout_exercise_id INTEGER,exercise_name TEXT DEFAULT '',muscle_group TEXT DEFAULT '',phase TEXT DEFAULT 'trabalho',set_number INTEGER DEFAULT 1,load REAL DEFAULT 0,reps INTEGER DEFAULT 0,volume REAL DEFAULT 0,log_date TEXT DEFAULT (date('now')),created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS diets(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,title TEXT NOT NULL,day_type TEXT DEFAULT '',goal_kcal REAL DEFAULT 0,goal_protein REAL DEFAULT 0,goal_carbs REAL DEFAULT 0,goal_fat REAL DEFAULT 0,supplementation TEXT DEFAULT '',cardio TEXT DEFAULT '',protocol TEXT DEFAULT '',peptides TEXT DEFAULT '',version INTEGER DEFAULT 1,published INTEGER DEFAULT 1,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS diet_meals(id INTEGER PRIMARY KEY AUTOINCREMENT,diet_id INTEGER NOT NULL REFERENCES diets(id) ON DELETE CASCADE,name TEXT NOT NULL,sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS diet_options(id INTEGER PRIMARY KEY AUTOINCREMENT,meal_id INTEGER NOT NULL REFERENCES diet_meals(id) ON DELETE CASCADE,name TEXT NOT NULL,sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS diet_items(id INTEGER PRIMARY KEY AUTOINCREMENT,option_id INTEGER NOT NULL REFERENCES diet_options(id) ON DELETE CASCADE,food_name TEXT NOT NULL,grams REAL DEFAULT 100,household TEXT DEFAULT '',kcal REAL DEFAULT 0,protein REAL DEFAULT 0,carbs REAL DEFAULT 0,fat REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS checkins(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,weight_prev REAL,weight_now REAL,adherence INTEGER,adherence_reason TEXT DEFAULT '',free_meal INTEGER DEFAULT 0,free_meal_what TEXT DEFAULT '',hunger INTEGER,digestive INTEGER DEFAULT 0,digestive_meal TEXT DEFAULT '',sleep_hours REAL,sleep_quality INTEGER,pump INTEGER,energy INTEGER,strength INTEGER,recovery INTEGER,notes TEXT DEFAULT '',feedback TEXT DEFAULT '',feedback_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,description TEXT DEFAULT 'Mensalidade',amount REAL DEFAULT 0,due_date TEXT,paid_date TEXT,status TEXT DEFAULT 'pendente');
CREATE TABLE IF NOT EXISTS obligations(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,title TEXT NOT NULL,due_date TEXT,done INTEGER DEFAULT 0,notes TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS foods(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE NOT NULL,kcal REAL DEFAULT 0,protein REAL DEFAULT 0,carbs REAL DEFAULT 0,fat REAL DEFAULT 0,source TEXT DEFAULT 'TACO',custom INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS exercise_library(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE NOT NULL,muscle_group TEXT NOT NULL,video_url TEXT DEFAULT '',custom INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS ai_archive(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,kind TEXT DEFAULT 'metodologia',content TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,sender TEXT NOT NULL CHECK(sender IN ('student','coach')),body TEXT NOT NULL,read_at TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_messages_student ON messages(student_id,id);
CREATE TABLE IF NOT EXISTS checkin_photos(id INTEGER PRIMARY KEY AUTOINCREMENT,checkin_id INTEGER NOT NULL REFERENCES checkins(id) ON DELETE CASCADE,student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,pose TEXT NOT NULL CHECK(pose IN ('front','side','back')),filename TEXT UNIQUE NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(checkin_id,pose));
`);
// Migrações seguras para banco já existente (volume do Railway): só adiciona
// colunas que faltam, sem apagar dados.
function addColumn(table,column,definition){
  if(!db.prepare(`PRAGMA table_info(${table})`).all().some(c=>c.name===column))
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
addColumn("checkins","ai_consent","INTEGER DEFAULT 0");
addColumn("workout_exercises","method","TEXT DEFAULT ''");
addColumn("workout_exercises","notes","TEXT DEFAULT ''");
addColumn("diets","notes","TEXT DEFAULT ''");
addColumn("diet_items","fiber","REAL DEFAULT 0");
addColumn("diet_items","sodium","REAL DEFAULT 0");
addColumn("students","due_day","INTEGER DEFAULT 10");
addColumn("students","due_date","TEXT");
addColumn("students","plan_start","TEXT");
addColumn("students","has_diet","INTEGER DEFAULT 1");
addColumn("payments","origin","TEXT DEFAULT ''");
addColumn("workouts","weekdays","TEXT DEFAULT '[]'");
addColumn("diet_meals","meal_time","TEXT DEFAULT ''");
// Rascunho da IA: published=0 fica invisível para o aluno até o coach
// aprovar; ai_draft=1 marca a origem. Banco antigo: registros existentes
// ganham published=1 (já estavam valendo) e ai_draft=0.
addColumn("workouts","published","INTEGER DEFAULT 1");
addColumn("workouts","ai_draft","INTEGER DEFAULT 0");
addColumn("diets","published","INTEGER DEFAULT 1");
addColumn("diets","ai_draft","INTEGER DEFAULT 0");
db.exec("UPDATE workouts SET published=1 WHERE published IS NULL");
db.exec("UPDATE diets SET published=1 WHERE published IS NULL");
// Vencimento: converte o antigo dia (due_day) para data completa no mês/ano
// atuais, limitado ao último dia do mês, sem apagar o valor antigo.
{
  const now=new Date(), y=now.getFullYear(), mo=now.getMonth();
  const last=new Date(y,mo+1,0).getDate();
  const upd=db.prepare("UPDATE students SET due_date=? WHERE id=?");
  for(const r of db.prepare("SELECT id,due_day FROM students WHERE (due_date IS NULL OR due_date='') AND due_day IS NOT NULL").all()){
    const d=Math.min(Math.max(1,Math.round(r.due_day)||10),last);
    upd.run(`${y}-${String(mo+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`,r.id);
  }
}
for(const col of FOOD_COLUMNS) if(col!=="name")
  addColumn("foods",col,col==="category"?"TEXT DEFAULT ''":"REAL");
// Semeadura TACO completa (597 alimentos): insere os novos e atualiza os
// nutrientes dos já existentes, sem duplicar e sem sobrescrever itens
// próprios do coach (custom=1) que tenham o mesmo nome.
{
  const cols=FOOD_COLUMNS;
  const updates=cols.slice(1).map(c=>`${c}=excluded.${c}`).join(",");
  const upsert=db.prepare(`INSERT INTO foods(${cols.join(",")},source,custom) VALUES(${cols.map(()=>"?").join(",")},'TACO (NEPA/UNICAMP, 4ª ed. 2011)',0)
    ON CONFLICT(name) DO UPDATE SET ${updates},source=excluded.source WHERE foods.custom=0`);
  db.exec("BEGIN");
  try{ for(const f of FOODS) upsert.run(...f); db.exec("COMMIT"); }
  catch(e){ db.exec("ROLLBACK"); throw e; }
}
const insEx = db.prepare("INSERT OR IGNORE INTO exercise_library(name,muscle_group,custom) VALUES(?,?,0)");
for (const [g, list] of Object.entries(EXERCISES)) for (const n of list) insEx.run(n, g);
const defSettings = { diet_adjustments:"", checkin_adjustments:"", ranking_points: JSON.stringify({checkin:10,workout_day:10,log_entry:1,volume_per_1000kg:1}) };
const insSet = db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)");
for (const [k,v] of Object.entries(defSettings)) insSet.run(k,v);

function hashPassword(pw){ const salt=crypto.randomBytes(16).toString("hex"); const hash=crypto.scryptSync(String(pw),salt,64).toString("hex"); return {salt,hash}; }
function verifyPassword(pw,salt,hash){ try{ const h=crypto.scryptSync(String(pw),salt,64); return crypto.timingSafeEqual(h,Buffer.from(hash,"hex")); }catch{ return false; } }
if (process.env.COACH_USERNAME && process.env.COACH_PASSWORD && !db.prepare("SELECT id FROM coach").get()){
  const {salt,hash}=hashPassword(process.env.COACH_PASSWORD);
  db.prepare("INSERT INTO coach(id,name,username,pass_hash,salt) VALUES(1,?,?,?,?)").run(process.env.COACH_NAME||"Coach",process.env.COACH_USERNAME.trim().toLowerCase(),hash,salt);
}
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
function createSession(res,req,role,userId){
  const token=crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions(token_hash,role,user_id,expires_at) VALUES(?,?,?,?)").run(sha(token),role,userId,Date.now()+30*864e5);
  const secure = req.headers["x-forwarded-proto"]==="https" || process.env.NODE_ENV==="production";
  res.setHeader("Set-Cookie",`tm_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30*86400}${secure?"; Secure":""}`);
}
function auth(req){
  const m=(req.headers.cookie||"").match(/tm_session=([a-f0-9]+)/); if(!m) return null;
  const s=db.prepare("SELECT * FROM sessions WHERE token_hash=? AND expires_at>?").get(sha(m[1]),Date.now());
  return s?{role:s.role,userId:s.user_id,token:m[1]}:null;
}
function send(res,code,obj){ const b=JSON.stringify(obj); res.writeHead(code,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}); res.end(b); }
function body(req,maxBytes=1e6){ return new Promise((resolve,reject)=>{ let d="",size=0,tooBig=false;
  req.on("data",c=>{ size+=c.length; if(size>maxBytes){ tooBig=true; return; } d+=c; });
  req.on("end",()=>{ if(tooBig) return reject(Object.assign(new Error("Envio muito grande"),{status:413}));
    try{resolve(d?JSON.parse(d):{});}catch{reject(new Error("JSON inválido"));} }); }); }
const num=(v,d=0)=>{ const n=Number(v); return Number.isFinite(n)?n:d; };
const str=(v,d="")=> v==null?d:String(v).slice(0,2000);
const strLong=(v,d="")=> v==null?d:String(v).slice(0,200000);
const loginAttempts=new Map();
const validDate=v=>{ const t=String(v||"").trim(); if(!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const d=new Date(t+"T00:00:00Z"); return isNaN(d)||d.toISOString().slice(0,10)!==t?null:t; };
function dueDateValue(b){
  const d=validDate(b?.due_date); if(d) return d;
  if(b?.due_day!=null&&b.due_day!==""){ const now=new Date(),last=new Date(now.getFullYear(),now.getMonth()+1,0).getDate();
    const day=Math.min(Math.max(1,Math.round(num(b.due_day,10))),last);
    return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`; }
  return null;
}
// Planos da consultoria e valores padrão (informados por Felipe em 2026-12-10).
const PLAN_VALUES={Mensal:350,Trimestral:800,Semestral:1400,Anual:2400};
const PLAN_MONTHS={Mensal:1,Trimestral:3,Semestral:6,Anual:12};
function todayStr(){
  try{ return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()); }
  catch{ return new Date().toISOString().slice(0,10); }
}
// Soma meses tratando fim de mês: 31/01 + 1 mês = 28/02 (ou 29/02 bissexto).
function addMonths(dateStr,months){
  const d=validDate(dateStr); if(!d||!months) return null;
  let [y,mo,day]=d.split("-").map(Number);
  const total=(y*12+(mo-1))+months; y=Math.floor(total/12); mo=(total%12)+1;
  const last=new Date(Date.UTC(y,mo,0)).getUTCDate();
  day=Math.min(day,last);
  return `${y}-${String(mo).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
}
// Se o plano for um dos padrões e o valor vier vazio/zero, preenche o valor
// padrão; valor manual informado (ex.: desconto) nunca é sobrescrito.
// Plano antigo em texto livre é preservado como está.
function planFields(b){
  const raw=str(b?.plan).trim();
  const canonical=Object.keys(PLAN_VALUES).find(k=>k.toLowerCase()===raw.toLowerCase());
  let value=num(b?.plan_value);
  if(!value&&canonical) value=PLAN_VALUES[canonical];
  return {plan:canonical||raw,value};
}
// Serviço do aluno: Treino + Dieta (has_diet=1, padrão) ou Só treino (0).
// Sem o campo no corpo, preserva o valor atual (aluno antigo = com dieta).
function hasDietValue(b,existing=null){
  const v=b?.has_diet;
  if(v===undefined||v===null||v==="") return existing?.has_diet===0?0:1;
  return (v===0||v===false||v==="0"||v==="false"||v==="so_treino")?0:1;
}
// Resolve plano/valor/início/vencimento do aluno. No cadastro, início padrão
// é hoje; na edição de aluno antigo sem início, não inventa data (mantém o
// que houver). Vencimento informado é respeitado (a UI recalcula ao trocar
// plano/início); sem vencimento, calcula início + duração do plano.
function studentPlanFields(b,existing=null,isCreate=false){
  const pf=planFields(b);
  let start=validDate(b?.plan_start)||validDate(existing?.plan_start)||null;
  if(!start&&isCreate) start=todayStr();
  let due=dueDateValue(b);
  if(!due&&start&&PLAN_MONTHS[pf.plan]) due=addMonths(start,PLAN_MONTHS[pf.plan]);
  if(!due) due=validDate(existing?.due_date)||null;
  return {...pf,start,due};
}
// Financeiro automático do plano: ao cadastrar, o aluno já pagou — entra um
// lançamento RECEBIDO (soma no faturamento do mês) e um PENDENTE de
// renovação no vencimento (aparece em Vencimentos). Editar o aluno só
// atualiza o pendente automático; o recebido histórico nunca muda e nada é
// duplicado. Lançamentos automáticos são marcados em payments.origin.
function syncPlanPayments(studentId,name,pf,isCreate){
  const planLabel=pf.plan?`Plano ${pf.plan}`:"Plano";
  if(!(pf.value>0)){
    db.prepare("DELETE FROM payments WHERE student_id=? AND origin='auto_plan_renewal' AND status!='pago'").run(studentId);
    return;
  }
  if(isCreate){
    const paidDate=pf.start||todayStr();
    db.prepare("INSERT INTO payments(student_id,description,amount,due_date,paid_date,status,origin) VALUES(?,?,?,?,?,'pago','auto_plan_received')")
      .run(studentId,`${planLabel} — ${name}`,pf.value,paidDate,paidDate);
  }
  const pending=db.prepare("SELECT id FROM payments WHERE student_id=? AND origin='auto_plan_renewal' AND status!='pago' ORDER BY id DESC LIMIT 1").get(studentId);
  if(pending){
    db.prepare("UPDATE payments SET description=?,amount=?,due_date=? WHERE id=?")
      .run(`Renovação ${planLabel.toLowerCase()} — ${name}`,pf.value,pf.due,pending.id);
  }else if(isCreate||!db.prepare("SELECT id FROM payments WHERE student_id=? AND origin='auto_plan_renewal'").get(studentId)){
    // Cadastro novo, ou aluno antigo que ainda não tinha renovação automática.
    db.prepare("INSERT INTO payments(student_id,description,amount,due_date,paid_date,status,origin) VALUES(?,?,?,?,NULL,'pendente','auto_plan_renewal')")
      .run(studentId,`Renovação ${planLabel.toLowerCase()} — ${name}`,pf.value,pf.due);
  }
}
function weekdaysValue(v){
  let arr=[]; try{ arr=Array.isArray(v)?v:JSON.parse(v||"[]"); }catch{ arr=String(v||"").split(","); }
  return JSON.stringify([...new Set((arr||[]).map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=7))].sort((a,b)=>a-b));
}
const parseWeekdays=v=>{ try{ const a=JSON.parse(v||"[]"); return Array.isArray(a)?a.filter(n=>n>=1&&n<=7):[]; }catch{ return []; } };

// ----- Fotos de check-in (frente/lado/costas) -----
const POSES=["front","side","back"];
function sniffImage(buf){
  if(buf.length>3&&buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff) return {mime:"image/jpeg",ext:".jpg"};
  if(buf.length>8&&buf.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) return {mime:"image/png",ext:".png"};
  if(buf.length>12&&buf.toString("ascii",0,4)==="RIFF"&&buf.toString("ascii",8,12)==="WEBP") return {mime:"image/webp",ext:".webp"};
  if(buf.length>12&&buf.toString("ascii",4,8)==="ftyp"&&/^(heic|heix|heif|mif1|mif2|msf1)$/.test(buf.toString("ascii",8,12))) return {mime:"image/heic",ext:".heic"};
  return null;
}
function decodePhoto(dataUrl){
  const m=String(dataUrl||"").match(/^data:(image\/(?:jpeg|png|webp|heic|heif));base64,([A-Za-z0-9+/=]+)$/);
  if(!m) throw Object.assign(new Error("Foto inválida: envie JPG, PNG, WebP ou HEIC"),{status:400});
  const buf=Buffer.from(m[2],"base64");
  if(!buf.length||buf.length>PHOTO_MAX_BYTES)
    throw Object.assign(new Error(`Cada foto deve ter no máximo ${Math.round(PHOTO_MAX_BYTES/1024/1024)} MB`),{status:413});
  const sniffed=sniffImage(buf);
  if(!sniffed) throw Object.assign(new Error("Arquivo não é uma imagem válida (JPG, PNG, WebP ou HEIC)"),{status:400});
  return {buf,...sniffed};
}
function photosForCheckins(rows){
  if(!rows.length) return rows;
  const ids=rows.map(r=>r.id);
  const photos=db.prepare(`SELECT id,checkin_id,pose,mime,size FROM checkin_photos WHERE checkin_id IN (${ids.map(()=>"?").join(",")}) ORDER BY id`).all(...ids);
  const byCheckin=new Map();
  for(const ph of photos){ if(!byCheckin.has(ph.checkin_id)) byCheckin.set(ph.checkin_id,[]);
    byCheckin.get(ph.checkin_id).push({id:ph.id,pose:ph.pose,mime:ph.mime,size:ph.size,url:`/api/checkin-photos/${ph.id}/file`}); }
  return rows.map(r=>({...r,photos:byCheckin.get(r.id)||[]}));
}
function deletePhotoFiles(rows){
  for(const r of rows){ try{ fs.unlinkSync(path.join(UPLOAD_DIR,path.basename(r.filename))); }catch{} }
}

function ranking(){
  let pts={checkin:10,workout_day:10,log_entry:1,volume_per_1000kg:1};
  try{ pts={...pts,...JSON.parse(db.prepare("SELECT value FROM settings WHERE key='ranking_points'").get()?.value||"{}")}; }catch{}
  const rows=db.prepare(`SELECT s.id,s.name,
    (SELECT COUNT(*) FROM checkins c WHERE c.student_id=s.id) checkins,
    (SELECT COUNT(DISTINCT log_date) FROM exercise_logs l WHERE l.student_id=s.id) workout_days,
    (SELECT COUNT(*) FROM exercise_logs l WHERE l.student_id=s.id) log_entries,
    (SELECT COALESCE(SUM(volume),0) FROM exercise_logs l WHERE l.student_id=s.id) volume
    FROM students s WHERE s.status='ativo'`).all();
  return rows.map(r=>{ const points=Math.round(r.checkins*pts.checkin+r.workout_days*pts.workout_day+r.log_entries*pts.log_entry+(r.volume/1000)*pts.volume_per_1000kg);
    const stars=points>=200?5:points>=120?4:points>=60?3:points>=25?2:points>0?1:0;
    return {...r,points,stars}; }).sort((a,b)=>b.points-a.points).map((r,i)=>({...r,position:i+1}));
}
function volumeSeries(studentId){
  return db.prepare("SELECT log_date date,ROUND(SUM(volume),1) volume,COUNT(*) entries FROM exercise_logs WHERE student_id=? GROUP BY log_date ORDER BY log_date").all(studentId);
}
// Volume load separado por grupamento muscular: total por grupo + série por data.
function volumeByGroup(studentId){
  const rows=db.prepare(`SELECT log_date date,COALESCE(NULLIF(TRIM(muscle_group),''),'Sem grupamento') muscle_group,
    ROUND(SUM(volume),1) volume,COUNT(*) entries FROM exercise_logs WHERE student_id=?
    GROUP BY log_date,muscle_group ORDER BY muscle_group,log_date`).all(studentId);
  const byGroup=new Map();
  for(const r of rows){
    if(!byGroup.has(r.muscle_group)) byGroup.set(r.muscle_group,{muscle_group:r.muscle_group,total:0,series:[]});
    const g=byGroup.get(r.muscle_group); g.total=Math.round((g.total+r.volume)*10)/10;
    g.series.push({date:r.date,volume:r.volume,entries:r.entries});
  }
  return [...byGroup.values()].sort((a,b)=>b.total-a.total);
}
const normName=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");

// ----- IA (Gemini): rascunho de treino/dieta e análise assistida -----
// A chave vai só no header x-goog-api-key (nunca na URL) e nunca é logada;
// prompt com dados do aluno também não é logado.
function aiNotConfiguredError(){
  if(AI_API_KEY && AI_PROVIDER && AI_PROVIDER!=="gemini")
    return {status:409,error:`Provedor de IA "${AI_PROVIDER}" não é o ligado neste app. Use AI_PROVIDER=gemini e uma AI_API_KEY do Google AI Studio nas variáveis do Railway. Nenhum dado saiu do app.`};
  return {status:409,error:"IA ainda não conectada. Para ativar, crie uma chave no Google AI Studio e configure AI_PROVIDER=gemini e AI_API_KEY nas variáveis do Railway (nunca no chat nem no GitHub). Nenhum dado saiu do app."};
}
const AI_PROMPT_MAX=14000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function aiGenerationConfig(maxOutputTokens,stage=0,schema=null){
  const cap=Math.min(maxOutputTokens,8192);
  // stage 0: completo (schema JSON quando pedido); stage 1: sem schema, só
  // JSON; stage 2: mínimo (compatibilidade). Ver geminiGenerate.
  const jsonPart=schema&&stage===0?{responseMimeType:"application/json",responseSchema:schema}
    :schema&&stage===1?{responseMimeType:"application/json"}:{};
  if(stage>=2) return {maxOutputTokens:cap};
  const model=AI_MODEL.toLowerCase();
  // Gemini 3+ (e o alias flash-latest) usa thinkingLevel e rejeita
  // thinkingBudget (campo da geração 2.5); sem temperature customizada.
  if(/^gemini-3(\.|-|$)/.test(model)||model.includes("flash-latest"))
    return {maxOutputTokens:cap,thinkingConfig:{thinkingLevel:"low"},...jsonPart};
  if(/^gemini-2\.5(\.|-|$)/.test(model))
    return {temperature:0.4,maxOutputTokens:cap,thinkingConfig:{thinkingBudget:0},...jsonPart};
  return {temperature:0.4,maxOutputTokens:cap,...jsonPart};
}
async function geminiGenerate(parts,maxOutputTokens=4096,opts={}){
  if(!AI_CONFIGURED){ const e=aiNotConfiguredError(); throw Object.assign(new Error(e.error),{status:e.status}); }
  let stage=0,retriedTransient=false;
  for(;;){
    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),28000);
    let resp;
    try{
      const generationConfig=aiGenerationConfig(maxOutputTokens,stage,opts.schema||null);
      resp=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(AI_MODEL)}:generateContent`,{
        method:"POST",
        headers:{"Content-Type":"application/json","x-goog-api-key":AI_API_KEY},
        body:JSON.stringify({contents:[{role:"user",parts}],generationConfig}),
        signal:ctrl.signal});
    }catch(e){
      if(!retriedTransient){ retriedTransient=true; await sleep(700); continue; }
      throw Object.assign(new Error(e?.name==="AbortError"
        ? "A geração demorou demais. Tente de novo em instantes."
        : "Não consegui falar com a IA agora (rede). Tente de novo em instantes."),{status:502});
    }finally{ clearTimeout(timer); }
    let data=null; try{ data=await resp.json(); }catch{}
    if(resp.ok){
      const text=(data?.candidates?.[0]?.content?.parts||[]).map(p=>p.text||"").join("").trim();
      if(!text) throw Object.assign(new Error("A IA não retornou texto desta vez. Tente de novo, talvez com instruções mais curtas."),{status:502});
      return text;
    }
    // Compatibilidade: qualquer 400 pode ser campo de configuração que o
    // modelo não aceita (ex.: thinkingBudget no Gemini 3+, ou responseSchema).
    // Desce um estágio por vez (schema → só JSON → mínimo) antes de desistir.
    // 401/403/429 não repetem.
    if(resp.status===400&&stage<2){
      stage++; continue;
    }
    if(resp.status>=500&&!retriedTransient){ retriedTransient=true; await sleep(700); continue; }
    const code=resp.status;
    const msg=code===429
      ? `A cota da IA foi atingida por agora (erro ${code} do provedor). Aguarde um pouco ou confira o plano/faturamento no Google AI Studio.`
      : (code===401||code===403)
        ? `A IA recusou o acesso (erro ${code} do provedor): a chave ou o projeto pode estar sem acesso, ou o free tier indisponível para esse projeto. Confira a AI_API_KEY, o projeto e o billing no Google AI Studio.`
        : code===400
          ? `A IA recusou a configuração do pedido (erro ${code} do provedor): confira o AI_MODEL nas variáveis do Railway (padrão: gemini-3.5-flash-lite).`
          : code===404
            ? `Modelo de IA não encontrado (erro ${code} do provedor): confira o AI_MODEL nas variáveis do Railway (padrão: gemini-3.5-flash-lite).`
            : `A IA está indisponível no momento (erro ${code} do provedor). Tente de novo em instantes.`;
    throw Object.assign(new Error(msg),{status:502});
  }
}
function aiArchiveText(kind,budget){
  const all=db.prepare("SELECT title,kind,content FROM ai_archive ORDER BY id").all();
  // Só o relevante ao tipo pedido; regras sempre entram. Prioridade:
  // regras > itens do tipo > metodologia genérica.
  const isRules=i=>/regra/i.test(i.title);
  const items=all.filter(i=>isRules(i)||i.kind===kind||i.kind==="metodologia")
    .sort((a,b)=>(isRules(a)?0:a.kind===kind?1:2)-(isRules(b)?0:b.kind===kind?1:2));
  let out="",truncated=false;
  for(const i of items){
    const chunk=`\n\n### [${i.kind}] ${i.title}\n${i.content}`;
    if(out.length+chunk.length<=budget){ out+=chunk; continue; }
    const room=budget-out.length;
    if(room>300) out+=chunk.slice(0,room-60)+"\n[acervo truncado por tamanho]";
    truncated=true; break;
  }
  if(!out) out="\n(nenhum texto de acervo relevante registrado ainda)";
  return {count:all.length,text:out,truncated};
}
function aiBankList(kind,budget,contextText=""){
  if(kind==="dieta"){
    const rows=db.prepare("SELECT name,kcal FROM foods ORDER BY name").all();
    const ctx=normName(contextText);
    // Prioriza alimentos citados no acervo/instruções e básicos comuns;
    // completa com amostra espaçada do banco até o teto (não só o começo
    // do alfabeto).
    const staples=["arroz","frango","ovo","whey","tapioca","aveia","banana","batata","feijao","tilapia","carne","iogurte","pao","macarrao","atum","leite","queijo","amendoim","castanha","azeite","brocolis","alface","tomate","maca","laranja","mamao","cuscuz","mandioca","patinho","salmao"];
    const score=r=>{ const n=normName(r.name);
      if(ctx&&ctx.includes(n)) return 0;
      if(staples.some(w=>n.includes(w))) return 1;
      return 2; };
    const picked=[],seen=new Set();
    const add=r=>{ if(r&&!seen.has(r.name)){ seen.add(r.name); picked.push(r); } };
    rows.filter(r=>score(r)===0).forEach(add);
    rows.filter(r=>score(r)===1).forEach(add);
    const rest=rows.filter(r=>score(r)===2);
    const step=Math.max(1,Math.floor(rest.length/120));
    for(let i=0;i<rest.length;i+=step) add(rest[i]);
    let out="ALIMENTOS PERMITIDOS (banco TACO do app; kcal por 100 g). Use somente estes nomes, exatamente como escritos: ";
    for(const r of picked){
      const item=`${r.name} (${Math.round(r.kcal||0)} kcal); `;
      if(out.length+item.length>budget) break;
      out+=item;
    }
    return out;
  }
  const rows=db.prepare("SELECT name,muscle_group FROM exercise_library ORDER BY muscle_group,name").all();
  const byGroup=new Map();
  for(const r of rows){
    if(!byGroup.has(r.muscle_group)) byGroup.set(r.muscle_group,[]);
    byGroup.get(r.muscle_group).push(r.name);
  }
  let out="EXERCÍCIOS PERMITIDOS (banco do app, por grupamento). Use somente estes nomes, exatamente como escritos:\n";
  for(const [g,names] of byGroup){
    const line=`${g}: ${names.join("; ")}\n`;
    if(out.length+line.length>budget){ out+="[lista truncada por tamanho]\n"; break; }
    out+=line;
  }
  return out;
}
function aiDraftPrompt(kind,student,instructions){
  const studentText=student
    ? `Aluno selecionado: ${student.name}. Serviço: ${student.has_diet===0?"Só treino (sem dieta)":"Treino + Dieta"}. Plano: ${student.plan||"não informado"}.`
    : "Nenhum aluno selecionado (rascunho genérico no estilo do coach).";
  const format=kind==="dieta"
    ? `Formato da resposta: SOMENTE um objeto JSON válido (sem markdown, sem texto fora do JSON) com a chave "dieta": {"titulo": "...", "tipo_dia": "...", "refeicoes": [{"nome": "Refeição 1", "horario": "07:00" ou "", "itens": [{"alimento": "nome exato da lista", "gramas": 100, "medida_caseira": ""}]}], "suplementacao_essencial": "...", "observacoes_finais": "..."}. Refeições numeradas "Refeição 1", "Refeição 2", ...; alimentos em gramas (número). Não invente suplemento que não esteja no acervo.`
    : `Formato da resposta: SOMENTE um objeto JSON válido (sem markdown, sem texto fora do JSON) com a chave "treinos": lista de treinos, um por dia/grupamento, cada um {"titulo": "Treino A", "dia_label": "grupamento/divisão", "weekdays": [1,3,5], "observacoes": "...", "exercicios": [{"nome": "nome exato da lista", "grupamento": "...", "metodo": "...", "observacoes": "...", "aquecimento": {"series": 2, "repeticoes": "15", "descanso": "60s"}, "preparo": {"series": 2, "repeticoes": "8", "descanso": "90s"}, "trabalho": {"series": 4, "repeticoes": "8-10", "descanso": "120s"}}]}. weekdays: 1=SEG, 2=TER, 3=QUA, 4=QUI, 5=SEX, 6=SÁB, 7=DOM. Não invente carga em kg: deixe a carga para o coach/aluno anotarem.`;
  const instr=instructions.length>1200?instructions.slice(0,1200)+"\n[instruções truncadas por tamanho]":instructions;
  const head=`Você é o assistente do coach Felipe Medeiros (Team Medeiros) e monta apenas um RASCUNHO de ${kind} no estilo dele, para ele revisar, editar e aprovar. Nada é enviado ao aluno automaticamente.

REGRAS OBRIGATÓRIAS:
- Siga a metodologia e os exemplos do acervo abaixo; quando o acervo não cobrir algo, não invente: sinalize com "[coach: definir]" no campo de observações.
- Use somente itens da lista permitida abaixo, com o nome exato. Se um item do acervo não estiver na lista, escolha o equivalente mais próximo da lista e sinalize a troca nas observações.
- Respeite o serviço do aluno: aluno "Só treino" não recebe dieta.
- Não faça diagnóstico nem recomendação médica. Não prometa resultado.
- Responda em português, só com o JSON do rascunho (sem explicar seu raciocínio).

${format}

${studentText}

INSTRUÇÕES DO COACH:
${instr||"(sem instruções adicionais; siga o acervo)"}
`;
  const bankBudget=kind==="dieta"?3500:3000;
  // Acervo entra com o que sobra do teto total (regras do head nunca cortam).
  const archiveBudget=Math.max(1500,AI_PROMPT_MAX-head.length-bankBudget-80);
  const archive=aiArchiveText(kind,archiveBudget);
  const bank=aiBankList(kind,bankBudget,archive.text+" "+instr);
  const prompt=`${head}\nACERVO E METODOLOGIA DO COACH (${archive.count} texto(s) registrados; abaixo só os relevantes a ${kind}):${archive.text}\n\n${bank}`;
  return {prompt:prompt.slice(0,AI_PROMPT_MAX),archiveCount:archive.count};
}
// ----- Rascunho estruturado da IA: schema, validação e texto legível -----
// O modelo responde JSON; o servidor NUNCA confia cegamente: valida limites,
// saneia números/dias e casa nomes com os bancos (nome exato quando existe;
// fora do banco vira texto livre editável, sem vínculo inventado). Se o JSON
// não vier ou não validar, o fluxo cai para o texto puro de antes.
const phaseSchema={type:"OBJECT",properties:{
  series:{type:"INTEGER"},repeticoes:{type:"STRING"},descanso:{type:"STRING"}},
  required:["series","repeticoes","descanso"]};
const AI_DRAFT_SCHEMA={
  treino:{type:"OBJECT",properties:{treinos:{type:"ARRAY",items:{type:"OBJECT",properties:{
    titulo:{type:"STRING"},dia_label:{type:"STRING"},
    weekdays:{type:"ARRAY",items:{type:"INTEGER"}},
    observacoes:{type:"STRING"},
    exercicios:{type:"ARRAY",items:{type:"OBJECT",properties:{
      nome:{type:"STRING"},grupamento:{type:"STRING"},metodo:{type:"STRING"},
      observacoes:{type:"STRING"},aquecimento:phaseSchema,preparo:phaseSchema,trabalho:phaseSchema},
      required:["nome","aquecimento","preparo","trabalho"]}}},
    required:["titulo","weekdays","exercicios"]}}},required:["treinos"]},
  dieta:{type:"OBJECT",properties:{dieta:{type:"OBJECT",properties:{
    titulo:{type:"STRING"},tipo_dia:{type:"STRING"},
    refeicoes:{type:"ARRAY",items:{type:"OBJECT",properties:{
      nome:{type:"STRING"},horario:{type:"STRING"},
      itens:{type:"ARRAY",items:{type:"OBJECT",properties:{
        alimento:{type:"STRING"},gramas:{type:"NUMBER"},medida_caseira:{type:"STRING"}},
        required:["alimento","gramas"]}}},
      required:["nome","itens"]}},
    suplementacao_essencial:{type:"STRING"},observacoes_finais:{type:"STRING"}},
    required:["titulo","refeicoes"]}},required:["dieta"]},
};
const clampInt=(v,min,max,dflt)=>{const n=Math.round(Number(v));return Number.isFinite(n)?Math.min(max,Math.max(min,n)):dflt;};
const cleanStr=(v,max)=>String(v??"").trim().slice(0,max);
function parseAiJson(text){
  const raw=String(text||"").trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"");
  try{ return JSON.parse(raw); }catch{}
  const a=raw.indexOf("{"),b=raw.lastIndexOf("}");
  if(a>=0&&b>a){ try{ return JSON.parse(raw.slice(a,b+1)); }catch{} }
  return null;
}
function sanitizePhase(v,dflt){
  const o=v&&typeof v==="object"?v:{};
  return {series:clampInt(o.series,0,10,dflt.series),
    repeticoes:cleanStr(o.repeticoes,30)||dflt.repeticoes,
    descanso:cleanStr(o.descanso,30)||dflt.descanso};
}
function sanitizeAiWorkout(obj){
  const list=Array.isArray(obj?.treinos)?obj.treinos:[];
  if(!list.length) return null;
  const bank=new Map(db.prepare("SELECT name,muscle_group,video_url FROM exercise_library").all()
    .map(r=>[normName(r.name),r]));
  const treinos=[];
  for(const t of list.slice(0,7)){
    if(!t||typeof t!=="object") continue;
    const exercicios=[];
    const rawEx=Array.isArray(t.exercicios)?t.exercicios:(Array.isArray(t.exercises)?t.exercises:[]);
    for(const e of rawEx.slice(0,15)){
      const nome=cleanStr(e?.nome??e?.exercise_name,120); if(!nome) continue;
      const match=bank.get(normName(nome));
      exercicios.push({
        exercise_name:match?match.name:nome,
        muscle_group:match?match.muscle_group:cleanStr(e.grupamento??e.muscle_group,60),
        video_url:match?(match.video_url||""):"",
        method:cleanStr(e.metodo??e.method,200),notes:cleanStr(e.observacoes??e.notes,500),
        warmup:sanitizePhase(e.aquecimento??e.warmup,{series:2,repeticoes:"15",descanso:"60s"}),
        prep:sanitizePhase(e.preparo??e.prep,{series:2,repeticoes:"8",descanso:"90s"}),
        work:sanitizePhase(e.trabalho??e.work,{series:4,repeticoes:"8-10",descanso:"120s"})});
    }
    if(!exercicios.length) continue;
    treinos.push({title:cleanStr(t.titulo??t.title,120)||`Treino ${String.fromCharCode(65+treinos.length)}`,
      day_label:cleanStr(t.dia_label,80),notes:cleanStr(t.observacoes??t.notes,1000),
      weekdays:[...new Set((Array.isArray(t.weekdays)?t.weekdays:[]).map(Number)
        .filter(n=>Number.isInteger(n)&&n>=1&&n<=7))].sort((a,b)=>a-b),
      exercises:exercicios});
  }
  return treinos.length?{treinos}:null;
}
function sanitizeAiDiet(obj){
  const d=obj?.dieta; if(!d||typeof d!=="object") return null;
  const bank=new Map(db.prepare("SELECT name,kcal,protein,carbs,fat,fiber,sodium FROM foods").all()
    .map(r=>[normName(r.name),r]));
  const meals=[];
  const rawMeals=Array.isArray(d.refeicoes)?d.refeicoes:(Array.isArray(d.meals)?d.meals:[]);
  for(const m of rawMeals.slice(0,8)){
    if(!m||typeof m!=="object") continue;
    const items=[];
    const rawItems=Array.isArray(m.itens)?m.itens:(Array.isArray(m.options?.[0]?.items)?m.options[0].items:[]);
    for(const i of rawItems.slice(0,20)){
      const nome=cleanStr(i?.alimento??i?.food_name,160); if(!nome) continue;
      let grams=Number(i.gramas??i.grams); if(!Number.isFinite(grams)||grams<=0) grams=100;
      grams=Math.min(2000,Math.round(grams*10)/10);
      const match=bank.get(normName(nome));
      const k=grams/100, r1=v=>Math.round((Number(v)||0)*k*10)/10;
      items.push({food_name:match?match.name:nome,grams,
        household:cleanStr(i.medida_caseira??i.household,80),
        kcal:match?r1(match.kcal):0,protein:match?r1(match.protein):0,
        carbs:match?r1(match.carbs):0,fat:match?r1(match.fat):0,
        fiber:match?r1(match.fiber):0,sodium:match?r1(match.sodium):0});
    }
    if(!items.length) continue;
    meals.push({name:cleanStr(m.nome??m.name,80)||`Refeição ${meals.length+1}`,
      meal_time:/^\d{2}:\d{2}$/.test(cleanStr(m.horario??m.meal_time,5))?cleanStr(m.horario??m.meal_time,5):"",
      options:[{name:"Opção 1",items}]});
  }
  if(!meals.length) return null;
  return {dieta:{title:cleanStr(d.titulo??d.title,120)||"Dieta",day_type:cleanStr(d.tipo_dia??d.day_type,80),
    supplementation:cleanStr(d.suplementacao_essencial??d.supplementation,2000),
    notes:cleanStr(d.observacoes_finais??d.notes,2000),meals}};
}
function sanitizeAiStructured(kind,obj){
  if(!obj||typeof obj!=="object") return null;
  try{ return kind==="dieta"?sanitizeAiDiet(obj):sanitizeAiWorkout(obj); }
  catch{ return null; }
}
const WEEKDAY_SHORT=["","SEG","TER","QUA","QUI","SEX","SÁB","DOM"];
function renderAiDraftText(kind,structured){
  if(kind==="dieta"){
    const d=structured.dieta,lines=[d.title+(d.day_type?` — ${d.day_type}`:"")];
    for(const m of d.meals){
      lines.push("",`${m.name}${m.meal_time?` (${m.meal_time})`:""}`);
      for(const i of m.options[0].items)
        lines.push(`- ${i.grams} g ${i.food_name}${i.household?` (${i.household})`:""}`);
    }
    if(d.supplementation) lines.push("","Suplementação essencial:",d.supplementation);
    if(d.notes) lines.push("","Observações finais:",d.notes);
    return lines.join("\n");
  }
  const lines=[];
  for(const t of structured.treinos){
    lines.push(`${t.title}${t.day_label?` — ${t.day_label}`:""}${t.weekdays.length?` (${t.weekdays.map(d=>WEEKDAY_SHORT[d]).join(" · ")})`:""}`);
    t.exercises.forEach((e,i)=>{
      const ph=(label,p)=>`${label} ${p.series}x${p.repeticoes} (descanso ${p.descanso})`;
      lines.push(`${i+1}. ${e.exercise_name}${e.muscle_group?` [${e.muscle_group}]`:""}`,
        `   ${ph("Aquecimento",e.warmup)} · ${ph("Preparo",e.prep)} · ${ph("Trabalho",e.work)}`);
      if(e.method) lines.push(`   Método: ${e.method}`);
      if(e.notes) lines.push(`   Obs.: ${e.notes}`);
    });
    if(t.notes) lines.push(`Observações: ${t.notes}`);
    lines.push("");
  }
  return lines.join("\n").trim();
}
function checkinSummaryText(x,label){
  if(!x) return "";
  const v=(val,suf="")=>val==null||val===""?"-":`${val}${suf}`;
  return `${label}: peso jejum ${v(x.weight_prev," kg")} -> ${v(x.weight_now," kg")}; adesão dieta+treino ${v(x.adherence)}/10${x.adherence_reason?` (${x.adherence_reason})`:""}; refeição livre: ${x.free_meal?(x.free_meal_what||"sim"):"não"}; fome ${v(x.hunger)}/10; digestivo: ${x.digestive?(x.digestive_meal||"sim"):"não"}; sono ${v(x.sleep_hours,"h")} qualidade ${v(x.sleep_quality)}/5; pump ${v(x.pump)}/5, energia ${v(x.energy)}/5, força ${v(x.strength)}/5, recuperação ${v(x.recovery)}/5.${x.notes?` Observações do aluno: ${x.notes}`:""}`;
}
function workoutFull(w){
  const exercises=db.prepare("SELECT * FROM workout_exercises WHERE workout_id=? ORDER BY sort,id").all(w.id);
  // Fallback de vídeo: exercício prescrito sem link gravado busca o vídeo
  // salvo no banco de exercícios pelo nome (sem acento/caixa), para o botão
  // "Ver vídeo da execução" aparecer também nos treinos já montados.
  if(exercises.some(e=>!String(e.video_url||"").trim())){
    const byName=new Map();
    for(const r of db.prepare("SELECT name,video_url FROM exercise_library WHERE TRIM(COALESCE(video_url,''))<>''").all())
      byName.set(normName(r.name),r.video_url);
    for(const e of exercises)
      if(!String(e.video_url||"").trim()) e.video_url=byName.get(normName(e.exercise_name))||"";
  }
  return {...w,exercises};
}
function dietFull(d){
  const meals=db.prepare("SELECT * FROM diet_meals WHERE diet_id=? ORDER BY sort,id").all(d.id).map(m=>({...m,
    options:db.prepare("SELECT * FROM diet_options WHERE meal_id=? ORDER BY sort,id").all(m.id).map(o=>({...o,
      items:db.prepare("SELECT * FROM diet_items WHERE option_id=? ORDER BY id").all(o.id)}))}));
  for(const m of meals) for(const o of m.options){
    o.totals={kcal:0,protein:0,carbs:0,fat:0,fiber:0,sodium:0};
    for(const i of o.items) for(const k in o.totals) o.totals[k]+=i[k]||0;
    for(const k in o.totals) o.totals[k]=Math.round(o.totals[k]*10)/10;
  }
  for(const m of meals) m.totals=m.options[0]?.totals||{kcal:0,protein:0,carbs:0,fat:0,fiber:0,sodium:0};
  let totals={kcal:0,protein:0,carbs:0,fat:0,fiber:0,sodium:0};
  for(const m of meals){ const o=m.options[0]; if(o) for(const i of o.items){ totals.kcal+=i.kcal; totals.protein+=i.protein; totals.carbs+=i.carbs; totals.fat+=i.fat; totals.fiber+=i.fiber||0; totals.sodium+=i.sodium||0; } }
  for(const k in totals) totals[k]=Math.round(totals[k]*10)/10;
  return {...d,meals,totals};
}
function saveWorkoutExercises(workoutId,exercises){
  // Edição preserva o id dos exercícios mantidos (logs históricos continuam
  // ligados) e nunca apaga exercise_logs, mesmo se um exercício for trocado.
  const existing=new Map(db.prepare("SELECT id FROM workout_exercises WHERE workout_id=?").all(workoutId).map(r=>[r.id,r]));
  const keep=new Set();
  const ins=db.prepare(`INSERT INTO workout_exercises(workout_id,exercise_name,muscle_group,video_url,method,notes,sort,warmup_sets,warmup_reps,warmup_rest,warmup_load,prep_sets,prep_reps,prep_rest,prep_load,work_sets,work_reps,work_rest,work_load) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const upd=db.prepare(`UPDATE workout_exercises SET exercise_name=?,muscle_group=?,video_url=?,method=?,notes=?,sort=?,warmup_sets=?,warmup_reps=?,warmup_rest=?,warmup_load=?,prep_sets=?,prep_reps=?,prep_rest=?,prep_load=?,work_sets=?,work_reps=?,work_rest=?,work_load=? WHERE id=? AND workout_id=?`);
  const updVideo=db.prepare("UPDATE exercise_library SET video_url=? WHERE name=? AND ?<>''");
  (exercises||[]).forEach((e,i)=>{ updVideo.run(str(e.video_url),str(e.exercise_name),str(e.video_url));
    const vals=[str(e.exercise_name),str(e.muscle_group),str(e.video_url),str(e.method),str(e.notes),i,
    num(e.warmup_sets),str(e.warmup_reps),str(e.warmup_rest),str(e.warmup_load),
    num(e.prep_sets),str(e.prep_reps),str(e.prep_rest),str(e.prep_load),
    num(e.work_sets),str(e.work_reps),str(e.work_rest),str(e.work_load)];
    const eid=Number(e.id);
    if(eid&&existing.has(eid)&&!keep.has(eid)){ keep.add(eid); upd.run(...vals,eid,workoutId); }
    else ins.run(workoutId,...vals); });
  for(const id of existing.keys()) if(!keep.has(id))
    db.prepare("DELETE FROM workout_exercises WHERE id=? AND workout_id=?").run(id,workoutId);
}
function saveDietMeals(dietId,meals){
  db.prepare("DELETE FROM diet_meals WHERE diet_id=?").run(dietId);
  (meals||[]).forEach((m,mi)=>{
    const mealId=db.prepare("INSERT INTO diet_meals(diet_id,name,sort,meal_time) VALUES(?,?,?,?)").run(dietId,str(m.name,`Refeição ${mi+1}`),mi,/^\d{2}:\d{2}$/.test(str(m.meal_time))?str(m.meal_time):"").lastInsertRowid;
    (m.options?.length?m.options:[{name:"Opção 1",items:[]}]).forEach((o,oi)=>{
      const optId=db.prepare("INSERT INTO diet_options(meal_id,name,sort) VALUES(?,?,?)").run(mealId,str(o.name,"Opção"),oi).lastInsertRowid;
      const ins=db.prepare("INSERT INTO diet_items(option_id,food_name,grams,household,kcal,protein,carbs,fat,fiber,sodium) VALUES(?,?,?,?,?,?,?,?,?,?)");
      (o.items||[]).forEach(i=>ins.run(optId,str(i.food_name),num(i.grams,100),str(i.household),num(i.kcal),num(i.protein),num(i.carbs),num(i.fat),num(i.fiber),num(i.sodium)));
    });
  });
}


// ----- Métricas do aluno (ficha do coach), só de dados reais -----
const WEEKDAY_NAMES=["SEG","TER","QUA","QUI","SEX","SÁB","DOM"];
function isoDate(d){ return d.toISOString().slice(0,10); }
function studentMetrics(studentId){
  const today=new Date(); today.setUTCHours(0,0,0,0);
  const dow=(today.getUTCDay()+6)%7; // 0=segunda
  const monday=new Date(today); monday.setUTCDate(today.getUTCDate()-dow);
  const prevMonday=new Date(monday); prevMonday.setUTCDate(monday.getUTCDate()-7);
  const nextMonday=new Date(monday); nextMonday.setUTCDate(monday.getUTCDate()+7);
  const curStart=isoDate(monday),prevStart=isoDate(prevMonday),curEnd=isoDate(nextMonday),todayStr=isoDate(today);
  const logs=db.prepare("SELECT * FROM exercise_logs WHERE student_id=? ORDER BY log_date,id").all(studentId)
    .map(l=>({...l,e1rm:l.load*(1+(l.reps||0)/30)}));
  const workLogs=logs.filter(l=>/trab/.test(String(l.phase||"").toLowerCase()));
  const inRange=(l,a,b)=>l.log_date>=a&&l.log_date<b;
  const cur=workLogs.filter(l=>inRange(l,curStart,curEnd));
  const prev=workLogs.filter(l=>inRange(l,prevStart,curStart));
  const topBy=list=>{ const m=new Map();
    for(const l of list){ const k=l.exercise_name||"Exercício"; if(!m.has(k)||l.e1rm>m.get(k).e1rm) m.set(k,l); } return m; };
  const curTop=topBy(cur),prevTop=topBy(prev);
  let progressing=0,stagnated=0,drops=0; const variations=[],dropNames=[];
  for(const [name,l] of curTop){ const p=prevTop.get(name); if(!p||!p.e1rm) continue;
    const v=(l.e1rm-p.e1rm)/p.e1rm*100; variations.push(v);
    if(v>2) progressing++; else if(v<-2){ drops++; dropNames.push(name); } else stagnated++; }
  variations.sort((a,b)=>a-b);
  const median=variations.length?(variations.length%2?variations[(variations.length-1)/2]
    :(variations[variations.length/2-1]+variations[variations.length/2])/2):null;
  let records=0;
  for(const [name,l] of curTop){
    const before=workLogs.filter(x=>(x.exercise_name||"Exercício")===name&&x.log_date<curStart);
    if(before.length&&l.e1rm>Math.max(...before.map(x=>x.e1rm))) records++;
  }
  const workouts=db.prepare("SELECT * FROM workouts WHERE student_id=? AND published=1").all(studentId).map(workoutFull);
  const plannedDays=[...new Set(workouts.flatMap(w=>parseWeekdays(w.weekdays)))].sort((a,b)=>a-b);
  const registeredDates=[...new Set(logs.filter(l=>inRange(l,curStart,curEnd)).map(l=>l.log_date))];
  const missingDays=plannedDays.filter(d=>{
    const date=new Date(monday); date.setUTCDate(monday.getUTCDate()+d-1);
    return isoDate(date)<=todayStr&&!registeredDates.includes(isoDate(date));
  }).map(d=>WEEKDAY_NAMES[d-1]);
  let prescribed=0;
  for(const w of workouts){ const mult=parseWeekdays(w.weekdays).length||1;
    prescribed+=mult*w.exercises.reduce((a,e)=>a+(Number(e.work_sets)||0),0); }
  const fidelity=prescribed>0?Math.min(100,Math.round(cur.length/prescribed*100)):null;
  const lastCheckin=db.prepare("SELECT MAX(date(created_at)) d FROM checkins WHERE student_id=?").get(studentId)?.d||null;
  let checkinDaysSince=null,checkinOverdueDays=null;
  if(lastCheckin){ checkinDaysSince=Math.round((today-new Date(lastCheckin+"T00:00:00Z"))/864e5);
    checkinOverdueDays=checkinDaysSince>7?checkinDaysSince-7:0; }
  const partial=plannedDays.length?registeredDates.length<plannedDays.length:cur.length===0;
  const signals=[];
  if(checkinOverdueDays>0) signals.push(`Check-in em atraso há ${checkinOverdueDays} dia(s)`);
  if(dropNames.length) signals.push(`Queda de e1RM em: ${dropNames.join(", ")}`);
  if(fidelity!=null&&fidelity<70&&prescribed>0) signals.push(`Fidelidade das top sets em ${fidelity}% nesta semana`);
  if(missingDays.length) signals.push(`Sem registro em: ${missingDays.join(", ")}`);
  // Controle de carga: top set mais recente por exercício + prescrição atual.
  const recentTop=new Map();
  for(const l of workLogs){ const k=l.exercise_name||"Exercício";
    const curR=recentTop.get(k);
    if(!curR||l.log_date>curR.log_date||(l.log_date===curR.log_date&&l.e1rm>curR.e1rm)) recentTop.set(k,l); }
  const prescription=new Map();
  for(const w of workouts) for(const e of w.exercises) prescription.set(e.exercise_name,e);
  const loadControl=[...recentTop.entries()].map(([name,l])=>{ const e=prescription.get(name);
    return {exercise_name:name,muscle_group:l.muscle_group||e?.muscle_group||"",date:l.log_date,
      load:l.load,reps:l.reps,e1rm:Math.round(l.e1rm*10)/10,method:e?.method||"",
      prescription:e?`${e.work_sets||0} séries × ${e.work_reps||"-"} · descanso ${e.work_rest||"-"}`:""}; })
    .sort((a,b)=>b.date.localeCompare(a.date));
  return {weekStart:curStart,weekEnd:isoDate(new Date(nextMonday-864e5)),partial,
    plannedDays:plannedDays.map(d=>WEEKDAY_NAMES[d-1]),plannedCount:plannedDays.length,
    registeredDays:registeredDates.length,missingDays,
    progressing:variations.length?progressing:null,stagnated:variations.length?stagnated:null,
    drops:variations.length?drops:null,records:curTop.size?records:null,
    medianVariation:median==null?null:Math.round(median*10)/10,
    fidelity,prescribedWorkSets:prescribed,loggedWorkSets:cur.length,
    lastCheckin,checkinDaysSince,checkinOverdueDays,signals,loadControl};
}

// ----- Mensagens "Fale com o Medeiros" -----
const MESSAGE_MAX=2000;
function messageBody(b){
  const text=String(b?.body??"").trim();
  if(!text) return {error:"Escreva uma mensagem antes de enviar"};
  if(text.length>MESSAGE_MAX) return {error:`Mensagem muito longa (máximo de ${MESSAGE_MAX} caracteres)`};
  return {text};
}
function conversationMessages(studentId){
  // Últimas 200 mensagens, em ordem cronológica.
  return db.prepare(`SELECT * FROM (SELECT id,student_id,sender,body,read_at,created_at
    FROM messages WHERE student_id=? ORDER BY id DESC LIMIT 200) ORDER BY id ASC`).all(studentId);
}
function insertMessage(studentId,sender,text){
  const id=db.prepare("INSERT INTO messages(student_id,sender,body) VALUES(?,?,?)")
    .run(studentId,sender,text).lastInsertRowid;
  return db.prepare("SELECT id,student_id,sender,body,read_at,created_at FROM messages WHERE id=?").get(id);
}

async function api(req,res,url){
  const p=url.pathname, method=req.method;
  let m;
  const needCoach=()=>{ const a=auth(req); if(!a||a.role!=="coach"){ send(res,401,{error:"Acesso do coach necessário"}); return null;} return a; };
  const needStudent=()=>{ const a=auth(req); if(!a||a.role!=="student"){ send(res,401,{error:"Acesso do aluno necessário"}); return null;} return a; };

  if(p==="/api/me"&&method==="GET"){
    const a=auth(req); const hasCoach=!!db.prepare("SELECT id FROM coach").get();
    if(!a) return send(res,200,{user:null,hasCoach});
    if(a.role==="coach"){ const c=db.prepare("SELECT name,username FROM coach WHERE id=1").get(); return send(res,200,{user:{role:"coach",...c},hasCoach}); }
    const s=db.prepare("SELECT id,name,username,goal,plan,has_diet FROM students WHERE id=?").get(a.userId);
    return send(res,200,{user:s?{role:"student",...s}:null,hasCoach});
  }
  if(p==="/api/setup"&&method==="POST"){
    if(db.prepare("SELECT id FROM coach").get()) return send(res,409,{error:"Coach já configurado"});
    const b=await body(req); if(!b.username||String(b.password||"").length<8) return send(res,400,{error:"Informe usuário e senha com pelo menos 8 caracteres"});
    const {salt,hash}=hashPassword(b.password);
    db.prepare("INSERT INTO coach(id,name,username,pass_hash,salt) VALUES(1,?,?,?,?)").run(str(b.name,"Coach"),str(b.username).trim().toLowerCase(),hash,salt);
    createSession(res,req,"coach",1); return send(res,201,{ok:true});
  }
  if(p==="/api/login"&&method==="POST"){
    const ip=req.headers["x-forwarded-for"]||req.socket.remoteAddress||"";
    const now=Date.now(), att=(loginAttempts.get(ip)||[]).filter(t=>now-t<15*60e3);
    if(att.length>=20) return send(res,429,{error:"Muitas tentativas. Aguarde alguns minutos."});
    const b=await body(req), username=str(b.username).trim().toLowerCase();
    const expectedRole=b.role==="coach"||b.role==="student"?b.role:null;
    const coach=db.prepare("SELECT * FROM coach WHERE username=?").get(username);
    const coachOk=!!(coach&&verifyPassword(b.password,coach.salt,coach.pass_hash));
    const st=db.prepare("SELECT * FROM students WHERE username=? AND status='ativo'").get(username);
    const studentOk=!!(st&&verifyPassword(b.password,st.salt,st.pass_hash));
    const actualRole=coachOk?"coach":studentOk?"student":null;
    if(actualRole&&expectedRole&&actualRole!==expectedRole){
      return send(res,403,{error:actualRole==="student"
        ?"Esse acesso é de aluno. Use a Área do aluno."
        :"Esse acesso é do treinador. Use a Área do treinador."});
    }
    if(coachOk){ createSession(res,req,"coach",1); return send(res,200,{ok:true,role:"coach"}); }
    if(studentOk){ createSession(res,req,"student",st.id); return send(res,200,{ok:true,role:"student"}); }
    att.push(now); loginAttempts.set(ip,att);
    return send(res,401,{error:"Usuário ou senha incorretos"});
  }
  if(p==="/api/coach-reset-password"&&method==="POST"){
    // Redefinição da senha do coach só com código definido pelo próprio
    // Felipe na variável COACH_RESET_CODE do Railway. Sem a variável, ou
    // com código/usuário errados, o erro é genérico e não revela o motivo.
    // Nunca logar código nem senha. Não redefine senha de aluno.
    const generic=()=>send(res,403,{error:"Não foi possível redefinir a senha"});
    const expected=(process.env.COACH_RESET_CODE||"").trim();
    if(!expected) return generic();
    const ip=req.headers["x-forwarded-for"]||req.socket.remoteAddress||"";
    const now=Date.now(), att=(loginAttempts.get("reset:"+ip)||[]).filter(t=>now-t<15*60e3);
    if(att.length>=10) return send(res,429,{error:"Muitas tentativas. Aguarde alguns minutos."});
    const b=await body(req);
    const givenHash=crypto.createHash("sha256").update(String(b.code||"")).digest();
    const expectedHash=crypto.createHash("sha256").update(expected).digest();
    const codeOk=crypto.timingSafeEqual(givenHash,expectedHash);
    const username=str(b.username).trim().toLowerCase();
    const coach=db.prepare("SELECT id FROM coach WHERE username=?").get(username);
    if(!codeOk||!coach){ att.push(now); loginAttempts.set("reset:"+ip,att); return generic(); }
    if(String(b.newPassword||"").length<8) return send(res,400,{error:"Informe uma nova senha com pelo menos 8 caracteres"});
    const {salt,hash}=hashPassword(b.newPassword);
    db.prepare("UPDATE coach SET pass_hash=?,salt=? WHERE id=1").run(hash,salt);
    db.prepare("DELETE FROM sessions WHERE role='coach' AND user_id=1").run();
    loginAttempts.delete("reset:"+ip);
    return send(res,200,{ok:true});
  }
  if(p==="/api/logout"&&method==="POST"){ const a=auth(req); if(a) db.prepare("DELETE FROM sessions WHERE token_hash=?").run(sha(a.token));
    res.setHeader("Set-Cookie","tm_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"); return send(res,200,{ok:true}); }
  if(p==="/api/ranking"&&method==="GET"){ if(!auth(req)) return send(res,401,{error:"Entre para ver o ranking"}); return send(res,200,{ranking:ranking()}); }

  // ----- Aluno -----
  if(p==="/api/student/area"&&method==="GET"){ const a=needStudent(); if(!a) return;
    const student=db.prepare("SELECT id,name,username,goal,plan,plan_value,due_day,due_date,plan_start,has_diet FROM students WHERE id=?").get(a.userId);
    return send(res,200,{student,
      workouts:db.prepare("SELECT * FROM workouts WHERE student_id=? AND published=1 ORDER BY id DESC").all(a.userId).map(workoutFull),
      diets:student?.has_diet===0?[]:db.prepare("SELECT * FROM diets WHERE student_id=? AND published=1 ORDER BY id DESC").all(a.userId).map(dietFull),
      checkins:photosForCheckins(db.prepare("SELECT * FROM checkins WHERE student_id=? ORDER BY id DESC").all(a.userId)),
      volumeSeries:volumeSeries(a.userId), volumeByGroup:volumeByGroup(a.userId), ranking:ranking()});
  }
  if(p==="/api/student/checkins"&&method==="POST"){ const a=needStudent(); if(!a) return;
    const b=await body(req,Math.ceil(PHOTO_MAX_BYTES*3*1.4)+1e6);
    // Valida todas as fotos antes de gravar qualquer coisa.
    const decoded=[];
    for(const pose of POSES){ const raw=b.photos?.[pose]; if(!raw) continue;
      decoded.push({pose,...decodePhoto(raw)}); }
    const id=db.prepare(`INSERT INTO checkins(student_id,weight_prev,weight_now,adherence,adherence_reason,free_meal,free_meal_what,hunger,digestive,digestive_meal,sleep_hours,sleep_quality,pump,energy,strength,recovery,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(a.userId,b.weight_prev??null,b.weight_now??null,b.adherence??null,str(b.adherence_reason),b.free_meal?1:0,str(b.free_meal_what),b.hunger??null,b.digestive?1:0,str(b.digestive_meal),b.sleep_hours??null,b.sleep_quality??null,b.pump??null,b.energy??null,b.strength??null,b.recovery??null,str(b.notes)).lastInsertRowid;
    const written=[];
    try{
      const ins=db.prepare("INSERT INTO checkin_photos(checkin_id,student_id,pose,filename,mime,size) VALUES(?,?,?,?,?,?)");
      for(const ph of decoded){
        const filename=`${crypto.randomBytes(16).toString("hex")}${ph.ext}`;
        fs.writeFileSync(path.join(UPLOAD_DIR,filename),ph.buf,{flag:"wx"});
        written.push({filename});
        ins.run(id,a.userId,ph.pose,filename,ph.mime,ph.buf.length);
      }
    }catch(e){ deletePhotoFiles(written); db.prepare("DELETE FROM checkins WHERE id=?").run(id); throw e; }
    return send(res,201,{ok:true,id,photos:decoded.map(d=>d.pose)});
  }
  if((m=p.match(/^\/api\/checkin-photos\/(\d+)\/file$/))&&method==="GET"){
    const a=auth(req); if(!a) return send(res,401,{error:"Entre para ver a foto"});
    const ph=db.prepare("SELECT * FROM checkin_photos WHERE id=?").get(Number(m[1]));
    if(!ph||(a.role!=="coach"&&ph.student_id!==a.userId)) return send(res,404,{error:"Foto não encontrada"});
    const full=path.join(UPLOAD_DIR,path.basename(ph.filename));
    if(!fs.existsSync(full)) return send(res,404,{error:"Foto não encontrada"});
    res.writeHead(200,{"Content-Type":ph.mime,"Content-Length":fs.statSync(full).size,
      "Cache-Control":"private, no-store","Content-Disposition":"inline"});
    return fs.createReadStream(full).pipe(res);
  }
  // Análise assistida por IA (Gemini): só coach e com chave configurada.
  // Apoio ao coach, nunca diagnóstico.
  if((m=p.match(/^\/api\/checkins\/(\d+)\/ai-analysis$/))&&method==="POST"){ if(!needCoach()) return;
    const checkin=db.prepare("SELECT * FROM checkins WHERE id=?").get(Number(m[1]));
    if(!checkin) return send(res,404,{error:"Check-in não encontrado"});
    if(!AI_CONFIGURED){ const e=aiNotConfiguredError();
      return send(res,e.status,{error:e.error.replace("Nenhum dado saiu do app.","Nenhuma foto foi enviada para fora.")}); }
    const prev=db.prepare("SELECT * FROM checkins WHERE student_id=? AND id<? ORDER BY id DESC LIMIT 1").get(checkin.student_id,checkin.id);
    const poseLabel={front:"frente",side:"lado",back:"costas"};
    const parts=[{text:`Você apoia o coach Felipe Medeiros na leitura de um check-in de consultoria online. Resuma as respostas, aponte mudanças visíveis nas fotos anexadas (frente/lado/costas, quando houver) em relação ao contexto e liste pontos para o coach revisar. Regras: nunca faça diagnóstico médico nem recomendação de tratamento; não estime percentual de gordura com precisão; seja breve e direto, em português; a revisão e a decisão final são sempre do coach.\n\n${checkinSummaryText(checkin,"Check-in atual")}${prev?`\n${checkinSummaryText(prev,"Check-in anterior (só respostas, sem fotos)")}`:""}`}];
    for(const ph of db.prepare("SELECT * FROM checkin_photos WHERE checkin_id=? ORDER BY id").all(checkin.id)){
      const full=path.join(UPLOAD_DIR,path.basename(ph.filename));
      if(!fs.existsSync(full)) continue;
      parts.push({text:`Foto: ${poseLabel[ph.pose]||ph.pose}.`});
      parts.push({inline_data:{mime_type:ph.mime,data:fs.readFileSync(full).toString("base64")}});
    }
    try{
      const analysis=await geminiGenerate(parts,2048);
      return send(res,200,{analysis,warning:"Análise assistida por IA: apoio ao coach, nunca diagnóstico. A decisão final é do coach."});
    }catch(e){ return send(res,e.status||502,{error:e.message}); }
  }
  if(p==="/api/student/messages"&&method==="GET"){ const a=needStudent(); if(!a) return;
    const asked=url.searchParams.get("student_id");
    if(asked!==null&&Number(asked)!==a.userId) return send(res,403,{error:"Você só pode ver a sua conversa"});
    db.prepare("UPDATE messages SET read_at=CURRENT_TIMESTAMP WHERE student_id=? AND sender='coach' AND read_at IS NULL").run(a.userId);
    return send(res,200,{messages:conversationMessages(a.userId)});
  }
  if(p==="/api/student/messages"&&method==="POST"){ const a=needStudent(); if(!a) return; const b=await body(req);
    if(b.student_id!=null&&Number(b.student_id)!==a.userId) return send(res,403,{error:"Você só pode enviar na sua conversa"});
    const v=messageBody(b); if(v.error) return send(res,400,{error:v.error});
    return send(res,201,{ok:true,message:insertMessage(a.userId,"student",v.text)});
  }
  if(p==="/api/student/logs"&&method==="POST"){ const a=needStudent(); if(!a) return; const b=await body(req);
    const ins=db.prepare("INSERT INTO exercise_logs(student_id,workout_exercise_id,exercise_name,muscle_group,phase,set_number,load,reps,volume,log_date) VALUES(?,?,?,?,?,?,?,?,?,COALESCE(?,date('now')))");
    let total=0,count=0;
    for(const l of (b.logs||[])){ const load=num(l.load),reps=Math.round(num(l.reps)); if(load<=0||reps<=0) continue;
      const vol=load*reps; total+=vol; count++;
      ins.run(a.userId,l.workout_exercise_id||null,str(l.exercise_name),str(l.muscle_group),str(l.phase,"trabalho"),Math.round(num(l.set_number,1)),load,reps,vol,l.log_date||null); }
    return send(res,201,{ok:true,count,volume:total,volumeSeries:volumeSeries(a.userId),volumeByGroup:volumeByGroup(a.userId)});
  }

  // ----- Coach -----
  if(p==="/api/dashboard"&&method==="GET"){ if(!needCoach()) return;
    const one=q=>db.prepare(q).get().n;
    return send(res,200,{
      students:one("SELECT COUNT(*) n FROM students WHERE status='ativo'"),
      pendingCheckins:one("SELECT COUNT(*) n FROM checkins WHERE feedback=''"),
      pendingPayments:one("SELECT COUNT(*) n FROM payments WHERE status!='pago'"),
      overduePayments:one("SELECT COUNT(*) n FROM payments WHERE status!='pago' AND due_date<date('now')"),
      receivedMonth:db.prepare("SELECT COALESCE(SUM(amount),0) n FROM payments WHERE status='pago' AND strftime('%Y-%m',COALESCE(paid_date,due_date))=?").get(todayStr().slice(0,7)).n,
      foods:one("SELECT COUNT(*) n FROM foods"), exercises:one("SELECT COUNT(*) n FROM exercise_library"),
      unreadMessages:one("SELECT COUNT(*) n FROM messages WHERE sender='student' AND read_at IS NULL"),
      ranking:ranking().slice(0,5)});
  }
  if(p==="/api/students"&&method==="GET"){ if(!needCoach()) return;
    return send(res,200,{students:db.prepare("SELECT id,name,username,phone,email,goal,plan,plan_value,due_day,due_date,plan_start,has_diet,status,notes,created_at FROM students ORDER BY name").all()}); }
  if(p==="/api/students"&&method==="POST"){ if(!needCoach()) return; const b=await body(req);
    if(!b.name||!b.username||String(b.password||"").length<6) return send(res,400,{error:"Nome, login e senha (mín. 6) são obrigatórios"});
    const {salt,hash}=hashPassword(b.password);
    try{ const pf=studentPlanFields(b,null,true);
      const id=db.prepare("INSERT INTO students(name,username,pass_hash,salt,phone,email,goal,plan,plan_value,due_day,due_date,plan_start,has_diet,status,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(str(b.name),str(b.username).trim().toLowerCase(),hash,salt,str(b.phone),str(b.email),str(b.goal),pf.plan,pf.value,pf.due?Number(pf.due.slice(8,10)):Math.round(num(b.due_day,10)),pf.due,pf.start,hasDietValue(b),str(b.status,"ativo"),str(b.notes)).lastInsertRowid;
      syncPlanPayments(id,str(b.name),pf,true);
      return send(res,201,{ok:true,id}); }catch(e){ return send(res,409,{error:"Login já existe"}); } }
  if((m=p.match(/^\/api\/students\/(\d+)$/))&&(method==="PUT"||method==="DELETE")){ if(!needCoach()) return; const id=Number(m[1]);
    if(method==="DELETE"){ deletePhotoFiles(db.prepare("SELECT filename FROM checkin_photos WHERE student_id=?").all(id));
      db.prepare("DELETE FROM students WHERE id=?").run(id); return send(res,200,{ok:true}); }
    const b=await body(req);
    const existing=db.prepare("SELECT * FROM students WHERE id=?").get(id);
    if(!existing) return send(res,404,{error:"Aluno não encontrado"});
    if(b.password&&String(b.password).length<6) return send(res,400,{error:"Senha mínima de 6 caracteres"});
    const pf=studentPlanFields(b,existing,false);
    try{
    db.prepare("UPDATE students SET name=?,username=?,phone=?,email=?,goal=?,plan=?,plan_value=?,due_day=?,due_date=?,plan_start=?,has_diet=?,status=?,notes=? WHERE id=?")
      .run(str(b.name),str(b.username).trim().toLowerCase(),str(b.phone),str(b.email),str(b.goal),pf.plan,pf.value,pf.due?Number(pf.due.slice(8,10)):Math.round(num(b.due_day,10)),pf.due,pf.start,hasDietValue(b,existing),str(b.status,"ativo"),str(b.notes),id);
    }catch(e){ return send(res,409,{error:"Login já existe"}); }
    syncPlanPayments(id,str(b.name),pf,false);
    if(b.password){ const {salt,hash}=hashPassword(b.password); db.prepare("UPDATE students SET pass_hash=?,salt=? WHERE id=?").run(hash,salt,id); }
    return send(res,200,{ok:true}); }
  if((m=p.match(/^\/api\/students\/(\d+)\/full$/))&&method==="GET"){ if(!needCoach()) return; const id=Number(m[1]);
    const student=db.prepare("SELECT id,name,username,phone,email,goal,plan,plan_value,due_day,due_date,plan_start,has_diet,status,notes FROM students WHERE id=?").get(id);
    if(!student) return send(res,404,{error:"Aluno não encontrado"});
    return send(res,200,{student,aiConfigured:AI_CONFIGURED,
      workouts:db.prepare("SELECT * FROM workouts WHERE student_id=? ORDER BY id DESC").all(id).map(workoutFull),
      diets:db.prepare("SELECT * FROM diets WHERE student_id=? ORDER BY id DESC").all(id).map(dietFull),
      checkins:photosForCheckins(db.prepare("SELECT * FROM checkins WHERE student_id=? ORDER BY id DESC").all(id)),
      payments:db.prepare("SELECT * FROM payments WHERE student_id=? ORDER BY due_date DESC").all(id),
      volumeSeries:volumeSeries(id), volumeByGroup:volumeByGroup(id), metrics:studentMetrics(id),
      logs:db.prepare("SELECT * FROM exercise_logs WHERE student_id=? ORDER BY id DESC LIMIT 100").all(id)}); }

  if(p==="/api/workouts"&&method==="GET"){ if(!needCoach()) return;
    const sid=Number(url.searchParams.get("student_id")||0);
    const rows=sid?db.prepare("SELECT * FROM workouts WHERE student_id=? ORDER BY id DESC").all(sid)
      :db.prepare("SELECT * FROM workouts ORDER BY id DESC").all();
    return send(res,200,{workouts:rows.map(workoutFull)}); }
  if((m=p.match(/^\/api\/workouts\/(\d+)$/))&&method==="GET"){ if(!needCoach()) return;
    const w=db.prepare("SELECT * FROM workouts WHERE id=?").get(Number(m[1]));
    if(!w) return send(res,404,{error:"Treino não encontrado"});
    return send(res,200,{workout:workoutFull(w)}); }
  if(p==="/api/workouts"&&method==="POST"){ if(!needCoach()) return; const b=await body(req);
    const id=db.prepare("INSERT INTO workouts(student_id,title,day_label,weekdays,notes,published) VALUES(?,?,?,?,?,?)").run(num(b.student_id),str(b.title,"Treino"),str(b.day_label),weekdaysValue(b.weekdays),str(b.notes),b.published===false?0:1).lastInsertRowid;
    saveWorkoutExercises(id,b.exercises); return send(res,201,{ok:true,id}); }
  // Atualiza só os dias da semana de um treino (chips SEG–DOM da ficha e do
  // montador), sem reabrir a edição completa nem tocar nos logs do aluno.
  // Convenção do app: 1=SEG ... 7=DOM.
  if((m=p.match(/^\/api\/workouts\/(\d+)\/weekdays$/))&&method==="PUT"){ if(!needCoach()) return; const id=Number(m[1]);
    const b=await body(req);
    if(!Array.isArray(b.weekdays)||b.weekdays.some(d=>!Number.isInteger(Number(d))||Number(d)<1||Number(d)>7))
      return send(res,400,{error:"Dias da semana inválidos (use SEG a DOM)"});
    const weekdays=weekdaysValue(b.weekdays);
    const info=db.prepare("UPDATE workouts SET weekdays=? WHERE id=?").run(weekdays,id);
    if(!info.changes) return send(res,404,{error:"Treino não encontrado"});
    const w=db.prepare("SELECT * FROM workouts WHERE id=?").get(id);
    return send(res,200,{ok:true,weekdays:parseWeekdays(weekdays),workout:workoutFull(w)}); }
  if((m=p.match(/^\/api\/workouts\/(\d+)$/))&&(method==="PUT"||method==="DELETE")){ if(!needCoach()) return; const id=Number(m[1]);
    if(method==="DELETE"){ db.prepare("DELETE FROM workouts WHERE id=?").run(id); return send(res,200,{ok:true}); }
    const b=await body(req);
    const existingW=db.prepare("SELECT id,published FROM workouts WHERE id=?").get(id);
    if(!existingW) return send(res,404,{error:"Treino não encontrado"});
    const publishedW=b.published===true?1:b.published===false?0:(existingW.published?1:0);
    db.prepare("UPDATE workouts SET title=?,day_label=?,weekdays=?,notes=?,published=? WHERE id=?").run(str(b.title),str(b.day_label),weekdaysValue(b.weekdays),str(b.notes),publishedW,id);
    saveWorkoutExercises(id,b.exercises); return send(res,200,{ok:true}); }

  if(p==="/api/diets"&&method==="POST"){ if(!needCoach()) return; const b=await body(req);
    const id=db.prepare("INSERT INTO diets(student_id,title,day_type,goal_kcal,goal_protein,goal_carbs,goal_fat,supplementation,cardio,protocol,peptides,notes,published) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(num(b.student_id),str(b.title,"Dieta"),str(b.day_type),num(b.goal_kcal),num(b.goal_protein),num(b.goal_carbs),num(b.goal_fat),str(b.supplementation),str(b.cardio),str(b.protocol),str(b.peptides),str(b.notes),b.published===false?0:1).lastInsertRowid;
    saveDietMeals(id,b.meals); return send(res,201,{ok:true,id}); }
  if((m=p.match(/^\/api\/diets\/(\d+)$/))&&(method==="PUT"||method==="DELETE")){ if(!needCoach()) return; const id=Number(m[1]);
    if(method==="DELETE"){ db.prepare("DELETE FROM diets WHERE id=?").run(id); return send(res,200,{ok:true}); }
    const b=await body(req);
    const existingD=db.prepare("SELECT id,published FROM diets WHERE id=?").get(id);
    if(!existingD) return send(res,404,{error:"Dieta não encontrada"});
    const publishedD=b.published===true?1:b.published===false?0:(existingD.published?1:0);
    db.prepare("UPDATE diets SET title=?,day_type=?,goal_kcal=?,goal_protein=?,goal_carbs=?,goal_fat=?,supplementation=?,cardio=?,protocol=?,peptides=?,notes=?,published=?,version=version+1 WHERE id=?")
      .run(str(b.title),str(b.day_type),num(b.goal_kcal),num(b.goal_protein),num(b.goal_carbs),num(b.goal_fat),str(b.supplementation),str(b.cardio),str(b.protocol),str(b.peptides),str(b.notes),publishedD,id);
    saveDietMeals(id,b.meals); return send(res,200,{ok:true}); }

  if(p==="/api/checkins"&&method==="GET"){ if(!needCoach()) return;
    return send(res,200,{aiConfigured:AI_CONFIGURED,aiProvider:AI_CONFIGURED?"gemini":null,
      checkins:photosForCheckins(db.prepare("SELECT c.*,s.name student_name FROM checkins c JOIN students s ON s.id=c.student_id ORDER BY c.id DESC").all())}); }
  if((m=p.match(/^\/api\/checkins\/(\d+)\/feedback$/))&&method==="PUT"){ if(!needCoach()) return; const b=await body(req);
    db.prepare("UPDATE checkins SET feedback=?,feedback_at=CURRENT_TIMESTAMP WHERE id=?").run(str(b.feedback),Number(m[1])); return send(res,200,{ok:true}); }

  if(p==="/api/messages/conversations"&&method==="GET"){ if(!needCoach()) return;
    const conversations=db.prepare(`SELECT s.id student_id,s.name,s.username,s.status,
      (SELECT COUNT(*) FROM messages m WHERE m.student_id=s.id AND m.sender='student' AND m.read_at IS NULL) unread_count,
      (SELECT COUNT(*) FROM messages m WHERE m.student_id=s.id) total_messages,
      (SELECT m.body FROM messages m WHERE m.student_id=s.id ORDER BY m.id DESC LIMIT 1) last_message,
      (SELECT m.sender FROM messages m WHERE m.student_id=s.id ORDER BY m.id DESC LIMIT 1) last_sender,
      (SELECT m.created_at FROM messages m WHERE m.student_id=s.id ORDER BY m.id DESC LIMIT 1) last_message_at,
      (SELECT MAX(m.id) FROM messages m WHERE m.student_id=s.id) last_message_id
      FROM students s
      ORDER BY (last_message_id IS NULL),last_message_id DESC,s.name`).all();
    return send(res,200,{conversations});
  }
  if((m=p.match(/^\/api\/messages\/(\d+)$/))&&method==="GET"){ if(!needCoach()) return; const id=Number(m[1]);
    const student=db.prepare("SELECT id,name,username,status FROM students WHERE id=?").get(id);
    if(!student) return send(res,404,{error:"Aluno não encontrado"});
    db.prepare("UPDATE messages SET read_at=CURRENT_TIMESTAMP WHERE student_id=? AND sender='student' AND read_at IS NULL").run(id);
    return send(res,200,{student,messages:conversationMessages(id)});
  }
  if((m=p.match(/^\/api\/messages\/(\d+)$/))&&method==="POST"){ if(!needCoach()) return; const id=Number(m[1]);
    const student=db.prepare("SELECT id FROM students WHERE id=?").get(id);
    if(!student) return send(res,404,{error:"Aluno não encontrado"});
    const b=await body(req); const v=messageBody(b); if(v.error) return send(res,400,{error:v.error});
    return send(res,201,{ok:true,message:insertMessage(id,"coach",v.text)});
  }

  // Importar vídeos em lote: coach cola uma linha por exercício
  // ("Nome - https://youtube.com/...", com ; | ou só espaço). Casa o nome
  // com o banco sem acento/caixa/espaços extras e grava o video_url.
  // Não cria exercício novo nem apaga vídeo de quem não está na lista;
  // se o mesmo exercício repetir, vale a última linha.
  if(p==="/api/exercise-library/import-videos"&&method==="POST"){ if(!needCoach()) return;
    const b=await body(req,1e6);
    const raw=Array.isArray(b.lines)?b.lines.map(x=>String(x??"")).join("\n")
      :strLong(b.text??b.content);
    const lines=raw.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
    if(!lines.length) return send(res,400,{error:"Cole a lista com nome do exercício e link do vídeo, uma linha por exercício"});
    if(lines.length>500) return send(res,400,{error:"Lista muito grande: importe no máximo 500 linhas por vez"});
    const bank=new Map();
    for(const r of db.prepare("SELECT id,name FROM exercise_library ORDER BY id").all()){
      const key=normName(r.name);
      if(!bank.has(key)) bank.set(key,[]);
      bank.get(key).push(r);
    }
    const updates=new Map(); // normName -> {name,video_url,rows}
    const notFound=[], notFoundSeen=new Set(), invalid=[];
    for(const line of lines){
      const urlMatch=line.match(/https?:\/\/[^\s"'<>]+/i);
      if(!urlMatch){ invalid.push({line,reason:"sem link (http/https)"}); continue; }
      const videoUrl=urlMatch[0].replace(/[)\]}.,;]+$/,"");
      let parsed=null;
      try{ parsed=new URL(videoUrl); }catch{}
      if(!parsed||!/^https?:$/.test(parsed.protocol)||!parsed.hostname.includes(".")||videoUrl.length>1000){
        invalid.push({line,reason:"link inválido"}); continue;
      }
      const name=line.replace(urlMatch[0],"")
        .replace(/^\s*(?:[-•*]|\d+[.)])\s*/,"")
        .replace(/^[\s\-–—:;|,"']+|[\s\-–—:;|,"']+$/g,"")
        .replace(/\s+/g," ").trim();
      if(!name){ invalid.push({line,reason:"sem nome do exercício"}); continue; }
      const rows=bank.get(normName(name));
      if(!rows){ if(!notFoundSeen.has(normName(name))){ notFoundSeen.add(normName(name)); notFound.push(name); } continue; }
      updates.set(normName(name),{name:rows[0].name,video_url:videoUrl,rows});
    }
    const upd=db.prepare("UPDATE exercise_library SET video_url=? WHERE id=?");
    db.exec("BEGIN");
    try{
      for(const u of updates.values()) for(const r of u.rows) upd.run(u.video_url,r.id);
      db.exec("COMMIT");
    }catch(e){ db.exec("ROLLBACK"); throw e; }
    const savedItems=[...updates.values()].map(u=>({name:u.name,video_url:u.video_url}));
    return send(res,200,{ok:true,saved:savedItems.length,savedItems,notFound,invalid});
  }
  const crud={
    "/api/foods":{table:"foods",fields:[...FOOD_COLUMNS,"source","custom"],nums:[...FOOD_COLUMNS.filter(c=>c!=="name"&&c!=="category"),"custom"],order:"name"},
    "/api/exercise-library":{table:"exercise_library",fields:["name","muscle_group","video_url","custom"],nums:["custom"],order:"muscle_group,name"},
    "/api/payments":{table:"payments",fields:["student_id","description","amount","due_date","paid_date","status"],nums:["student_id","amount"],order:"due_date DESC"},
    "/api/obligations":{table:"obligations",fields:["student_id","title","due_date","done","notes"],nums:["student_id","done"],order:"done,due_date"},
  };
  for(const [route,cfg] of Object.entries(crud)){
    if(p===route&&method==="GET"){ if(!needCoach()) return;
      const q=str(url.searchParams.get("q")).toLowerCase();
      let rows=db.prepare(`SELECT * FROM ${cfg.table} ORDER BY ${cfg.order}`).all();
      if(q) rows=rows.filter(r=>JSON.stringify(r).toLowerCase().includes(q));
      return send(res,200,{items:rows}); }
    if(p===route&&method==="POST"){ if(!needCoach()) return; const b=await body(req);
      const vals=cfg.fields.map(f=>{let v=cfg.nums.includes(f)?(b[f]===""||b[f]==null?null:num(b[f])):(b[f]===""?null:str(b[f])); if(f==="student_id"&&!v) v=null; if(f==="custom") v=num(b[f]); return v;});
      try{ const id=db.prepare(`INSERT INTO ${cfg.table}(${cfg.fields.join(",")}) VALUES(${cfg.fields.map(()=>"?").join(",")})`).run(...vals).lastInsertRowid;
        return send(res,201,{ok:true,id}); }catch(e){ return send(res,409,{error:"Registro já existe ou inválido"}); } }
    const mm=p.match(new RegExp("^"+route.replace(/\//g,"\\/")+"\\/(\\d+)$"));
    if(mm&&(method==="PUT"||method==="DELETE")){ if(!needCoach()) return; const id=Number(mm[1]);
      if(method==="DELETE"){ db.prepare(`DELETE FROM ${cfg.table} WHERE id=?`).run(id); return send(res,200,{ok:true}); }
      const b=await body(req); const vals=cfg.fields.map(f=>{let v=cfg.nums.includes(f)?(b[f]===""||b[f]==null?null:num(b[f])):(b[f]===""?null:str(b[f])); if(f==="student_id"&&!v) v=null; if(f==="custom") v=num(b[f]); return v;});
      try{ db.prepare(`UPDATE ${cfg.table} SET ${cfg.fields.map(f=>f+"=?").join(",")} WHERE id=?`).run(...vals,id); return send(res,200,{ok:true}); }
      catch(e){ return send(res,409,{error:"Registro já existe ou inválido"}); } }
  }
  // ----- IA (Gemini): acervo/metodologia do coach + rascunho -----
  if(p==="/api/ai-archive"&&method==="GET"){ if(!needCoach()) return;
    return send(res,200,{aiConfigured:AI_CONFIGURED,aiProvider:AI_CONFIGURED?"gemini":null,aiModel:AI_CONFIGURED?AI_MODEL:null,
      items:db.prepare("SELECT id,title,kind,content,created_at FROM ai_archive ORDER BY id DESC").all()}); }
  if(p==="/api/ai-archive"&&method==="POST"){ if(!needCoach()) return; const b=await body(req,2e6);
    if(!str(b.title)||!strLong(b.content)) return send(res,400,{error:"Informe título e o texto do acervo/metodologia"});
    const kind=["treino","dieta","metodologia"].includes(b.kind)?b.kind:"metodologia";
    const id=db.prepare("INSERT INTO ai_archive(title,kind,content) VALUES(?,?,?)").run(str(b.title),kind,strLong(b.content)).lastInsertRowid;
    return send(res,201,{ok:true,id}); }
  // Importar acervo: cola um texto grande (ex.: o modelo preenchido) e salva
  // como itens, separando pelos títulos Markdown (# / ##) quando houver.
  if(p==="/api/ai-archive/import"&&method==="POST"){ if(!needCoach()) return; const b=await body(req,2e6);
    const raw=strLong(b.content).trim();
    if(!raw) return send(res,400,{error:"Cole o texto do acervo para importar"});
    const chunks=[];
    let title=str(b.title)||"Acervo importado", buf=[];
    const flush=()=>{ const content=buf.join("\n").trim();
      if(content.length>=20) chunks.push({title:title.slice(0,200),content}); buf=[]; };
    for(const line of raw.split(/\r?\n/)){
      const h=line.match(/^#{1,2}\s+(.+)$/);
      if(h){ flush(); title=h[1].trim(); } else buf.push(line);
    }
    flush();
    if(!chunks.length) chunks.push({title:title.slice(0,200),content:raw});
    const kindOf=t=>/dieta|aliment|refei/i.test(t)?"dieta":/treino|exerc/i.test(t)?"treino":"metodologia";
    const ins=db.prepare("INSERT INTO ai_archive(title,kind,content) VALUES(?,?,?)");
    db.exec("BEGIN");
    try{ for(const ch of chunks.slice(0,100)) ins.run(ch.title,kindOf(ch.title),ch.content); db.exec("COMMIT"); }
    catch(e){ db.exec("ROLLBACK"); throw e; }
    return send(res,201,{ok:true,imported:Math.min(chunks.length,100)}); }
  if((m=p.match(/^\/api\/ai-archive\/(\d+)$/))&&method==="DELETE"){ if(!needCoach()) return;
    db.prepare("DELETE FROM ai_archive WHERE id=?").run(Number(m[1])); return send(res,200,{ok:true}); }
  // Gerar rascunho de treino/dieta com Gemini a partir do acervo. O resultado
  // é só um rascunho para revisão/edição do coach, nunca envio ao aluno.
  if(p==="/api/ai-draft"&&method==="POST"){ if(!needCoach()) return; const b=await body(req,2e6);
    const kind=b.kind==="dieta"?"dieta":"treino";
    const instructions=String(b.instructions??b.context??"");
    if(instructions.length>4000) return send(res,400,{error:"Instruções muito longas (máx. 4.000 caracteres). Resuma o pedido."});
    let student=null;
    if(b.student_id){
      student=db.prepare("SELECT id,name,plan,has_diet FROM students WHERE id=?").get(num(b.student_id));
      if(!student) return send(res,404,{error:"Aluno não encontrado"});
    }
    if(kind==="dieta"&&student&&student.has_diet===0)
      return send(res,400,{error:`${student.name} é aluno Só treino: não gero rascunho de dieta para ele. Se o serviço mudou, ajuste na ficha do aluno.`});
    const {prompt,archiveCount}=aiDraftPrompt(kind,student,instructions.trim());
    if(!AI_CONFIGURED){ const e=aiNotConfiguredError();
      return send(res,e.status,{error:`${e.error} Acervo registrado até agora: ${archiveCount} texto(s).`,archiveCount}); }
    try{
      const raw=await geminiGenerate([{text:prompt}],6144,{schema:AI_DRAFT_SCHEMA[kind]});
      const structured=sanitizeAiStructured(kind,parseAiJson(raw));
      const draft=structured?renderAiDraftText(kind,structured):raw;
      return send(res,200,{draft,structured,kind,student_id:student?student.id:null,archiveCount,
        warning:structured
          ? "Rascunho gerado por IA a partir do seu acervo. Monte para o aluno, altere o que quiser e só aprove quando estiver do seu jeito — nada aparece para o aluno antes da sua aprovação."
          : "Rascunho gerado por IA a partir do seu acervo (só texto desta vez). Revise e edite antes de montar para o aluno — nada foi enviado automaticamente."});
    }catch(e){ return send(res,e.status||502,{error:e.message,archiveCount}); }
  }
  // Aplicar o rascunho estruturado da IA como treino/dieta MONTADO mas NÃO
  // publicado (published=0, ai_draft=1): o coach abre no montador, altera o
  // que quiser e só depois aprova. Nada aparece para o aluno antes disso.
  // O JSON é revalidado aqui — nunca confiar cegamente na saída do modelo
  // nem no corpo enviado pelo navegador.
  if(p==="/api/ai-draft/apply"&&method==="POST"){ if(!needCoach()) return; const b=await body(req,2e6);
    const kind=b.kind==="dieta"?"dieta":"treino";
    const student=db.prepare("SELECT id,name,has_diet FROM students WHERE id=?").get(num(b.student_id));
    if(!student) return send(res,400,{error:"Selecione o aluno para montar o rascunho da IA"});
    if(kind==="dieta"&&student.has_diet===0)
      return send(res,400,{error:`${student.name} é aluno Só treino: não monto rascunho de dieta para ele. Se o serviço mudou, ajuste na ficha do aluno.`});
    const structured=sanitizeAiStructured(kind,b.structured);
    if(!structured) return send(res,400,{error:"Rascunho sem estrutura válida para montar. Gere de novo ou use o texto como base manual."});
    const created={workouts:[],diets:[]};
    db.exec("BEGIN");
    try{
      if(kind==="treino"){
        for(const t of structured.treinos){
          const id=db.prepare("INSERT INTO workouts(student_id,title,day_label,weekdays,notes,published,ai_draft) VALUES(?,?,?,?,?,0,1)")
            .run(student.id,t.title,t.day_label,weekdaysValue(t.weekdays),t.notes).lastInsertRowid;
          saveWorkoutExercises(id,t.exercises.map(e=>({exercise_name:e.exercise_name,muscle_group:e.muscle_group,
            video_url:e.video_url,method:e.method,notes:e.notes,
            warmup_sets:e.warmup.series,warmup_reps:e.warmup.repeticoes,warmup_rest:e.warmup.descanso,warmup_load:"",
            prep_sets:e.prep.series,prep_reps:e.prep.repeticoes,prep_rest:e.prep.descanso,prep_load:"",
            work_sets:e.work.series,work_reps:e.work.repeticoes,work_rest:e.work.descanso,work_load:""})));
          created.workouts.push(id);
        }
      }else{
        const d=structured.dieta;
        const id=db.prepare("INSERT INTO diets(student_id,title,day_type,supplementation,notes,published,ai_draft) VALUES(?,?,?,?,?,0,1)")
          .run(student.id,d.title,d.day_type,d.supplementation,d.notes).lastInsertRowid;
        saveDietMeals(id,d.meals);
        created.diets.push(id);
      }
      db.exec("COMMIT");
    }catch(e){ db.exec("ROLLBACK"); throw e; }
    return send(res,201,{ok:true,kind,student_id:student.id,
      workouts:created.workouts.map(id=>workoutFull(db.prepare("SELECT * FROM workouts WHERE id=?").get(id))),
      diets:created.diets.map(id=>dietFull(db.prepare("SELECT * FROM diets WHERE id=?").get(id)))});
  }
  // Aprovar e publicar um rascunho (só coach). A partir daqui o aluno vê.
  if((m=p.match(/^\/api\/(workouts|diets)\/(\d+)\/publish$/))&&method==="POST"){ if(!needCoach()) return;
    const table=m[1],id=Number(m[2]);
    const info=db.prepare(`UPDATE ${table} SET published=1 WHERE id=?`).run(id);
    if(!info.changes) return send(res,404,{error:table==="workouts"?"Treino não encontrado":"Dieta não encontrada"});
    return send(res,200,{ok:true,id,published:1});
  }
  // Aprovar todos os rascunhos pendentes de um aluno (opcional: kind).
  if((m=p.match(/^\/api\/students\/(\d+)\/publish-drafts$/))&&method==="POST"){ if(!needCoach()) return;
    const sid=Number(m[1]); const b=await body(req);
    if(!db.prepare("SELECT id FROM students WHERE id=?").get(sid)) return send(res,404,{error:"Aluno não encontrado"});
    let workouts=0,diets=0;
    if(b.kind!=="dieta") workouts=db.prepare("UPDATE workouts SET published=1 WHERE student_id=? AND published=0").run(sid).changes;
    if(b.kind!=="treino") diets=db.prepare("UPDATE diets SET published=1 WHERE student_id=? AND published=0").run(sid).changes;
    return send(res,200,{ok:true,workouts,diets});
  }
  if(p==="/api/settings"&&method==="GET"){ if(!needCoach()) return;
    const o={}; for(const r of db.prepare("SELECT * FROM settings").all()) o[r.key]=r.value; return send(res,200,{settings:o}); }
  if(p==="/api/settings"&&method==="PUT"){ if(!needCoach()) return; const b=await body(req);
    const up=db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
    for(const [k,v] of Object.entries(b.settings||{})) up.run(str(k),str(v)); return send(res,200,{ok:true}); }

  return send(res,404,{error:"Rota não encontrada"});
}

const MIME={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".jpg":"image/jpeg",".png":"image/png",".svg":"image/svg+xml"};
const server=http.createServer(async(req,res)=>{
  res.setHeader("X-Content-Type-Options","nosniff"); res.setHeader("X-Frame-Options","DENY"); res.setHeader("Referrer-Policy","same-origin");
  const url=new URL(req.url,"http://localhost");
  try{
    if(url.pathname.startsWith("/api/")) return await api(req,res,url);
    let file=url.pathname==="/"?"index.html":url.pathname.slice(1);
    if(!/^[a-zA-Z0-9._-]+$/.test(file)) file="index.html";
    let full=path.join(__dirname,"public",file);
    if(!fs.existsSync(full)&&fs.existsSync(path.join(__dirname,file))) full=path.join(__dirname,file);
    if(file==="logo.jpg"&&!fs.existsSync(full)&&fs.existsSync(full+".b64")){
      res.writeHead(200,{"Content-Type":"image/jpeg","Cache-Control":"no-cache"});
      return res.end(Buffer.from(fs.readFileSync(full+".b64","utf8"),"base64"));
    }
    if(fs.existsSync(full)&&fs.statSync(full).isFile()){
      const st=fs.statSync(full);
      const etag=`"${st.size}-${Math.floor(st.mtimeMs)}"`;
      const headers={"Content-Type":MIME[path.extname(full)]||"application/octet-stream","Cache-Control":"no-cache","ETag":etag,"Last-Modified":st.mtime.toUTCString()};
      const inm=req.headers["if-none-match"];
      const ims=req.headers["if-modified-since"];
      if((inm&&inm.split(",").map(s=>s.trim()).includes(etag))||(!inm&&ims&&Math.floor(st.mtimeMs/1000)<=Math.floor(Date.parse(ims)/1000))){
        res.writeHead(304,headers); return res.end();
      }
      res.writeHead(200,headers);
      return fs.createReadStream(full).pipe(res);
    }
    res.writeHead(200,{"Content-Type":MIME[".html"],"Cache-Control":"no-cache"});
    const idx=fs.existsSync(path.join(__dirname,"public","index.html"))?path.join(__dirname,"public","index.html"):path.join(__dirname,"index.html");
    return fs.createReadStream(idx).pipe(res);
  }catch(e){ if(e.status){ if(!res.headersSent) send(res,e.status,{error:e.message}); return; }
    console.error(e); if(!res.headersSent) send(res,500,{error:"Erro interno"}); }
});
server.listen(PORT,()=>console.log(`Team Medeiros rodando na porta ${PORT} | banco: ${DB_PATH}`));
