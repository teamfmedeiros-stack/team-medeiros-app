const $=s=>document.querySelector(s), app=$("#app");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=v=>Number(v||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const fmtDate=v=>{const m=String(v||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}/${m[2]}/${m[1]}`:"-";};
// Planos da consultoria e valores padrão (Felipe, 2026-12-10).
const PLANS=[["Mensal",350],["Trimestral",800],["Semestral",1400],["Anual",2400]];
const PLAN_MONTHS={Mensal:1,Trimestral:3,Semestral:6,Anual:12};
const todayLocal=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;};
// Soma meses tratando fim de mês: 31/01 + 1 mês = 28/02.
function addMonthsStr(dateStr,months){
  const m=String(dateStr||"").match(/^(\d{4})-(\d{2})-(\d{2})$/); if(!m||!months) return "";
  let y=Number(m[1]),mo=Number(m[2]),day=Number(m[3]);
  const total=(y*12+(mo-1))+months; y=Math.floor(total/12); mo=(total%12)+1;
  day=Math.min(day,new Date(y,mo,0).getDate());
  return `${y}-${String(mo).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
}
function planOptions(current){
  const cur=String(current||"").trim();
  const match=PLANS.find(([n])=>n.toLowerCase()===cur.toLowerCase());
  let html=`<option value="" ${cur?"":"selected"}>Selecione o plano</option>`;
  // Plano antigo em texto livre continua selecionável/exibido sem quebrar.
  if(cur&&!match) html+=`<option value="${esc(cur)}" selected>${esc(cur)} (plano antigo)</option>`;
  html+=PLANS.map(([n,v])=>`<option value="${n}" ${match&&match[0]===n?"selected":""}>${n} — ${money(v)}</option>`).join("");
  return html;
}
// Serviço: Treino + Dieta (has_diet=1) ou Só treino (0, sem aba Dieta).
function serviceOptions(hasDiet){
  const only=hasDiet===0||hasDiet==="0";
  return `<option value="1" ${only?"":"selected"}>Treino + Dieta</option><option value="0" ${only?"selected":""}>Só treino</option>`;
}
// Ao trocar o plano, o valor volta ao padrão dele; depois o coach pode
// ajustar o valor manualmente (ex.: desconto) sem travar. Trocar plano ou
// data de início recalcula o vencimento (início + duração do plano); o
// vencimento continua editável manualmente depois.
function bindPlan(form){
  const sel=form?.querySelector('[name="plan"]'), val=form?.querySelector('[name="plan_value"]');
  const start=form?.querySelector('[name="plan_start"]'), due=form?.querySelector('[name="due_date"]');
  if(!sel||!val) return;
  const recalcDue=()=>{ const months=PLAN_MONTHS[sel.value];
    if(months&&start?.value&&due) due.value=addMonthsStr(start.value,months); };
  sel.onchange=()=>{ const p=PLANS.find(([n])=>n===sel.value); if(p) val.value=p[1]; recalcDue(); };
  if(start) start.onchange=recalcDue;
}
const WEEKDAYS=[[1,"SEG"],[2,"TER"],[3,"QUA"],[4,"QUI"],[5,"SEX"],[6,"SÁB"],[7,"DOM"]];
const parseWeekdays=v=>{try{const a=Array.isArray(v)?v:JSON.parse(v||"[]");return a.map(Number).filter(n=>n>=1&&n<=7);}catch{return[];}};
const todayWeekday=()=>((new Date().getDay()+6)%7)+1;
function weekBarHtml(workouts,selectedDay,clickable){
  const today=todayWeekday();
  return `<div class="weekbar">${WEEKDAYS.map(([d,label])=>{
    const ws=(workouts||[]).filter(w=>parseWeekdays(w.weekdays).includes(d));
    const txt=ws.length?ws.map(w=>esc(w.title)).join(" + "):"Descanso";
    return `<${clickable?"button type=\"button\"":"div"} class="weekday${d===today?" today":""}${d===selectedDay?" selected":""}${ws.length?"":" rest"}" ${clickable?`data-weekday="${d}"`:""}>
      <b>${label}</b><span>${txt}</span>${d===today?'<small>hoje</small>':""}</${clickable?"button":"div"}>`;}).join("")}</div>`;
}

const weekdayText=w=>{const days=parseWeekdays(w?.weekdays);return days.length?days.map(d=>WEEKDAYS.find(x=>x[0]===d)?.[1]).filter(Boolean).join(" · "):"Sem dias marcados";};
const workoutGroups=w=>[...new Set((w?.exercises||[]).map(e=>String(e.muscle_group||"").trim()).filter(Boolean))];
function workoutDayChipsHtml(w){
  const days=parseWeekdays(w.weekdays);
  return `<div class="row day-chips" aria-label="Dias de ${esc(w.title)}">${WEEKDAYS.map(([d,l])=>`<button type="button" class="chip mini${days.includes(d)?" selected":""}" data-workout-day="${w.id}" data-day="${d}" aria-pressed="${days.includes(d)}">${l}</button>`).join("")}<span class="save-status" data-days-status="${w.id}"></span></div>`;
}
const isDraft=x=>x&&Number(x.published)===0;
const draftBadge=x=>isDraft(x)?` <span class="badge draft-badge">Rascunho IA — aguardando sua aprovação</span>`:"";
function draftActionsHtml(kind,x){
  if(!isDraft(x)) return "";
  return `<div class="row draft-actions">
    <button type="button" class="small" data-publish-${kind}="${x.id}">Aprovar e publicar para o aluno</button>
    <button type="button" class="small danger" data-delete-${kind}-draft="${x.id}">Excluir rascunho</button></div>
  <p class="muted">Este rascunho ainda <b>não aparece para o aluno</b>. Edite o que quiser e aprove quando estiver do seu jeito.</p>`;
}
// Aprovar/excluir rascunho onde quer que o resumo apareça (ficha, montador,
// tela de salvo). onDone recarrega a tela atual.
function bindDraftActions(root,onDone){
  const bind=(attr,fn)=>root.querySelectorAll(`[${attr}]`).forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    try{await fn(b.getAttribute(attr));if(onDone)await onDone();}
    catch(err){toast(err.message);b.disabled=false;}});
  bind("data-publish-workout",async id=>{await api(`/api/workouts/${id}/publish`,{method:"POST",body:{}});toast("Treino aprovado e publicado para o aluno");});
  bind("data-publish-diet",async id=>{await api(`/api/diets/${id}/publish`,{method:"POST",body:{}});toast("Dieta aprovada e publicada para o aluno");});
  bind("data-delete-workout-draft",async id=>{if(!confirm("Excluir este rascunho de treino?"))throw new Error("Exclusão cancelada");
    await api(`/api/workouts/${id}`,{method:"DELETE"});toast("Rascunho excluído");});
  bind("data-delete-diet-draft",async id=>{if(!confirm("Excluir este rascunho de dieta?"))throw new Error("Exclusão cancelada");
    await api(`/api/diets/${id}`,{method:"DELETE"});toast("Rascunho excluído");});
}
function workoutSummaryHtml(w,currentId){
  const groups=workoutGroups(w);
  return `<div class="phase workout-summary${isDraft(w)?" is-draft":""}" data-workout-summary="${w.id}">
    <div class="flow-head"><div><b>${esc(w.title)}</b>${w.day_label?` <span class="muted">${esc(w.day_label)}</span>`:""}${draftBadge(w)}
    <div class="muted">${groups.length?esc(groups.join(" · "))+" · ":""}${w.exercises?.length||0} exercício(s) · Dias: <span data-days-text="${w.id}">${weekdayText(w)}</span></div></div>
    <button type="button" class="small" data-edit-workout="${w.id}" ${Number(currentId)===Number(w.id)?"disabled":""}>${Number(currentId)===Number(w.id)?"Editando agora":"Editar"}</button></div>
    <p class="muted flow-label">Dias deste treino — toque para salvar:</p>${workoutDayChipsHtml(w)}
    ${draftActionsHtml("workout",w)}
  </div>`;
}
function dietSummaryHtml(x,currentId){
  return `<div class="phase diet-summary${isDraft(x)?" is-draft":""}"><div class="flow-head"><div><b>${esc(x.title)}</b>${x.day_type?` <span class="muted">${esc(x.day_type)}</span>`:""} <span class="badge">v${x.version}</span>${draftBadge(x)}
  <div class="muted">${Math.round(x.totals?.kcal||0)} kcal · P ${Math.round(x.totals?.protein||0)}g · C ${Math.round(x.totals?.carbs||0)}g · G ${Math.round(x.totals?.fat||0)}g</div></div>
  <button type="button" class="small" data-edit-diet="${x.id}" ${Number(currentId)===Number(x.id)?"disabled":""}>${Number(currentId)===Number(x.id)?"Editando agora":"Editar"}</button></div>
  ${x.supplementation?`<p><b>Suplementação essencial:</b> ${esc(x.supplementation)}</p>`:""}${x.notes?`<p><b>Observações:</b> ${esc(x.notes)}</p>`:""}
  ${draftActionsHtml("diet",x)}</div>`;
}
// Chips de dias na ficha/montador: salvam na hora só os dias daquele treino,
// sem abrir a edição completa e sem tocar nos logs do aluno.
function bindWorkoutDayChips(root,workouts,onChange){
  root.querySelectorAll("[data-workout-day]").forEach(btn=>btn.onclick=async()=>{
    const w=workouts.find(x=>Number(x.id)===Number(btn.dataset.workoutDay)); if(!w) return;
    const day=Number(btn.dataset.day), before=parseWeekdays(w.weekdays);
    const next=before.includes(day)?before.filter(d=>d!==day):[...before,day].sort((a,b)=>a-b);
    const status=root.querySelector(`[data-days-status="${w.id}"]`);
    btn.disabled=true; if(status)status.textContent="Salvando…";
    try{
      const r=await api(`/api/workouts/${w.id}/weekdays`,{method:"PUT",body:{weekdays:next}});
      w.weekdays=r.weekdays;
      root.querySelectorAll(`[data-workout-day="${w.id}"]`).forEach(ch=>{
        const on=parseWeekdays(w.weekdays).includes(Number(ch.dataset.day));
        ch.classList.toggle("selected",on); ch.setAttribute("aria-pressed",on);});
      root.querySelectorAll(`[data-days-text="${w.id}"]`).forEach(el=>el.textContent=weekdayText(w));
      if(status)status.textContent="Dias salvos ✓";
      if(onChange)onChange(w);
    }catch(err){
      if(status)status.textContent="Não salvou";
      toast(err.message);
    }finally{btn.disabled=false;}
  });
}
function toast(m){const t=$("#toast");t.textContent=m;t.style.display="block";setTimeout(()=>t.style.display="none",3200);}
async function api(path,opts={}){const r=await fetch(path,{headers:{"Content-Type":"application/json"},...opts,body:opts.body?JSON.stringify(opts.body):undefined});
  const d=await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||"Erro"); return d;}
const fd=form=>Object.fromEntries(new FormData(form).entries());
let ME=null, FOODS=[], EXLIB=[], STUDENTS=[];

async function boot(){ const d=await api("/api/me"); ME=d.user;
  if(!ME) return loginView(d.hasCoach);
  if(ME.role==="coach") coachView("dashboard"); else studentView("treino"); }

function loginView(hasCoach,area="coach",values={}){
  const isCoach=area!=="student";
  const title=!hasCoach&&isCoach?"Criar acesso do treinador":isCoach?"Área do treinador":"Área do aluno";
  const stateNote=!hasCoach&&isCoach?"Primeiro acesso do treinador.":"";
  const showForm=hasCoach||isCoach;
  app.innerHTML=`<div class="login-wrap"><div class="login">
  <img class="login-logo" src="/logo.jpg" alt="Team Medeiros — Strength Training and Hypertrophy">
  <div class="card login-card">
  <div class="login-tabs" role="tablist" aria-label="Escolha a área de acesso">
    <button type="button" role="tab" data-area="coach" aria-selected="${isCoach}" class="${isCoach?"active":""}">Área do treinador</button>
    <button type="button" role="tab" data-area="student" aria-selected="${!isCoach}" class="${!isCoach?"active":""}">Área do aluno</button>
  </div>
  <h1>${title}</h1>
  ${stateNote?`<p class="muted login-state">${stateNote}</p>`:""}
  ${showForm?`<form id="f">${hasCoach?"":`<label for="login-name">Seu nome</label><input id="login-name" name="name" required autocomplete="name" value="${esc(values.name||"")}">`}
  <label for="login-username">Usuário</label><input id="login-username" name="username" required autocomplete="username" value="${esc(values.username||"")}">
  <label for="login-password">Senha</label><input id="login-password" name="password" type="password" required autocomplete="${hasCoach?"current-password":"new-password"}" value="${esc(values.password||"")}">
  <button class="login-submit">${hasCoach?"Entrar":"Criar e entrar"}</button></form>`
  :`<p class="login-note">Acesso ainda não liberado pelo treinador.</p>`}
  </div></div></div>`;
  document.querySelectorAll("[data-area]").forEach(b=>b.onclick=()=>{
    const form=$("#f");
    loginView(hasCoach,b.dataset.area,form?fd(form):values);
  });
  const form=$("#f");
  if(form) form.onsubmit=async e=>{e.preventDefault();
    try{await api(hasCoach?"/api/login":"/api/setup",{method:"POST",body:{...fd(e.target),role:isCoach?"coach":"student"}});boot();}
    catch(err){toast(err.message);}};
}
async function logout(){await api("/api/logout",{method:"POST"});ME=null;boot();}
function shell(title,items,active,content){
  app.innerHTML=`<div class="layout"><aside class="side"><img src="/logo.jpg" alt="Team Medeiros">
  <p class="muted">${esc(ME.name||ME.username)} (${ME.role==="coach"?"coach":"aluno"})</p>
  ${items.map(([k,l])=>`<button data-nav="${k}" class="${k===active?"active":""}">${l}</button>`).join("")}
  <button id="out">Sair</button></aside><main class="main"><h1>${title}</h1><div id="content">${content||"Carregando..."}</div></main></div>`;
  document.querySelectorAll("[data-nav]").forEach(b=>b.onclick=()=>ME.role==="coach"?coachView(b.dataset.nav):studentView(b.dataset.nav));
  $("#out").onclick=logout;
}
const COACH_NAV=[["dashboard","Métricas"],["students","Alunos"],["workouts","Treinos"],["diets","Dietas"],["checkins","Check-ins"],["messages","Mensagens"],["ranking","Ranking"],["payments","Financeiro"],["due","Vencimentos"],["obligations","Obrigações"],["exercises","Banco de exercícios"],["ai","IA / Acervo"],["settings","Ajustes"]];
async function coachView(section,edit){
  shell(COACH_NAV.find(n=>n[0]===section)?.[1]||"Gestão",COACH_NAV,section);
  const c=$("#content");
  try{
    if(section==="dashboard"){const d=await api("/api/dashboard");
      // Cards clicáveis: cada métrica leva à seção onde ela é resolvida.
      // Alimentos vai para Dietas (o banco aparece inline no montador).
      const cards=[["Alunos ativos",d.students,"students"],["Check-ins sem feedback",d.pendingCheckins,"checkins"],["Pagamentos pendentes",d.pendingPayments,"payments"],["Vencidos",d.overduePayments,"due"],["Recebido no mês",money(d.receivedMonth),"payments"],["Mensagens não lidas",d.unreadMessages||0,"messages"],["Alimentos no banco",d.foods,"diets"],["Exercícios no banco",d.exercises,"exercises"]];
      c.innerHTML=`<div class="grid">${cards.map(([l,v,goto])=>`<button type="button" class="card metric-link" data-goto="${goto}" aria-label="${l}: abrir seção correspondente"><span class="muted">${l}</span><h2>${v}</h2></button>`).join("")}</div>
      <div class="card"><h3>Ranking (top 5)</h3>${rankingTable(d.ranking)}</div>`;
      c.querySelectorAll("[data-goto]").forEach(b=>b.onclick=()=>coachView(b.dataset.goto));}
    else if(section==="students") await studentsView(c);
    else if(section==="workouts") await builderView(c,"workout",edit);
    else if(section==="diets") await builderView(c,"diet",edit);
    else if(section==="checkins"){const d=await api("/api/checkins");
      c.innerHTML=d.checkins.length?d.checkins.map(x=>`<div class="card"><b>${esc(x.student_name)}</b> <span class="muted">${esc(x.created_at)}</span>${checkinHtml(x)}
      ${aiAreaHtml(x,d.aiConfigured)}
      <form data-fb="${x.id}"><label>Feedback</label><textarea name="feedback">${esc(x.feedback)}</textarea><button class="small">Salvar feedback</button></form></div>`).join(""):"<p>Nenhum check-in ainda.</p>";
      c.querySelectorAll("[data-fb]").forEach(f=>f.onsubmit=async e=>{e.preventDefault();await api(`/api/checkins/${f.dataset.fb}/feedback`,{method:"PUT",body:fd(f)});toast("Feedback salvo");});}
    else if(section==="messages") await coachMessagesView(c);
    else if(section==="ranking"){const d=await api("/api/ranking");c.innerHTML=`<div class="card">${rankingTable(d.ranking)}</div>`;}
    else if(section==="payments"||section==="due") await paymentsView(c,section==="due");
    else if(section==="obligations") await obligationsView(c);
    else if(section==="exercises") await bankView(c,"exercises");
    else if(section==="ai") await aiView(c);
    else if(section==="settings"){const d=await api("/api/settings");const s=d.settings;
      c.innerHTML=`<div class="card"><form id="sf"><h3>Ajustes da dieta</h3><textarea name="diet_adjustments" rows="4">${esc(s.diet_adjustments)}</textarea>
      <h3>Ajustes do check-in</h3><textarea name="checkin_adjustments" rows="4">${esc(s.checkin_adjustments)}</textarea>
      <h3>Pontos do ranking (JSON)</h3><textarea name="ranking_points" rows="3">${esc(s.ranking_points)}</textarea>
      <p class="muted">Chaves: checkin, workout_day, log_entry, volume_per_1000kg.</p><button>Salvar ajustes</button></form></div>`;
      $("#sf").onsubmit=async e=>{e.preventDefault();await api("/api/settings",{method:"PUT",body:{settings:fd(e.target)}});toast("Ajustes salvos");};}
  }catch(err){c.innerHTML=`<p>${esc(err.message)}</p>`;}
}
// Volume curto para caber no celular: 14067 -> "14k kg", 1400 -> "1,4k kg".
const shortVolume=v=>{const n=Math.round(Number(v)||0);
  if(n<1000) return `${n} kg`;
  const k=n/1000; return `${(k>=10?Math.round(k):k.toFixed(1).replace(".",",").replace(",0",""))}k kg`;};
function rankingTable(r){ if(!r?.length) return "<p class='muted'>Sem alunos ativos ainda.</p>";
  // Cabeçalhos/valores com versão curta no celular (CSS .rank-full/.rank-short),
  // para a tabela caber inteira sem rolagem horizontal nem corte.
  const head=(full,short)=>`<span class="rank-full">${full}</span><span class="rank-short">${short}</span>`;
  return `<table class="ranking"><thead><tr><th class="rank-pos">#</th><th class="rank-name">Aluno</th><th>${head("Pontos","Pts")}</th><th>${head("Estrelas","Estrel.")}</th><th>${head("Treinos","Trein.")}</th><th>${head("Check-ins","Check")}</th><th>${head("Volume","Vol.")}</th></tr></thead><tbody>
  ${r.map(x=>`<tr><td class="rank-pos">${x.position}º</td><td class="rank-name" title="${esc(x.name)}">${esc(x.name)}</td><td>${x.points}</td><td class="stars">${"★".repeat(x.stars)}${"☆".repeat(5-x.stars)}</td><td><span class="rank-full">${x.workout_days} dias</span><span class="rank-short">${x.workout_days}</span></td><td>${x.checkins}</td><td title="${Math.round(x.volume)} kg"><span class="rank-full">${Math.round(x.volume)} kg</span><span class="rank-short">${shortVolume(x.volume)}</span></td></tr>`).join("")}</tbody></table>`;}
function checkinHtml(x){return `<p class="muted">Peso jejum: ${x.weight_prev??"-"} → ${x.weight_now??"-"} kg · Adesão dieta+treino: ${x.adherence??"-"}/10 ${x.adherence_reason?"("+esc(x.adherence_reason)+")":""}
 · Refeição livre: ${x.free_meal?esc(x.free_meal_what||"sim"):"não"} · Fome: ${x.hunger??"-"}/10 · Digestivo: ${x.digestive?esc(x.digestive_meal||"sim"):"não"}
 · Sono: ${x.sleep_hours??"-"}h (qualidade ${x.sleep_quality??"-"}/5) · Pump ${x.pump??"-"}/5 · Energia ${x.energy??"-"}/5 · Força ${x.strength??"-"}/5 · Recuperação ${x.recovery??"-"}/5</p>
 ${x.notes?`<p>${esc(x.notes)}</p>`:""}${x.feedback?`<p><b>Feedback:</b> ${esc(x.feedback)}</p>`:""}${checkinPhotosHtml(x)}`;}
const POSE_LABEL={front:"Frente",side:"Lado",back:"Costas"};
function checkinPhotosHtml(x){
  if(!x.photos?.length) return "";
  const order={front:0,side:1,back:2};
  return `<div class="photos">${[...x.photos].sort((a,b)=>order[a.pose]-order[b.pose]).map(ph=>
    `<figure><img src="${esc(ph.url)}" alt="Foto de avaliação — ${POSE_LABEL[ph.pose]||ph.pose}" loading="lazy">
    <figcaption>${POSE_LABEL[ph.pose]||ph.pose}</figcaption></figure>`).join("")}</div>`;
}
function aiAreaHtml(x,configured){
  return `<div class="phase"><b>Análise assistida (IA)</b>
  <p class="muted">${configured
    ? "Apoio ao coach: resumir as respostas e apontar mudanças visíveis entre as fotos e pontos para revisão. Nunca é diagnóstico; a revisão e a decisão final são do coach."
    : "Ainda não conectada. Para ativar, configure AI_PROVIDER=gemini e AI_API_KEY nas variáveis do Railway. Sem isso, nenhuma foto sai do app."}
  </p>
  <button type="button" class="small ghost" data-ai="${x.id}">Análise assistida</button>
  <p class="muted" data-ai-result="${x.id}"></p></div>`;
}
document.addEventListener("click",async e=>{
  const b=e.target.closest("[data-ai]"); if(!b) return;
  const out=document.querySelector(`[data-ai-result="${b.dataset.ai}"]`);
  b.disabled=true; if(out) out.textContent="Verificando...";
  try{ const r=await api(`/api/checkins/${b.dataset.ai}/ai-analysis`,{method:"POST",body:{}});
    if(out) out.textContent=r.analysis||"Sem resultado."; }
  catch(err){ if(out) out.textContent=err.message; }
  b.disabled=false;
});
async function loadStudents(){STUDENTS=(await api("/api/students")).students;return STUDENTS;}
async function studentsView(c){
  await loadStudents();
  c.innerHTML=`<div class="card"><h3>Novo aluno</h3><form id="nf"><div class="grid2">
  <div><label>Nome</label><input name="name" required><label>Login do aluno</label><input name="username" required><label>Senha inicial</label><input name="password" required></div>
  <div><label>Objetivo</label><input name="goal"><label>Serviço</label><select name="has_diet">${serviceOptions(1)}</select><label>Plano</label><select name="plan">${planOptions("")}</select><label>Valor do plano (R$)</label><input name="plan_value" type="number" step="0.01" min="0"><label>Data de início do plano</label><input name="plan_start" type="date" value="${todayLocal()}"><label>Vencimento (dia/mês/ano)</label><input name="due_date" type="date"></div></div>
  <label>Telefone/WhatsApp</label><input name="phone"><label>E-mail</label><input name="email"><label>Observações</label><textarea name="notes"></textarea>
  <button>Cadastrar aluno</button></form></div>
  <div class="card"><h3>Alunos</h3>${STUDENTS.length?`<table><tr><th>Nome</th><th>Login</th><th>Plano</th><th>Vencimento</th><th>Status</th><th></th></tr>
  ${STUDENTS.map(s=>`<tr><td>${esc(s.name)}${s.has_diet===0?' <span class="badge">Só treino</span>':""}</td><td>${esc(s.username)}</td><td>${esc(s.plan)} ${s.plan_value?money(s.plan_value):""}</td><td>${fmtDate(s.due_date)}</td><td>${esc(s.status)}</td>
  <td><button class="small ghost" data-open="${s.id}">Ficha</button> <button class="small danger" data-del="${s.id}">Excluir</button></td></tr>`).join("")}</table>`:"<p>Nenhum aluno cadastrado.</p>"}</div><div id="detail"></div>`;
  $("#nf").onsubmit=async e=>{e.preventDefault();try{await api("/api/students",{method:"POST",body:fd(e.target)});toast("Aluno cadastrado");studentsView(c);}catch(err){toast(err.message);}};
  bindPlan($("#nf"));
  c.querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{if(confirm("Excluir aluno e todos os dados dele?")){await api(`/api/students/${b.dataset.del}`,{method:"DELETE"});studentsView(c);}});
  c.querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>studentDetail($("#detail"),b.dataset.open));
}
async function studentDetail(c,id){
  const d=await api(`/api/students/${id}/full`),s=d.student;
  c.innerHTML=`<div class="card"><h3>Ficha — ${esc(s.name)}</h3>
  <p class="muted">Dados · Plano e financeiro · Dieta · Treino · Histórico da dieta · Check-ins</p>
  ${d.metrics?.checkinOverdueDays>0?`<p><span class="alert-badge">Em atraso há ${d.metrics.checkinOverdueDays} dia(s) no check-in</span></p>`:""}
  <p class="muted">Plano: <b>${esc(s.plan||"-")}${s.plan_value?` — ${money(s.plan_value)}`:""}</b>${s.plan_start?` · Início: <b>${fmtDate(s.plan_start)}</b>`:""} · Vencimento: <b>${fmtDate(s.due_date)}</b> · Serviço: <b>${s.has_diet===0?"Só treino":"Treino + Dieta"}</b></p>
  <form id="ef"><div class="grid2"><div><label>Nome</label><input name="name" value="${esc(s.name)}"><label>Login</label><input name="username" value="${esc(s.username)}">
  <label>Nova senha (opcional)</label><input name="password"><label>Objetivo</label><input name="goal" value="${esc(s.goal)}"><label>Serviço</label><select name="has_diet">${serviceOptions(s.has_diet)}</select></div>
  <div><label>Plano</label><select name="plan">${planOptions(s.plan)}</select><label>Valor</label><input name="plan_value" type="number" step="0.01" min="0" value="${s.plan_value}">
  <label>Data de início do plano</label><input name="plan_start" type="date" value="${esc(s.plan_start||"")}">
  <label>Vencimento (dia/mês/ano)</label><input name="due_date" type="date" value="${esc(s.due_date||"")}"><label>Status</label>
  <select name="status"><option ${s.status==="ativo"?"selected":""}>ativo</option><option ${s.status==="inativo"?"selected":""}>inativo</option></select></div></div>
  <input type="hidden" name="phone" value="${esc(s.phone)}"><input type="hidden" name="email" value="${esc(s.email)}"><input type="hidden" name="notes" value="${esc(s.notes)}">
  <button class="small">Salvar ficha</button></form>
  <div class="flow-section"><div class="flow-head"><h4>Treinos</h4>
  <button type="button" data-new-workout>+ Continuar montagem / Novo treino</button></div>
  <p class="muted">Divisão atual da semana. Monte o próximo grupamento sem apagar o que já existe e ajuste os dias de cada treino nos botões SEG–DOM.</p>
  <div id="student-weekbar">${weekBarHtml(d.workouts.filter(w=>!isDraft(w)),null,false)}</div>
  ${d.workouts.filter(isDraft).length>1?`<div class="row"><button type="button" class="small" data-publish-all="treino">Aprovar e publicar todos os treinos em rascunho (${d.workouts.filter(isDraft).length})</button></div>`:""}
  ${d.workouts.length?d.workouts.map(w=>`${workoutSummaryHtml(w)}
  <details><summary>Ver exercícios de ${esc(w.title)}</summary><ul>${w.exercises.map(e=>`<li>${esc(e.exercise_name)} <span class="badge">${esc(e.muscle_group)}</span>${e.method?` · <b>Método:</b> ${esc(e.method)}`:""}${e.notes?` · <b>Obs.:</b> ${esc(e.notes)}`:""}${e.video_url?` · <a class="btnlink" href="${esc(e.video_url)}" target="_blank" rel="noopener">Ver vídeo da execução</a>`:""}</li>`).join("")}</ul></details>`).join(""):"<p class='muted'>Nenhum treino montado ainda.</p>"}</div>
  <div class="flow-section"><div class="flow-head"><h4>Dieta</h4>
  <button type="button" data-new-diet>+ Continuar montagem / Nova dieta</button></div>
  ${s.has_diet===0?'<p class="muted">Aluno <b>Só treino</b>: você pode preparar/editar aqui na ficha, mas a dieta não aparece na área do aluno enquanto o serviço estiver assim.</p>':""}
  ${d.diets.filter(isDraft).length>1?`<div class="row"><button type="button" class="small" data-publish-all="dieta">Aprovar e publicar todas as dietas em rascunho (${d.diets.filter(isDraft).length})</button></div>`:""}
  ${d.diets.length?d.diets.map(x=>dietSummaryHtml(x)).join(""):"<p class='muted'>Nenhuma dieta montada ainda.</p>"}</div>
  ${metricsHtml(d.metrics)}
  <h4>Volume load evolutivo</h4>${volumeChart(d.volumeSeries)}${volumeByGroupHtml(d.volumeByGroup)}
  <h4>Check-ins</h4>${d.checkins.map(x=>`<div>${checkinHtml(x)}${aiAreaHtml(x,d.aiConfigured)}</div>`).join("")||"<p class='muted'>Nenhum.</p>"}
  <h4>Financeiro</h4>${d.payments.map(p=>`<p>${esc(p.description)} — ${money(p.amount)} · vence ${fmtDate(p.due_date)} · ${esc(p.status)}</p>`).join("")||"<p class='muted'>Nenhum lançamento.</p>"}</div>`;
  $("#ef").onsubmit=async e=>{e.preventDefault();try{await api(`/api/students/${id}`,{method:"PUT",body:fd(e.target)});toast("Ficha salva");}catch(err){toast(err.message);}};
  bindPlan($("#ef"));
  c.querySelector("[data-new-workout]").onclick=()=>coachView("workouts",{newStudentId:Number(id)});
  c.querySelector("[data-new-diet]").onclick=()=>coachView("diets",{newStudentId:Number(id)});
  c.querySelectorAll("[data-edit-workout]").forEach(b=>b.onclick=()=>{
    const w=d.workouts.find(x=>x.id==b.dataset.editWorkout); coachView("workouts",w);});
  c.querySelectorAll("[data-edit-diet]").forEach(b=>b.onclick=()=>{
    const x=d.diets.find(v=>v.id==b.dataset.editDiet); coachView("diets",x);});
  bindWorkoutDayChips(c,d.workouts,()=>{const bar=c.querySelector("#student-weekbar");if(bar)bar.innerHTML=weekBarHtml(d.workouts.filter(w=>!isDraft(w)),null,false);});
  bindDraftActions(c,()=>studentDetail(c,id));
  c.querySelectorAll("[data-publish-all]").forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    try{const r=await api(`/api/students/${id}/publish-drafts`,{method:"POST",body:{kind:b.dataset.publishAll}});
      toast(`${(r.workouts||0)+(r.diets||0)} rascunho(s) aprovado(s) e publicado(s)`);studentDetail(c,id);}
    catch(err){toast(err.message);b.disabled=false;}});
  c.scrollIntoView({behavior:"smooth"});
}
function metricsHtml(m){
  if(!m) return "";
  const v=x=>x==null?"—":x;
  const card=(label,val,sub="")=>`<div class="metric-card"><div class="muted">${label}</div><h3>${val}</h3>${sub?`<div class="muted">${sub}</div>`:""}</div>`;
  return `<h4>Revisão da semana</h4>
  <p class="muted">Semana de ${fmtDate(m.weekStart)} a ${fmtDate(m.weekEnd)} · treinos com registro: ${m.registeredDays} de ${m.plannedCount||"—"} dia(s) previstos${m.plannedDays?.length?` (${m.plannedDays.join(", ")})`:""}</p>
  ${m.partial?`<p class="warn">Semana parcial: métricas calculadas sobre ${m.registeredDays} de ${m.plannedCount||0} treino(s) previstos com dados observáveis.${m.missingDays?.length?` Sem registro: ${m.missingDays.join(", ")}.`:""}</p>`:""}
  <div class="metrics-grid">
  ${card("Exercícios progredindo",v(m.progressing),"e1RM +2% vs. semana anterior")}
  ${card("Mediana da variação de e1RM",m.medianVariation==null?"—":`${m.medianVariation>0?"+":""}${String(m.medianVariation).replace(".",",")}%`)}
  ${card("Recordes de e1RM",v(m.records),"novos máximos na semana")}
  ${card("Fidelidade das top sets",m.fidelity==null?"—":`${m.fidelity}%`,m.prescribedWorkSets?`${m.loggedWorkSets} de ${m.prescribedWorkSets} séries de trabalho`:"sem prescrição para calcular")}
  ${card("Exercícios estagnados",v(m.stagnated),"variação de e1RM entre -2% e +2%")}
  ${card("Quedas relevantes",v(m.drops),"e1RM abaixo de -2%")}
  </div>
  <p><b>Atenção do coach</b><br>${m.signals?.length?m.signals.map(x=>`<span class="warn">• ${esc(x)}</span>`).join("<br>"):'<span class="muted">Nenhum sinal acionável nesta semana.</span>'}</p>
  <h4>Controle de carga</h4>
  <p class="muted">Top sets, carga/reps, método e prescrição — a partir das anotações do aluno.</p>
  ${m.loadControl?.length?`<table><tr><th>Exercício</th><th>Top set recente</th><th>e1RM est.</th><th>Método</th><th>Prescrição</th></tr>
  ${m.loadControl.map(x=>`<tr><td><b>${esc(x.exercise_name)}</b> <span class="badge">${esc(x.muscle_group)}</span><br><span class="muted">${fmtDate(x.date)}</span></td>
  <td>${x.load} kg × ${x.reps}</td><td>${String(x.e1rm).replace(".",",")} kg</td><td>${esc(x.method||"—")}</td><td>${esc(x.prescription||"—")}</td></tr>`).join("")}</table>`
  :'<p class="muted">Sem anotações de carga ainda — as métricas aparecem quando o aluno registrar treinos.</p>'}`;
}
function volumeChart(series){
  if(!series?.length) return "<p class='muted'>Sem anotações de treino ainda.</p>";
  const max=Math.max(...series.map(x=>x.volume),1),w=640,h=180;
  const pts=series.map((x,i)=>`${series.length===1?w/2:i*(w/(series.length-1))},${h-10-(x.volume/max)*(h-30)}`).join(" ");
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;background:#101012;border-radius:12px"><polyline points="${pts}" fill="none" stroke="#fff" stroke-width="3"/>
  ${series.map((x,i)=>`<circle cx="${series.length===1?w/2:i*(w/(series.length-1))}" cy="${h-10-(x.volume/max)*(h-30)}" r="4" fill="#fff"><title>${x.date}: ${x.volume} kg</title></circle>`).join("")}</svg>
  <p class="muted">${series.map(x=>`${x.date}: ${Math.round(x.volume)} kg`).join(" · ")}</p>`;
}

function volumeByGroupHtml(groups){
  if(!groups?.length) return "";
  return `<h4>Volume load por grupamento muscular</h4><div class="grid">${groups.map(g=>`<div class="phase"><b>${esc(g.muscle_group)}</b>
  <p class="muted">Total: ${Math.round(g.total)} kg</p>${volumeChart(g.series)}</div>`).join("")}</div>`;
}
// Seletor próprio do banco (exercícios/alimentos): o <datalist> não abre direito
// no Safari do iPhone, então usamos um dropdown customizado com delegação de
// eventos — funciona também para linhas adicionadas depois (+ Exercício etc.).
const normTxt=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
let pickerInput=null,pickerKind=null,pickerItems=[],pickerActive=-1,pickerSuppress=null;
function pickerEl(){
  let el=document.getElementById("bankpicker");
  if(!el){el=document.createElement("div");el.id="bankpicker";el.className="bankpicker";el.hidden=true;document.body.appendChild(el);}
  return el;
}
function closePicker(){const el=document.getElementById("bankpicker");if(el)el.hidden=true;pickerInput=null;pickerKind=null;pickerItems=[];pickerActive=-1;}
function positionPicker(){
  if(!pickerInput)return;const el=pickerEl(),r=pickerInput.getBoundingClientRect();
  const w=Math.min(Math.max(r.width,260),window.innerWidth-16);
  el.style.width=w+"px";
  el.style.left=Math.min(r.left+window.scrollX,window.scrollX+window.innerWidth-w-8)+"px";
  el.style.top=(r.bottom+window.scrollY+2)+"px";
}
function renderPicker(){
  const el=pickerEl();if(!pickerInput)return;
  const src=pickerKind==="ex"?EXLIB:FOODS;
  let q=normTxt(pickerInput.value);
  if(src.some(i=>normTxt(i.name)===q))q=""; // campo já preenchido com item do banco: mostra tudo
  const all=q?src.filter(i=>normTxt(i.name).includes(q)||normTxt(i.muscle_group||"").includes(q)):src;
  pickerItems=all.slice(0,80);pickerActive=pickerItems.length?0:-1;
  el.innerHTML=pickerItems.length
    ?pickerItems.map((i,idx)=>`<button type="button" class="bankitem${idx===pickerActive?" active":""}" data-idx="${idx}"><span>${esc(i.name)}</span><small>${pickerKind==="ex"?esc(i.muscle_group||""):`${i.kcal??"-"} kcal/100g${i.fiber!=null?` · fibra ${i.fiber}g`:""}`}</small></button>`).join("")
      +(all.length>pickerItems.length?`<div class="bankmore">Mostrando ${pickerItems.length} de ${all.length} — digite para filtrar</div>`:"")
    :`<div class="bankmore">Nenhum item no banco com esse nome — pode digitar livremente.</div>`;
  el.hidden=false;positionPicker();
}
function openPicker(input){
  pickerInput=input;pickerKind=input.classList.contains("exname")?"ex":"food";renderPicker();
}
function selectPickerItem(item){
  const input=pickerInput;if(!input||!item)return;
  input.value=item.name;
  if(pickerKind==="ex"){
    const row=input.closest(".exrow");
    if(row){const g=row.querySelector(".exgroup"),v=row.querySelector(".exvideo");
      if(g)g.value=item.muscle_group||"";if(v)v.value=item.video_url||"";}
  }
  pickerSuppress=input;closePicker();
  input.dispatchEvent(new Event("input",{bubbles:true}));
  input.dispatchEvent(new Event("change",{bubbles:true}));
  input.focus();
}
function installBankPicker(){
  if(window.__bankPicker)return;window.__bankPicker=true;
  const isBankField=t=>t&&t.classList&&(t.classList.contains("exname")||t.classList.contains("fname"));
  document.addEventListener("focusin",e=>{if(isBankField(e.target)&&e.target!==pickerSuppress)openPicker(e.target);});
  document.addEventListener("click",e=>{if(isBankField(e.target)&&e.target!==pickerInput)openPicker(e.target);});
  document.addEventListener("input",e=>{if(e.target===pickerInput)renderPicker();});
  document.addEventListener("focusout",e=>{if(e.target===pickerSuppress)pickerSuppress=null;});
  document.addEventListener("pointerdown",e=>{
    const btn=e.target.closest?e.target.closest(".bankitem"):null;
    if(btn){e.preventDefault();selectPickerItem(pickerItems[Number(btn.dataset.idx)]);return;}
    if(pickerInput&&e.target!==pickerInput&&!e.target.closest("#bankpicker"))closePicker();
  });
  document.addEventListener("keydown",e=>{
    if(!pickerInput)return;
    if(e.key==="Escape"){closePicker();return;}
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){
      if(!pickerItems.length)return;e.preventDefault();
      pickerActive=(pickerActive+(e.key==="ArrowDown"?1:-1)+pickerItems.length)%pickerItems.length;
      pickerEl().querySelectorAll(".bankitem").forEach((b,i)=>b.classList.toggle("active",i===pickerActive));
      const act=pickerEl().querySelector(".bankitem.active");if(act)act.scrollIntoView({block:"nearest"});
    }
    if(e.key==="Enter"&&pickerActive>=0&&pickerItems[pickerActive]){e.preventDefault();selectPickerItem(pickerItems[pickerActive]);}
  });
  window.addEventListener("resize",positionPicker);
  window.addEventListener("scroll",positionPicker,true);
}

async function builderView(c,kind,edit){
  installBankPicker();
  await loadStudents();
  FOODS=(await api("/api/foods")).items; EXLIB=(await api("/api/exercise-library")).items;
  if(!STUDENTS.length){c.innerHTML="<div class='card'>Cadastre um aluno primeiro, na aba Alunos.</div>";return;}
  const presetStudentId=Number(edit?.newStudentId||0)||null;
  const studentName=id=>STUDENTS.find(s=>Number(s.id)===Number(id))?.name||"aluno";
  const backToStudent=async sid=>{await coachView("students");const detail=$("#detail");if(detail)studentDetail(detail,sid);};

  if(kind==="workout"){
    const editW=edit&&edit.exercises?edit:null;
    const initialSid=editW?editW.student_id:(presetStudentId||STUDENTS[0].id);
    c.innerHTML=`<div class="card"><h3 id="builder-title"></h3><form id="wf">
    <label>Aluno</label><select name="student_id" ${editW?"disabled":""}>${STUDENTS.map(st=>`<option value="${st.id}" ${Number(st.id)===Number(initialSid)?"selected":""}>${esc(st.name)}</option>`).join("")}</select>
    <div id="existing-workouts" class="existing-panel"></div>
    ${editW&&isDraft(editW)?`<p class="draft-banner"><b>Rascunho IA — aguardando sua aprovação.</b> Altere exercícios, séries, reps, descanso, método, observações e dias. Salvar aqui <b>não publica</b>: nada aparece para o aluno até você tocar em "Aprovar e publicar".</p>`:""}
    <div class="grid2"><div><label>Título</label><input name="title" value="${esc(editW?.title||"Treino A")}" required></div>
    <div><label>Dia / divisão</label><input name="day_label" value="${esc(editW?.day_label||"")}" placeholder="Ex.: inferiores"></div></div>
    <label>Dias da semana deste treino</label>
    <div class="row" id="weekday-chips">${WEEKDAYS.map(([d,l])=>`<button type="button" class="chip${parseWeekdays(editW?.weekdays).includes(d)?" selected":""}" data-chip="${d}">${l}</button>`).join("")}</div>
    <div id="week-preview"></div>
    <label>Observações</label><textarea name="notes">${esc(editW?.notes||"")}</textarea><div id="exrows"></div>
    <div class="row"><button type="button" class="ghost" id="addex">+ Exercício</button><button>${editW?(isDraft(editW)?"Salvar ajustes (sem publicar)":"Salvar ajustes do treino"):"Salvar novo treino e enviar ao aluno"}</button></div></form></div>`;
    const row=(data={})=>{const d=document.createElement("div");d.className="card exrow";if(data.id)d.dataset.exid=data.id;
      d.innerHTML=`<label>Exercício (toque para escolher no banco)</label><input class="exname" autocomplete="off" placeholder="Toque para ver os exercícios do banco" value="${esc(data.exercise_name||"")}" required>
      <div class="grid2"><div><label>Grupamento</label><input class="exgroup" value="${esc(data.muscle_group||"")}"></div><div><label>Vídeo (link YouTube)</label><input class="exvideo" value="${esc(data.video_url||"")}" placeholder="https://youtube.com/..."></div></div>
      <div class="grid2"><div><label>Método</label><input class="exmethod" value="${esc(data.method||"")}" placeholder="Ex.: drop-set, rest-pause, bi-set"></div>
      <div><label>Observações</label><input class="exnotes" value="${esc(data.notes||"")}" placeholder="Ex.: cadência 3-1-2, amplitude completa"></div></div>
      ${[["warmup","Aquecimento"],["prep","Preparo"],["work","Trabalho"]].map(([k,l])=>`<div class="phase"><b>${l}</b><div class="grid">
      <div><label>Séries</label><input type="number" class="${k}_sets" value="${data[`${k}_sets`]??(k==="work"?4:2)}"></div>
      <div><label>Reps</label><input class="${k}_reps" value="${esc(data[`${k}_reps`]??(k==="warmup"?"15":k==="prep"?"8":"8-10"))}"></div>
      <div><label>Intervalo</label><input class="${k}_rest" value="${esc(data[`${k}_rest`]??(k==="warmup"?"60s":k==="prep"?"90s":"120s"))}"></div>
      <div><label>Carga</label><input class="${k}_load" value="${esc(data[`${k}_load`]||"")}" placeholder="kg / RPE"></div></div></div>`).join("")}
      <button type="button" class="small danger">Remover</button>`;
      d.querySelector(".exname").onchange=e=>{const f=EXLIB.find(x=>x.name===e.target.value);if(f){d.querySelector(".exgroup").value=f.muscle_group;d.querySelector(".exvideo").value=f.video_url||"";}};
      d.querySelector(".danger").onclick=()=>d.remove(); $("#exrows").appendChild(d);};
    if(editW?.exercises?.length) editW.exercises.forEach(ex=>row(ex)); else row();
    $("#addex").onclick=()=>row();

    const studentSelect=document.querySelector('#wf [name="student_id"]');
    const titleInput=document.querySelector('#wf [name="title"]');
    let titleTouched=!!editW, allWorkouts=[];
    const currentSid=()=>editW?editW.student_id:Number(studentSelect.value);
    const selectedDays=()=>[...document.querySelectorAll("#weekday-chips .chip.selected")].map(x=>Number(x.dataset.chip));
    const renderHeading=()=>{const el=$("#builder-title");if(!el)return;
      el.textContent=editW?`Editando treino ${editW.title} — ${studentName(currentSid())}`:`Novo treino para ${studentName(currentSid())}`;};
    const renderWeekPreview=()=>{const el=$("#week-preview");if(!el)return;
      const others=allWorkouts.filter(w=>!editW||Number(w.id)!==Number(editW.id));
      el.innerHTML=`<p class="muted">Divisão da semana de ${esc(studentName(currentSid()))} — o treino em montagem entra junto dos já existentes:</p>`
        +weekBarHtml([...others,{title:titleInput.value||"Treino",weekdays:selectedDays()}],null,false);};
    const renderExisting=()=>{
      const panel=$("#existing-workouts"); if(!panel)return;
      const sid=currentSid();
      panel.innerHTML=`<div class="flow-head"><h4>Treinos já montados de ${esc(studentName(sid))}</h4>
      <button type="button" class="small ghost" data-new-workout-here>+ Novo treino</button></div>
      ${allWorkouts.length?allWorkouts.map(w=>workoutSummaryHtml(w,editW?.id)).join("")
        :'<p class="muted">Nenhum treino montado ainda para este aluno.</p>'}`;
      panel.querySelector("[data-new-workout-here]").onclick=()=>coachView("workouts",{newStudentId:sid});
      panel.querySelectorAll("[data-edit-workout]").forEach(b=>b.onclick=()=>{
        const w=allWorkouts.find(x=>x.id==b.dataset.editWorkout); if(w)coachView("workouts",w);});
      bindDraftActions(panel,loadExisting);
      bindWorkoutDayChips(panel,allWorkouts,w=>{
        if(editW&&Number(w.id)===Number(editW.id)){
          editW.weekdays=w.weekdays;
          document.querySelectorAll("#weekday-chips .chip").forEach(ch=>
            ch.classList.toggle("selected",parseWeekdays(w.weekdays).includes(Number(ch.dataset.chip))));
        }
        renderWeekPreview();
      });
    };
    const loadExisting=async()=>{
      renderHeading();
      try{allWorkouts=(await api(`/api/workouts?student_id=${currentSid()}`)).workouts||[];}
      catch{allWorkouts=[];}
      if(!editW&&!titleTouched&&allWorkouts.length)
        titleInput.value=`Treino ${String.fromCharCode(65+Math.min(allWorkouts.length,25))}`;
      renderExisting(); renderWeekPreview();
    };
    document.querySelectorAll("#weekday-chips .chip").forEach(ch=>ch.onclick=()=>{ch.classList.toggle("selected");renderWeekPreview();});
    titleInput.oninput=()=>{titleTouched=true;renderWeekPreview();};
    studentSelect.onchange=loadExisting;
    loadExisting();

    $("#wf").onsubmit=async e=>{e.preventDefault();const b=fd(e.target);
      const sid=currentSid(); b.student_id=sid;
      b.weekdays=selectedDays();
      b.exercises=[...document.querySelectorAll(".exrow")].map(d=>{const o={id:d.dataset.exid?Number(d.dataset.exid):null,exercise_name:d.querySelector(".exname").value,muscle_group:d.querySelector(".exgroup").value,video_url:d.querySelector(".exvideo").value,method:d.querySelector(".exmethod").value,notes:d.querySelector(".exnotes").value};
        for(const k of ["warmup","prep","work"])for(const f of ["sets","reps","rest","load"])o[`${k}_${f}`]=d.querySelector(`.${k}_${f}`).value;return o;});
      let savedId=editW?.id;
      try{
        if(editW){await api(`/api/workouts/${editW.id}`,{method:"PUT",body:b});}
        else{const r=await api("/api/workouts",{method:"POST",body:b});savedId=r.id;}
      }catch(err){toast(err.message);return;}
      let workouts=[]; try{workouts=(await api(`/api/workouts?student_id=${sid}`)).workouts||[];}catch{}
      const savedW=workouts.find(x=>Number(x.id)===Number(savedId));
      const savedDraft=isDraft(savedW);
      toast(savedDraft?"Rascunho salvo — ainda não publicado":editW?"Treino ajustado":"Treino salvo e enviado");
      c.innerHTML=`<div class="card"><h3>${savedDraft?"Rascunho salvo (aguardando sua aprovação)":"Treino salvo"} para ${esc(studentName(sid))}</h3>
      ${savedDraft?'<p class="muted">O aluno ainda não vê este treino. Aprove abaixo quando estiver do seu jeito, ou volte a editar.</p>':""}
      <p class="muted">Divisão atual da semana:</p><div id="saved-weekbar">${weekBarHtml(workouts,null,false)}</div>
      ${workouts.map(w=>workoutSummaryHtml(w)).join("")}
      <div class="row"><button type="button" id="another-workout">+ Montar outro treino</button>
      <button type="button" class="ghost" id="edit-saved-workout">Editar este treino</button>
      <button type="button" class="ghost" id="back-student">Voltar para a ficha</button></div></div>`;
      c.querySelector("#another-workout").onclick=()=>coachView("workouts",{newStudentId:sid});
      c.querySelector("#edit-saved-workout").onclick=()=>{
        const w=workouts.find(x=>Number(x.id)===Number(savedId)); if(w)coachView("workouts",w);};
      c.querySelector("#back-student").onclick=()=>backToStudent(sid);
      c.querySelectorAll("[data-edit-workout]").forEach(btn=>btn.onclick=()=>{
        const w=workouts.find(x=>x.id==btn.dataset.editWorkout); if(w)coachView("workouts",w);});
      bindDraftActions(c,()=>backToStudent(sid));
      bindWorkoutDayChips(c,workouts,()=>{const bar=c.querySelector("#saved-weekbar");if(bar)bar.innerHTML=weekBarHtml(workouts,null,false);});
    };
  } else {
    const editD=edit&&edit.meals?edit:null;
    const initialSid=editD?editD.student_id:(presetStudentId||STUDENTS[0].id);
    c.innerHTML=`<div class="card"><h3 id="builder-title"></h3><form id="df">
    <p class="muted">Etapas: 1 Aluno e meta · 2 Refeições · 3 Suplementação · 4 Cardio · 5 Protocolo · 6 Peptídeos</p>
    <label>Aluno</label><select name="student_id" ${editD?"disabled":""}>${STUDENTS.map(st=>`<option value="${st.id}" ${Number(st.id)===Number(initialSid)?"selected":""}>${esc(st.name)}</option>`).join("")}</select>
    <div id="existing-diets" class="existing-panel"></div>
    ${editD&&isDraft(editD)?`<p class="draft-banner"><b>Rascunho IA — aguardando sua aprovação.</b> Altere refeições, alimentos, gramas, suplementação e observações. Salvar aqui <b>não publica</b>: nada aparece para o aluno até você tocar em "Aprovar e publicar".</p>`:""}
    <div class="grid2"><div><label>Título</label><input name="title" value="${esc(editD?.title||"Dieta")}" required></div>
    <div><label>Divisão / tipo de dia</label><input name="day_type" value="${esc(editD?.day_type||"")}" placeholder="Ex.: inferiores / superiores / descanso"></div></div>
    <div class="grid">${[["goal_kcal","Meta kcal"],["goal_protein","Proteína g"],["goal_carbs","Carboidrato g"],["goal_fat","Gordura g"]].map(([n,l])=>`<div><label>${l}</label><input name="${n}" type="number" step="0.1" value="${editD?.[n]??0}"></div>`).join("")}</div>
    <div id="meals"></div>
    <label>Suplementação essencial</label><textarea name="supplementation">${esc(editD?.supplementation||"")}</textarea><label>Cardio</label><textarea name="cardio">${esc(editD?.cardio||"")}</textarea>
    <label>Protocolo</label><textarea name="protocol">${esc(editD?.protocol||"")}</textarea><label>Peptídeos</label><textarea name="peptides">${esc(editD?.peptides||"")}</textarea>
    <label>Observações</label><textarea name="notes" placeholder="Observações finais da dieta">${esc(editD?.notes||"")}</textarea>
    <div class="row"><button type="button" class="ghost" id="addmeal">+ Refeição</button><button>${editD?(isDraft(editD)?"Salvar ajustes (sem publicar)":"Salvar ajustes da dieta"):"Salvar nova dieta e enviar ao aluno"}</button></div>
    <p class="muted">Macros atuais (1ª opção de cada refeição): <b id="macros">0 kcal</b></p></form></div>`;

    const studentSelect=document.querySelector('#df [name="student_id"]');
    const currentSid=()=>editD?editD.student_id:Number(studentSelect.value);
    let allDiets=[];
    const renderHeading=()=>{const el=$("#builder-title");if(!el)return;
      el.textContent=editD?`Editando dieta ${editD.title} — ${studentName(currentSid())}`:`Nova dieta para ${studentName(currentSid())}`;};
    const renderExisting=()=>{
      const panel=$("#existing-diets"); if(!panel)return;
      const sid=currentSid(), student=STUDENTS.find(s=>Number(s.id)===Number(sid));
      panel.innerHTML=`<div class="flow-head"><h4>Dietas já montadas de ${esc(studentName(sid))}</h4>
      <button type="button" class="small ghost" data-new-diet-here>+ Nova dieta</button></div>
      ${student?.has_diet===0?'<p class="muted">Aluno <b>Só treino</b>: a dieta pode ser preparada aqui, mas não aparece na área do aluno enquanto o serviço estiver assim.</p>':""}
      ${allDiets.length?allDiets.map(x=>dietSummaryHtml(x,editD?.id)).join("")
        :'<p class="muted">Nenhuma dieta montada ainda para este aluno.</p>'}`;
      panel.querySelector("[data-new-diet-here]").onclick=()=>coachView("diets",{newStudentId:sid});
      panel.querySelectorAll("[data-edit-diet]").forEach(b=>b.onclick=()=>{
        const x=allDiets.find(v=>v.id==b.dataset.editDiet); if(x)coachView("diets",x);});
      bindDraftActions(panel,loadExisting);
    };
    const loadExisting=async()=>{
      renderHeading();
      try{allDiets=(await api(`/api/students/${currentSid()}/full`)).diets||[];}
      catch{allDiets=[];}
      renderExisting();
    };
    studentSelect.onchange=loadExisting;

    const itemRow=(data={})=>`<div class="row itemrow" data-grams="${Number(data.grams||100)}" data-kcal="${Number(data.kcal||0)}" data-protein="${Number(data.protein||0)}" data-carbs="${Number(data.carbs||0)}" data-fat="${Number(data.fat||0)}" data-fiber="${Number(data.fiber||0)}" data-sodium="${Number(data.sodium||0)}"><input class="fname" autocomplete="off" placeholder="Alimento — toque para ver o banco (TACO)" value="${esc(data.food_name||"")}" style="flex:2">
      <input class="fgrams" type="number" value="${Number(data.grams||100)}" title="gramas/ml" style="flex:1"><input class="fhouse" placeholder="Medida caseira" value="${esc(data.household||"")}" style="flex:1"></div>`;
    const optionHtml=(data={})=>`<div class="option"><label>Opção</label><input class="oname" value="${esc(data.name||"Opção 1")}"><div class="items">${(data.items?.length?data.items:[{}]).map(itemRow).join("")}</div>
      <button type="button" class="small ghost additem">+ Alimento</button></div>`;
    const meal=(data={})=>{const d=document.createElement("div");d.className="card meal";
      d.innerHTML=`<div class="grid2"><div><label>Refeição</label><input class="mname" value="${esc(data.name||`Refeição ${document.querySelectorAll(".meal").length+1}`)}"></div>
      <div><label>Horário (opcional)</label><input class="mtime" type="time" value="${esc(data.meal_time||"")}"></div></div><div class="options">
      ${(data.options?.length?data.options:[{}]).map(optionHtml).join("")}</div>
      <div class="row"><button type="button" class="small ghost addopt">+ Opção</button>
      <button type="button" class="small ghost dupopt">Duplicar opção</button>
      <button type="button" class="small danger delmeal">Remover refeição</button></div>`;
      const wire=scope=>{scope.querySelectorAll(".additem").forEach(b=>b.onclick=()=>{b.previousElementSibling.insertAdjacentHTML("beforeend",itemRow());wire(d);calc();});
        scope.querySelectorAll("input").forEach(i=>i.oninput=calc);};
      wire(d);
      d.querySelector(".addopt").onclick=()=>{d.querySelector(".options").insertAdjacentHTML("beforeend",optionHtml({name:"Opção"}));wire(d);};
      d.querySelector(".dupopt").onclick=()=>{const first=d.querySelector(".option");const clone=first.cloneNode(true);
        clone.querySelectorAll("input").forEach((inp,i)=>inp.value=first.querySelectorAll("input")[i].value);
        d.querySelector(".options").appendChild(clone);wire(d);calc();};
      d.querySelector(".delmeal").onclick=()=>{d.remove();
        document.querySelectorAll(".meal .mname").forEach((inp,i)=>{if(/^Refeição \d+$/.test(inp.value))inp.value=`Refeição ${i+1}`;});
        calc();};
      $("#meals").appendChild(d);};
    const collect=()=>[...document.querySelectorAll(".meal")].map(m=>({name:m.querySelector(".mname").value,meal_time:m.querySelector(".mtime")?.value||"",
      options:[...m.querySelectorAll(".option")].map(o=>({name:o.querySelector(".oname").value,
        items:[...o.querySelectorAll(".itemrow")].map(r=>{const name=r.querySelector(".fname").value,grams=Number(r.querySelector(".fgrams").value||0);
          const f=FOODS.find(x=>x.name===name);
          if(f){const k=grams/100;
            return {food_name:name,grams,household:r.querySelector(".fhouse").value,kcal:+((f.kcal||0)*k).toFixed(1),protein:+((f.protein||0)*k).toFixed(1),carbs:+((f.carbs||0)*k).toFixed(1),fat:+((f.fat||0)*k).toFixed(1),fiber:+((f.fiber||0)*k).toFixed(1),sodium:+((f.sodium||0)*k).toFixed(1)};}
          // Alimento próprio/fora do banco: preserva os macros salvos,
          // reescalando se a gramatura mudar na edição.
          const base=Number(r.dataset.grams||0),k=base>0?grams/base:0;
          const scaled=key=>+(Number(r.dataset[key]||0)*k).toFixed(1);
          return {food_name:name,grams,household:r.querySelector(".fhouse").value,kcal:scaled("kcal"),protein:scaled("protein"),carbs:scaled("carbs"),fat:scaled("fat"),fiber:scaled("fiber"),sodium:scaled("sodium")};})
          .filter(i=>i.food_name)}))}));
    const calc=()=>{let t={kcal:0,protein:0,carbs:0,fat:0,fiber:0,sodium:0};for(const m of collect()){const o=m.options[0];if(o)for(const i of o.items)for(const k in t)t[k]+=i[k];}
      const el=$("#macros");if(el)el.textContent=`${Math.round(t.kcal)} kcal · P ${t.protein.toFixed(0)}g · C ${t.carbs.toFixed(0)}g · G ${t.fat.toFixed(0)}g · Fibra ${t.fiber.toFixed(0)}g · Sódio ${Math.round(t.sodium)}mg`;};
    if(editD?.meals?.length) editD.meals.forEach(m=>meal(m)); else meal();
    $("#addmeal").onclick=()=>meal();
    calc(); loadExisting();
    $("#df").onsubmit=async e=>{e.preventDefault();const b=fd(e.target);const sid=currentSid();b.student_id=sid;b.meals=collect();
      let savedId=editD?.id;
      try{
        if(editD){await api(`/api/diets/${editD.id}`,{method:"PUT",body:b});}
        else{const r=await api("/api/diets",{method:"POST",body:b});savedId=r.id;}
      }catch(err){toast(err.message);return;}
      let diets=[]; try{diets=(await api(`/api/students/${sid}/full`)).diets||[];}catch{}
      const savedD=diets.find(x=>Number(x.id)===Number(savedId));
      const savedDraft=isDraft(savedD);
      toast(savedDraft?"Rascunho salvo — ainda não publicado":editD?"Dieta ajustada":"Dieta salva e enviada");
      const student=STUDENTS.find(s=>Number(s.id)===Number(sid));
      c.innerHTML=`<div class="card"><h3>${savedDraft?"Rascunho salvo (aguardando sua aprovação)":"Dieta salva"} para ${esc(studentName(sid))}</h3>
      ${savedDraft?'<p class="muted">O aluno ainda não vê esta dieta. Aprove abaixo quando estiver do seu jeito, ou volte a editar.</p>':""}
      ${student?.has_diet===0?'<p class="muted">Aluno <b>Só treino</b>: esta dieta fica na ficha, mas não aparece na área do aluno enquanto o serviço estiver assim.</p>':""}
      ${diets.map(x=>dietSummaryHtml(x)).join("")}
      <div class="row"><button type="button" id="another-diet">+ Montar outra dieta</button>
      <button type="button" class="ghost" id="edit-saved-diet">Editar esta dieta</button>
      <button type="button" class="ghost" id="back-student">Voltar para a ficha</button></div></div>`;
      c.querySelector("#another-diet").onclick=()=>coachView("diets",{newStudentId:sid});
      c.querySelector("#edit-saved-diet").onclick=()=>{
        const x=diets.find(v=>Number(v.id)===Number(savedId)); if(x)coachView("diets",x);};
      c.querySelector("#back-student").onclick=()=>backToStudent(sid);
      c.querySelectorAll("[data-edit-diet]").forEach(btn=>btn.onclick=()=>{
        const x=diets.find(v=>v.id==btn.dataset.editDiet); if(x)coachView("diets",x);});
      bindDraftActions(c,()=>backToStudent(sid));
    };
  }
}
async function bankView(c,kind){
  const isFood=kind==="foods";
  const load=async q=>{const d=await api(`/api/${isFood?"foods":"exercise-library"}?q=${encodeURIComponent(q||"")}`);return d.items;};
  let items=await load("");
  let importText="",importResult=null;
  const importResultHtml=()=>{
    if(!importResult) return "";
    const r=importResult;
    return `<div class="phase"><b>${r.saved} vídeo(s) salvo(s).</b>
    ${r.savedItems?.length?`<p class="muted">Salvos: ${r.savedItems.map(i=>esc(i.name)).join(" · ")}</p>`:""}
    ${r.notFound?.length?`<p><b>Não encontrados no banco (${r.notFound.length}):</b> ${r.notFound.map(esc).join(" · ")}</p>
    <p class="muted">Confira se o nome está igual ao do banco ou cadastre o exercício abaixo e importe de novo.</p>`:""}
    ${r.invalid?.length?`<p><b>Linhas inválidas (${r.invalid.length}):</b></p>
    ${r.invalid.map(i=>`<p class="muted">${esc(i.line)} — ${esc(i.reason)}</p>`).join("")}`:""}
    </div>`;};
  const render=()=>{c.innerHTML=`<div class="card"><h3>${isFood?"Banco de alimentos":"Banco de exercícios"}</h3>
    <p class="muted">${isFood?"Valores por 100g — fonte: Tabela TACO (NEPA/UNICAMP, 4ª ed., 2011). Confira e edite se precisar.":"Busque por nome ou grupamento e deixe o vídeo de cada exercício salvo: ao prescrever no montador, o link preenche automático."} ${items.length} itens.</p>
    <input id="q" placeholder="Buscar..."><div id="list">${items.slice(0,200).map(i=>isFood
      ?`<p><b>${esc(i.name)}</b> — ${i.kcal??"-"} kcal · P ${i.protein??"-"}g · C ${i.carbs??"-"}g · G ${i.fat??"-"}g · Fibra ${i.fiber??"-"}g · Sódio ${i.sodium??"-"}mg ${i.custom?'<span class="badge">meu</span>':""} <button class="small danger" data-del="${i.id}">Excluir</button></p>`
      :`<div class="phase"><b>${esc(i.name)}</b> <span class="badge">${esc(i.muscle_group)}</span> ${i.custom?'<span class="badge">meu</span>':""}
      <div class="row"><input data-video="${i.id}" value="${esc(i.video_url||"")}" placeholder="Link do vídeo (YouTube) — fica salvo e preenche automático ao prescrever" style="flex:2">
      <button class="small" data-save-video="${i.id}">Salvar vídeo</button>
      ${i.video_url?`<a class="btnlink" href="${esc(i.video_url)}" target="_blank" rel="noopener">Ver vídeo da execução</a>`:""}
      <button class="small danger" data-del="${i.id}">Excluir</button></div></div>`).join("")}</div></div>
    ${isFood?"":`<div class="card"><h3>Importar vídeos em lote</h3>
    <p class="muted">Cole uma linha por exercício, com o nome igual ao do banco (maiúsculas e acentos não importam) e o link do vídeo. Exemplo:<br>
    Supino reto com barra - https://youtube.com/watch?v=...<br>
    Agachamento livre; https://youtu.be/...<br>
    Remada curvada com barra https://youtube.com/watch?v=...</p>
    <form id="import-videos-form"><label>Lista de exercícios e links</label>
    <textarea id="import-videos-text" rows="10" placeholder="Nome do exercício - https://youtube.com/...">${esc(importText)}</textarea>
    <button id="import-videos-btn">Importar vídeos</button></form>
    <div id="import-videos-result">${importResultHtml()}</div></div>`}
    <div class="card"><h3>Cadastrar meu ${isFood?"alimento":"exercício"}</h3><form id="nf">
    ${isFood?`<label>Nome</label><input name="name" required><div class="grid">
      ${[["kcal","kcal/100g"],["protein","Proteína g"],["carbs","Carboidrato g"],["fat","Gordura g"]].map(([n,l])=>`<div><label>${l}</label><input name="${n}" type="number" step="0.1" value="0"></div>`).join("")}</div>
      <input type="hidden" name="source" value="Próprio"><input type="hidden" name="custom" value="1">`
    :`<label>Nome</label><input name="name" required><label>Grupamento</label><input name="muscle_group" required>
      <label>Vídeo (link)</label><input name="video_url"><input type="hidden" name="custom" value="1">`}
    <button>Cadastrar</button></form></div>`;
    let timer; $("#q").oninput=e=>{clearTimeout(timer);timer=setTimeout(async()=>{items=await load(e.target.value);const q=e.target.value;render();$("#q").value=q;$("#q").focus();},250);};
    c.querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{await api(`/api/${isFood?"foods":"exercise-library"}/${b.dataset.del}`,{method:"DELETE"});items=await load("");render();});
    c.querySelectorAll("[data-save-video]").forEach(b=>b.onclick=async()=>{
      const item=items.find(x=>x.id==b.dataset.saveVideo);
      const video=c.querySelector(`[data-video="${b.dataset.saveVideo}"]`).value.trim();
      try{await api(`/api/exercise-library/${item.id}`,{method:"PUT",body:{name:item.name,muscle_group:item.muscle_group,video_url:video,custom:item.custom||0}});
        toast(video?"Vídeo salvo no banco de exercícios":"Vídeo removido");items=await load($("#q").value);const q=$("#q").value;render();$("#q").value=q;}
      catch(err){toast(err.message);}});
    $("#nf").onsubmit=async e=>{e.preventDefault();try{await api(`/api/${isFood?"foods":"exercise-library"}`,{method:"POST",body:fd(e.target)});toast("Cadastrado");items=await load("");render();}catch(err){toast(err.message);}};
    if(!isFood){
      const ta=$("#import-videos-text");
      ta.oninput=()=>{importText=ta.value;};
      $("#import-videos-form").onsubmit=async e=>{e.preventDefault();
        importText=ta.value;
        const btn=$("#import-videos-btn");btn.disabled=true;btn.textContent="Importando...";
        try{
          importResult=await api("/api/exercise-library/import-videos",{method:"POST",body:{text:importText}});
          toast(`${importResult.saved} vídeo(s) salvo(s)`);
          items=await load($("#q").value);const q=$("#q").value;render();$("#q").value=q;
        }catch(err){toast(err.message);btn.disabled=false;btn.textContent="Importar vídeos";}};}};
  render();
}
async function aiView(c){
  await loadStudents();
  const d=await api("/api/ai-archive");
  c.innerHTML=`<div class="card"><h3>IA / Acervo e metodologia</h3>
  <p class="muted">${d.aiConfigured
    ? `Gemini conectado (${esc(d.aiModel||"gemini-3.5-flash-lite")}). A IA gera só um <b>rascunho</b> de treino/dieta a partir do seu acervo, para você revisar e editar — <b>nada é enviado ao aluno automaticamente</b>.`
    : "IA ainda não conectada: crie uma chave no Google AI Studio e configure AI_PROVIDER=gemini e AI_API_KEY nas variáveis do Railway (nunca no chat nem no GitHub). Sem isso, nenhum dado sai do app."}</p></div>
  <div class="card"><h3>Gerar rascunho com IA</h3>
  <p class="muted">Rascunho no seu estilo, usando o acervo abaixo e só exercícios/alimentos dos bancos do app. Revise antes de montar para o aluno.</p>
  <form id="df2"><label>Tipo de rascunho</label><select name="kind"><option value="treino">Treino</option><option value="dieta">Dieta</option></select>
  <label>Aluno (opcional)</label><select name="student_id"><option value="">—</option>${STUDENTS.map(s=>`<option value="${s.id}">${esc(s.name)}${s.has_diet===0?" (Só treino)":""}</option>`).join("")}</select>
  <label>Instruções</label><textarea name="instructions" rows="4" maxlength="4000" placeholder="Ex.: aluno intermediário, foco em quadríceps, 4x por semana"></textarea>
  <button id="draft-btn">Gerar rascunho com IA</button></form>
  <div id="draft-box" hidden><p class="muted" id="draft-warning"></p>
  <div class="draft-result" id="draft-result"></div>
  <div class="row"><button type="button" id="draft-apply" hidden>Montar para o aluno (editar antes de aprovar)</button>
  <button type="button" class="small ghost" id="draft-copy">Copiar rascunho</button></div>
  <p class="muted" id="draft-apply-note"></p>
  <div class="row" id="draft-applied-actions" hidden>
  <button type="button" class="small" id="draft-open-student">Abrir na ficha do aluno</button>
  <button type="button" class="small ghost" id="draft-edit-first">Editar o rascunho agora</button></div></div>
  <p class="muted" id="draft-error"></p><button type="button" class="small" id="draft-retry" hidden>Tentar novamente</button></div>
  <div class="card"><h3>Importar acervo</h3>
  <p class="muted">Cole o texto grande do seu acervo/metodologia de uma vez (pode ser o modelo preenchido inteiro). Ele é salvo em itens, separados pelos títulos.</p>
  <form id="impf"><label>Texto do acervo</label><textarea name="content" rows="8" required placeholder="Cole aqui o acervo completo"></textarea>
  <button>Importar acervo</button></form></div>
  <div class="card"><h3>Registrar acervo / metodologia</h3>
  <p class="muted">Ou registre um texto por vez: treino/dieta de referência ou metodologia.</p>
  <form id="af"><label>Título</label><input name="title" required placeholder="Ex.: Treino de inferiores — modelo">
  <label>Tipo</label><select name="kind"><option value="treino">Treino de referência</option>
  <option value="dieta">Dieta de referência</option><option value="metodologia">Metodologia</option></select>
  <label>Texto</label><textarea name="content" rows="10" required placeholder="Cole o texto completo aqui"></textarea>
  <button>Salvar no acervo</button></form></div>
  <div class="card"><h3>Acervo registrado (${d.items.length})</h3>
  ${d.items.length?d.items.map(i=>`<div class="phase"><b>${esc(i.title)}</b> <span class="badge">${esc(i.kind)}</span>
  <p class="muted">${esc(i.content.slice(0,300))}${i.content.length>300?"…":""}</p>
  <button type="button" class="small danger" data-aidel="${i.id}">Excluir</button></div>`).join(""):"<p class='muted'>Nenhum texto registrado ainda. Importe o acervo acima para a IA montar no seu estilo.</p>"}</div>`;
  $("#af").onsubmit=async e=>{e.preventDefault();try{await api("/api/ai-archive",{method:"POST",body:fd(e.target)});toast("Salvo no acervo");aiView(c);}catch(err){toast(err.message);}};
  $("#impf").onsubmit=async e=>{e.preventDefault();try{const r=await api("/api/ai-archive/import",{method:"POST",body:fd(e.target)});toast(`Acervo importado: ${r.imported} item(ns)`);aiView(c);}catch(err){toast(err.message);}};
  c.querySelectorAll("[data-aidel]").forEach(b=>b.onclick=async()=>{await api(`/api/ai-archive/${b.dataset.aidel}`,{method:"DELETE"});aiView(c);});
  let lastDraft="",lastStructured=null,lastKind="treino",lastStudentId=null,lastCreated=null;
  $("#draft-copy").onclick=async()=>{
    try{await navigator.clipboard.writeText(lastDraft);toast("Rascunho copiado");}
    catch{const ta=document.createElement("textarea");ta.value=lastDraft;document.body.appendChild(ta);ta.select();
      try{document.execCommand("copy");toast("Rascunho copiado");}catch{toast("Não consegui copiar; selecione o texto manualmente");}
      ta.remove();}};
  $("#draft-apply").onclick=async()=>{
    const btn=$("#draft-apply"),note=$("#draft-apply-note"),actions=$("#draft-applied-actions");
    if(!lastStructured||!lastStudentId)return;
    btn.disabled=true;btn.textContent="Montando rascunho...";
    try{
      const r=await api("/api/ai-draft/apply",{method:"POST",
        body:{kind:lastKind,student_id:lastStudentId,structured:lastStructured}});
      lastCreated=r;
      const n=(r.workouts?.length||0)+(r.diets?.length||0);
      note.textContent=`${n} rascunho(s) montado(s) e aguardando sua aprovação. O aluno ainda não vê nada: abra na ficha ou edite agora, altere o que quiser e aprove quando estiver do seu jeito.`;
      actions.hidden=false;btn.hidden=true;
      toast("Rascunho montado — aguardando sua aprovação");
    }catch(err){note.textContent=err.message;btn.disabled=false;}
    finally{btn.textContent="Montar para o aluno (editar antes de aprovar)";}};
  $("#draft-open-student").onclick=async()=>{
    if(!lastCreated){toast("Toque primeiro em “Montar para o aluno (editar antes de aprovar)”");return;}
    if(!lastStudentId)return;
    await coachView("students");
    const detail=$("#detail");if(detail)studentDetail(detail,lastStudentId);};
  $("#draft-edit-first").onclick=()=>{
    if(!lastCreated){toast("Toque primeiro em “Montar para o aluno (editar antes de aprovar)”");return;}
    if(lastCreated.workouts?.length)coachView("workouts",lastCreated.workouts[0]);
    else if(lastCreated.diets?.length)coachView("diets",lastCreated.diets[0]);};
  const draftForm=$("#df2"),retryBtn=$("#draft-retry");
  retryBtn.onclick=()=>draftForm.requestSubmit();
  draftForm.onsubmit=async e=>{e.preventDefault();
    const btn=$("#draft-btn"),box=$("#draft-box"),out=$("#draft-result"),warn=$("#draft-warning"),errBox=$("#draft-error");
    const payload=fd(e.target);
    btn.disabled=true;btn.textContent="Gerando rascunho...";errBox.textContent="";retryBtn.hidden=true;
    const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),65000);
    try{const r=await api("/api/ai-draft",{method:"POST",body:payload,signal:ctrl.signal});
      lastDraft=r.draft||"";lastStructured=r.structured||null;lastKind=r.kind||payload.kind;
      lastStudentId=r.student_id||(payload.student_id?Number(payload.student_id):null);lastCreated=null;
      warn.textContent=r.warning||"Rascunho para revisão do coach.";
      out.textContent=lastDraft||"Sem rascunho.";box.hidden=false;
      const applyBtn=$("#draft-apply"),note=$("#draft-apply-note"),actions=$("#draft-applied-actions");
      actions.hidden=true;applyBtn.disabled=false;
      if(lastStructured&&lastStudentId){applyBtn.hidden=false;
        note.textContent="Ao montar, o rascunho abre editável na ficha/montador e continua invisível para o aluno até você aprovar e publicar.";}
      else{applyBtn.hidden=true;
        note.textContent=lastStructured
          ? "Para montar direto no aluno, selecione o aluno acima e gere de novo."
          : "Desta vez a IA devolveu só texto (sem estrutura para montar automático). Use o texto como base ou gere de novo.";}}
    catch(err){box.hidden=true;
      errBox.textContent=(err?.name==="AbortError"||/load failed|failed to fetch|network/i.test(err?.message||""))
        ? "A geração demorou ou a conexão falhou. Tente de novo."
        : (err?.message||"Não consegui gerar o rascunho agora. Tente de novo.");
      retryBtn.hidden=false;}
    finally{clearTimeout(timer);btn.disabled=false;btn.textContent="Gerar rascunho com IA";}};
}
async function paymentsView(c,onlyDue){
  await loadStudents(); let items=(await api("/api/payments")).items;
  if(onlyDue) items=items.filter(p=>p.status!=="pago");
  const name=id=>STUDENTS.find(s=>s.id===id)?.name||id;
  c.innerHTML=`<div class="card"><h3>${onlyDue?"Vencimentos pendentes":"Financeiro"}</h3>
  ${items.length?`<table><tr><th>Aluno</th><th>Descrição</th><th>Valor</th><th>Vence</th><th>Status</th><th></th></tr>
  ${items.map(p=>`<tr><td>${esc(name(p.student_id))}</td><td>${esc(p.description)}</td><td>${money(p.amount)}</td><td>${fmtDate(p.due_date)}</td><td>${esc(p.status)}</td>
  <td>${p.status!=="pago"?`<button class="small" data-pay="${p.id}">Marcar pago</button>`:""} <button class="small danger" data-del="${p.id}">Excluir</button></td></tr>`).join("")}</table>`:"<p>Nenhum lançamento.</p>"}</div>
  <div class="card"><h3>Novo lançamento</h3><form id="nf"><label>Aluno</label><select name="student_id">${STUDENTS.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select>
  <label>Descrição</label><input name="description" value="Mensalidade"><label>Valor</label><input name="amount" type="number" step="0.01">
  <label>Vencimento</label><input name="due_date" type="date"><input type="hidden" name="status" value="pendente"><input type="hidden" name="paid_date" value="">
  <button>Lançar</button></form></div>`;
  $("#nf").onsubmit=async e=>{e.preventDefault();await api("/api/payments",{method:"POST",body:fd(e.target)});paymentsView(c,onlyDue);};
  c.querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{await api(`/api/payments/${b.dataset.del}`,{method:"DELETE"});paymentsView(c,onlyDue);});
  c.querySelectorAll("[data-pay]").forEach(b=>b.onclick=async()=>{const p=items.find(x=>x.id==b.dataset.pay);
    await api(`/api/payments/${p.id}`,{method:"PUT",body:{...p,status:"pago",paid_date:new Date().toISOString().slice(0,10)}});toast("Marcado como pago");paymentsView(c,onlyDue);});
}
async function obligationsView(c){
  await loadStudents(); const items=(await api("/api/obligations")).items;
  const name=id=>STUDENTS.find(s=>s.id===id)?.name||"—";
  c.innerHTML=`<div class="card"><h3>Obrigações</h3>${items.length?items.map(o=>`<p>${o.done?"✅":"⬜"} <b>${esc(o.title)}</b> — ${esc(name(o.student_id))} · ${o.due_date?fmtDate(o.due_date):"sem data"} ${esc(o.notes)}
  <button class="small ghost" data-toggle="${o.id}">${o.done?"Reabrir":"Concluir"}</button> <button class="small danger" data-del="${o.id}">Excluir</button></p>`).join(""):"<p>Nenhuma obrigação.</p>"}</div>
  <div class="card"><h3>Nova obrigação</h3><form id="nf"><label>Aluno (opcional)</label><select name="student_id"><option value="">—</option>${STUDENTS.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select>
  <label>Título</label><input name="title" required><label>Data</label><input name="due_date" type="date"><label>Observações</label><textarea name="notes"></textarea>
  <input type="hidden" name="done" value="0"><button>Criar</button></form></div>`;
  $("#nf").onsubmit=async e=>{e.preventDefault();const b=fd(e.target);if(!b.student_id)b.student_id=0;await api("/api/obligations",{method:"POST",body:b});obligationsView(c);};
  c.querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{await api(`/api/obligations/${b.dataset.del}`,{method:"DELETE"});obligationsView(c);});
  c.querySelectorAll("[data-toggle]").forEach(b=>b.onclick=async()=>{const o=items.find(x=>x.id==b.dataset.toggle);
    await api(`/api/obligations/${o.id}`,{method:"PUT",body:{...o,done:o.done?0:1,student_id:o.student_id||0}});obligationsView(c);});
}

function fmtDateTime(v){
  if(!v) return "";
  const d=new Date(String(v).replace(" ","T")+"Z");
  return isNaN(d)?String(v):d.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});
}
function messagesHtml(messages,mySender,otherLabel){
  if(!messages.length) return "<p class='muted'>Nenhuma mensagem ainda. Escreva a primeira dúvida abaixo.</p>";
  return `<div class="chat">${messages.map(m=>`<div class="msg ${m.sender===mySender?"mine":"theirs"}">
    <div class="msg-meta">${m.sender===mySender?"Você":esc(otherLabel)} · ${esc(fmtDateTime(m.created_at))}</div>
    <div>${esc(m.body).replace(/\n/g,"<br>")}</div></div>`).join("")}</div>`;
}
function messageFormHtml(placeholder){
  return `<form id="msgform"><label>Sua mensagem</label>
  <textarea name="body" rows="3" maxlength="2000" required placeholder="${esc(placeholder)}"></textarea>
  <button>Enviar mensagem</button></form>
  <p class="muted">As mensagens ficam aqui no app. Não há aviso por push ou e-mail nesta etapa.</p>`;
}
async function coachMessagesView(c,selectedId){
  const d=await api("/api/messages/conversations");
  const list=d.conversations;
  c.innerHTML=`<div class="card"><h3>Conversas</h3>
  ${list.length?list.map(x=>`<button type="button" class="conv ${Number(selectedId)===x.student_id?"active":""}" data-conv="${x.student_id}">
    <span class="conv-top"><b>${esc(x.name)}</b>${x.unread_count?`<span class="unread">${x.unread_count} não lida${x.unread_count>1?"s":""}</span>`:""}</span>
    <span class="muted">${x.last_message?`${x.last_sender==="coach"?"Você: ":""}${esc(String(x.last_message).slice(0,120))}`:"Sem mensagens ainda"}${x.last_message_at?` · ${esc(fmtDateTime(x.last_message_at))}`:""}</span>
  </button>`).join(""):"<p class='muted'>Nenhum aluno cadastrado ainda.</p>"}</div>
  <div id="conv-detail"></div>`;
  c.querySelectorAll("[data-conv]").forEach(b=>b.onclick=()=>coachMessagesView(c,Number(b.dataset.conv)));
  if(!selectedId) return;
  const detail=$("#conv-detail");
  const conv=await api(`/api/messages/${selectedId}`);
  detail.innerHTML=`<div class="card"><h3>${esc(conv.student.name)}</h3>
  ${messagesHtml(conv.messages,"coach",conv.student.name)}
  ${messageFormHtml("Responder ao aluno...")}</div>`;
  detail.querySelector(".chat")?.scrollTo({top:detail.querySelector(".chat").scrollHeight});
  $("#msgform").onsubmit=async e=>{e.preventDefault();
    try{await api(`/api/messages/${selectedId}`,{method:"POST",body:fd(e.target)});toast("Mensagem enviada");coachMessagesView(c,selectedId);}
    catch(err){toast(err.message);}};
}
async function studentMessagesView(c){
  const d=await api("/api/student/messages");
  c.innerHTML=`<div class="card"><h3>Fale com o Medeiros</h3>
  <p class="muted">Tire suas dúvidas básicas de treino e dieta por aqui.</p>
  ${messagesHtml(d.messages,"student","Medeiros")}
  ${messageFormHtml("Escreva sua dúvida...")}</div>`;
  c.querySelector(".chat")?.scrollTo({top:c.querySelector(".chat").scrollHeight});
  $("#msgform").onsubmit=async e=>{e.preventDefault();
    try{await api("/api/student/messages",{method:"POST",body:fd(e.target)});toast("Mensagem enviada");studentView("mensagens");}
    catch(err){toast(err.message);}};
}

const STUDENT_NAV=[["treino","Meu treino"],["dieta","Minha dieta"],["checkin","Check-in"],["feedbacks","Feedbacks"],["mensagens","Fale com o Medeiros"],["evolucao","Evolução"],["ranking","Ranking"]];
async function studentView(section){
  // Botões "Meu treino"/"Minha dieta" só aparecem com conteúdo PUBLICADO
  // montado (rascunho não conta; o servidor só entrega publicados e, para
  // aluno Só treino, nem entrega dieta). Busca os dados antes de montar a
  // navegação para não mostrar botão que não deveria existir.
  let d=null;
  try{ d=await api("/api/student/area"); }catch(err){
    const nav=STUDENT_NAV.filter(n=>n[0]!=="treino"&&n[0]!=="dieta");
    shell("Área do aluno",nav,section);
    $("#content").innerHTML=`<p>${esc(err.message)}</p>`; return;
  }
  const hasWorkout=(d.workouts||[]).length>0;
  const hasDiet=ME?.has_diet!==0&&(d.diets||[]).length>0;
  const nav=STUDENT_NAV.filter(([k])=>(k!=="treino"||hasWorkout)&&(k!=="dieta"||hasDiet));
  // Seção pedida sem conteúdo publicado (ou inexistente) cai para a primeira
  // disponível: treino, dieta, check-in...
  if(!nav.some(n=>n[0]===section)) section=nav[0][0];
  shell(nav.find(n=>n[0]===section)?.[1]||"Área do aluno",nav,section);
  const c=$("#content");
  try{
    if(section==="mensagens"){ await studentMessagesView(c); return; }
    if(section==="treino"){
      if(!d.workouts.length){c.innerHTML="<div class='card'>Seu coach ainda não enviou treino.</div>";}
      else{
        const hasDays=d.workouts.some(w=>parseWeekdays(w.weekdays).length);
        let selected=todayWeekday();
        const exerciseCard=(e,i)=>`<div class="excard">
          <div class="excard-head"><span class="exnum">${i+1}</span><div>
          <h3>${esc(e.exercise_name)}</h3><div class="muted">${esc(e.muscle_group)}</div></div>
          ${e.video_url?`<a class="btnlink" href="${esc(e.video_url)}" target="_blank" rel="noopener">Ver vídeo da execução</a>`:""}</div>
          <div class="phasegrid">${[["warmup","Aquecimento"],["prep","Preparo"],["work","Trabalho"]].map(([k,l])=>`
            <div class="phasecol"><div class="muted">${l}</div><div class="phase-sets">${e[`${k}_sets`]||"—"}</div>
            <div class="phase-sub"><span>Reps<b>${esc(e[`${k}_reps`]||"—")}</b></span><span>Descanso<b>${esc(e[`${k}_rest`]||"—")}</b></span></div>
            ${e[`${k}_load`]?`<div class="muted">Carga sugerida: ${esc(e[`${k}_load`])}</div>`:""}</div>`).join("")}</div>
          ${e.method?`<p><b>Método:</b> ${esc(e.method)}</p>`:""}
          ${e.notes?`<p><b>Observações:</b> ${esc(e.notes)}</p>`:""}
          ${[["warmup","Aquecimento"],["prep","Preparo"],["work","Trabalho"]].map(([k,l])=>e[`${k}_sets`]?`<div class="logphase"><b>${l}</b>
            ${Array.from({length:Number(e[`${k}_sets`])||0},(_,j)=>`<div class="row logrow" data-ex="${e.id}" data-name="${esc(e.exercise_name)}" data-group="${esc(e.muscle_group)}" data-phase="${l}" data-set="${j+1}">
            <span>Série ${j+1}</span><input class="lload" type="number" step="0.5" placeholder="Carga kg" style="flex:1"><input class="lreps" type="number" placeholder="Reps" style="flex:1"></div>`).join("")}</div>`:"").join("")}
        </div>`;
        const render=()=>{
          const dayWorkouts=hasDays?d.workouts.filter(w=>parseWeekdays(w.weekdays).includes(selected)):d.workouts;
          c.innerHTML=`<div class="card student-clean"><h3>Divisão da semana</h3>${weekBarHtml(d.workouts,selected,true)}
          ${hasDays?"":'<p class="muted">Seu treino ainda não tem dias da semana definidos pelo coach.</p>'}</div>
          ${dayWorkouts.length?dayWorkouts.map(w=>`<div class="card student-clean"><h3>${esc(w.title)} <span class="muted">${esc(w.day_label)}</span></h3>
            ${w.notes?`<p class="muted">${esc(w.notes)}</p>`:""}${w.exercises.map(exerciseCard).join("")}</div>`).join("")
            +`<button id="savelogs">Salvar anotações do treino</button>`
            :`<div class="card"><h3>Descanso</h3><p class="muted">Nenhum treino neste dia.</p></div>`}`;
          c.querySelectorAll("[data-weekday]").forEach(b=>b.onclick=()=>{selected=Number(b.dataset.weekday);render();});
          const btn=$("#savelogs"); if(btn) btn.onclick=async()=>{
            const logs=[...document.querySelectorAll(".logrow")].map(r=>({workout_exercise_id:Number(r.dataset.ex),exercise_name:r.dataset.name,muscle_group:r.dataset.group,phase:r.dataset.phase,set_number:Number(r.dataset.set),load:Number(r.querySelector(".lload").value||0),reps:Number(r.querySelector(".lreps").value||0)})).filter(l=>l.load>0&&l.reps>0);
            if(!logs.length) return toast("Anote carga e reps de pelo menos uma série");
            const r=await api("/api/student/logs",{method:"POST",body:{logs}});toast(`Anotado! Volume load: ${Math.round(r.volume)} kg`);};
        };
        render();
      }
    }
    else if(section==="dieta"){
      const mealTitle=(m,i)=>{const mm=String(m.name||"").match(/(\d+)\s*$/);return mm?`REF ${mm[1]}`:esc(m.name||`REF ${i+1}`);};
      const optionTotals=o=>{const t={kcal:0,protein:0,carbs:0,fat:0};
        for(const i of o.items)for(const k in t)t[k]+=Number(i[k]||0);return t;};
      c.innerHTML=d.diets.length?d.diets.map(x=>`<div class="card student-clean"><h3>${esc(x.title)} <span class="muted">${esc(x.day_type)} · v${x.version}</span></h3>
      <p><b>Meta:</b> ${x.goal_kcal} kcal · P ${x.goal_protein}g · C ${x.goal_carbs}g · G ${x.goal_fat}g<br>
      <b>Atual:</b> ${Math.round(x.totals.kcal)} kcal · P ${Math.round(x.totals.protein)}g · C ${Math.round(x.totals.carbs)}g · G ${Math.round(x.totals.fat)}g · Fibra ${Math.round(x.totals.fiber||0)}g · Sódio ${Math.round(x.totals.sodium||0)}mg</p>
      ${x.meals.map((m,mi)=>m.options.map(o=>{const t=optionTotals(o);return `<div class="mealcard">
        <div class="mealcard-top"><span class="muted">TEAM MEDEIROS</span>${m.meal_time?`<span class="muted">◷ ${esc(m.meal_time)}</span>`:""}</div>
        <h3>${mealTitle(m,mi)}</h3>${x.meals[mi].options.length>1||o.name?`<p class="muted">${esc(o.name)}</p>`:""}
        <div class="mealitems">${o.items.map(i=>`<div class="mealitem"><b>${i.grams} g</b><span>${esc(i.food_name)}${i.household?` <span class="muted">(${esc(i.household)})</span>`:""}</span></div>`).join("")||'<p class="muted">Sem alimentos nesta opção.</p>'}</div>
        <div class="meal-macros">
          <div class="macro kcal"><b>${Math.round(t.kcal)}</b><span>kcal</span></div>
          <div class="macro"><b>${Math.round(t.protein)}g</b><span>proteína</span></div>
          <div class="macro"><b>${Math.round(t.carbs)}g</b><span>carbo</span></div>
          <div class="macro"><b>${Math.round(t.fat)}g</b><span>gordura</span></div>
        </div></div>`;}).join("")).join("")}
      ${x.supplementation?`<p><b>Suplementação essencial:</b> ${esc(x.supplementation)}</p>`:""}${x.cardio?`<p><b>Cardio:</b> ${esc(x.cardio)}</p>`:""}
      ${x.protocol?`<p><b>Protocolo:</b> ${esc(x.protocol)}</p>`:""}${x.peptides?`<p><b>Peptídeos:</b> ${esc(x.peptides)}</p>`:""}${x.notes?`<p><b>Observações:</b> ${esc(x.notes)}</p>`:""}</div>`).join("")
      :"<div class='card'>Seu coach ainda não enviou dieta.</div>";
    }
    else if(section==="checkin"){
      const scale=(name,label,max=10)=>`<label>${label}: <b id="v_${name}"></b></label><input type="range" name="${name}" min="0" max="${max}" value="${Math.ceil(max/2)}" oninput="document.getElementById('v_${name}').textContent=this.value">`;
      c.innerHTML=`<div class="card"><form id="cf"><h3>Peso</h3><div class="grid2">
      <div><label>Peso anterior (jejum, kg)</label><input name="weight_prev" type="number" step="0.1"></div>
      <div><label>Peso atual (jejum, kg)</label><input name="weight_now" type="number" step="0.1"></div></div>
      <h3>Dieta</h3>${scale("adherence","Quanto seguiu dieta + treino (1-10)")}
      <label>Se não foi 10, o que aconteceu?</label><textarea name="adherence_reason"></textarea>
      <label><input type="checkbox" name="free_meal" style="width:auto"> Fez refeição livre?</label><input name="free_meal_what" placeholder="Qual?">
      ${scale("hunger","Nível de fome (0-10)")}
      <label><input type="checkbox" name="digestive" style="width:auto"> Teve problema digestivo?</label><input name="digestive_meal" placeholder="Em qual refeição?">
      <h3>Sono</h3><label>Média de horas por noite</label><input name="sleep_hours" type="number" step="0.5">${scale("sleep_quality","Qualidade do sono (0-5)",5)}
      <h3>Treino</h3>${scale("pump","Pump (0-5)",5)}${scale("energy","Energia (0-5)",5)}${scale("strength","Força (0-5)",5)}${scale("recovery","Recuperação (0-5)",5)}
      <label>Observações</label><textarea name="notes"></textarea>
      <h3>Fotos de avaliação</h3>
      <p class="muted">Anexe frente, lado e costas para o coach avaliar junto às respostas. JPG, PNG, WebP ou HEIC, até 5 MB cada. Só você e seu coach veem essas fotos.</p>
      <div class="photos" id="photo-slots">
      ${[["front","Frente"],["side","Lado"],["back","Costas"]].map(([pose,label])=>`
        <figure class="photo-slot" data-pose="${pose}">
          <div class="photo-preview"><span class="muted">Sem foto</span></div>
          <figcaption>${label}</figcaption>
          <label class="photo-pick">Escolher foto<input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" data-photo="${pose}" hidden></label>
          <button type="button" class="small ghost" data-photo-remove="${pose}" hidden>Remover</button>
        </figure>`).join("")}
      </div>
      <button>Enviar check-in</button></form></div>`;
      c.querySelectorAll("input[type=range]").forEach(r=>r.dispatchEvent(new Event("input")));
      const chosenPhotos={};
      c.querySelectorAll("[data-photo]").forEach(input=>{
        input.onchange=()=>{
          const pose=input.dataset.photo,file=input.files[0];
          const slot=c.querySelector(`.photo-slot[data-pose="${pose}"]`);
          const preview=slot.querySelector(".photo-preview"),remove=slot.querySelector("[data-photo-remove]");
          if(!file) return;
          if(!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)){toast("Envie uma imagem JPG, PNG, WebP ou HEIC");input.value="";return;}
          if(file.size>5*1024*1024){toast("Cada foto deve ter no máximo 5 MB");input.value="";return;}
          const reader=new FileReader();
          reader.onload=()=>{ chosenPhotos[pose]=reader.result;
            preview.innerHTML=`<img src="${reader.result}" alt="Prévia da foto">`;
            slot.querySelector(".photo-pick").firstChild.textContent="Substituir foto";
            remove.hidden=false; };
          reader.readAsDataURL(file);
        };
      });
      c.querySelectorAll("[data-photo-remove]").forEach(btn=>{
        btn.onclick=()=>{ const pose=btn.dataset.photoRemove;
          delete chosenPhotos[pose];
          const slot=c.querySelector(`.photo-slot[data-pose="${pose}"]`);
          slot.querySelector(".photo-preview").innerHTML='<span class="muted">Sem foto</span>';
          slot.querySelector("[data-photo]").value="";
          slot.querySelector(".photo-pick").firstChild.textContent="Escolher foto";
          btn.hidden=true; };
      });
      $("#cf").onsubmit=async e=>{e.preventDefault();const b=fd(e.target);b.free_meal=e.target.free_meal.checked;b.digestive=e.target.digestive.checked;
        b.photos=chosenPhotos;
        try{await api("/api/student/checkins",{method:"POST",body:b});toast("Check-in enviado!");studentView("feedbacks");}
        catch(err){toast(err.message);}};
    }
    else if(section==="feedbacks"){
      c.innerHTML=d.checkins.length?d.checkins.map(x=>`<div class="card"><span class="muted">${esc(x.created_at)}</span>${checkinHtml(x)}
      ${x.feedback?"":"<p class='muted'>Aguardando feedback do coach.</p>"}</div>`).join(""):"<div class='card'>Nenhum check-in enviado ainda.</div>";
    }
    else if(section==="evolucao"){c.innerHTML=`<div class="card"><h3>Volume load evolutivo</h3>${volumeChart(d.volumeSeries)}${volumeByGroupHtml(d.volumeByGroup)}</div>`;}
    else if(section==="ranking"){c.innerHTML=`<div class="card"><h3>Ranking</h3><p class="muted">Pontos por seguir os treinos, fazer as anotações e enviar check-ins.</p>${rankingTable(d.ranking)}</div>`;}
  }catch(err){c.innerHTML=`<p>${esc(err.message)}</p>`;}
}
boot();
