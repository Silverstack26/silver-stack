(() => {
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = "silver-stack-v1";
  const config = window.SILVER_APP_CONFIG || {};
  const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  let items = Array.isArray(stored)?stored:stored.items;
  let sales = Array.isArray(stored)?[]:(stored.sales||[]);
  let goal = Number(stored.goal ?? localStorage.getItem("silver-stack-goal") ?? 100);
  let categoryGoals = Array.isArray(stored)?{}:(stored.categoryGoals||{});
  const defaultMilestones=[10,25,50,100,250,500,1000];
  const validMilestones=a=>Array.isArray(a)&&a.length<=30&&a.every(n=>typeof n==="number"&&Number.isFinite(n)&&n>=0.0001&&n<=100000000&&Math.round(n*10000)/10000===n);
  const normalizeMilestones=a=>[...new Set(validMilestones(a)?a:defaultMilestones)].sort((a,b)=>a-b);
  let milestones=normalizeMilestones(stored.milestones), milestoneCloudReady=false;
  const selected = new Set(), categories=["Rounds","Bars","Constitutional","Foreign coins","Collectibles","Other"];
  let spot = null, spotUpdated = null, supabase = null, session = null, currentView = "overview";
  const fmt = (n, digits=2) => Number(n || 0).toLocaleString(undefined,{minimumFractionDigits:digits,maximumFractionDigits:digits});
  const money = n => new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(n||0));
  const SILVER_PRESETS = {
    dime:{name:"90% U.S. Dime",category:"Constitutional",oz:0.07234},
    quarter:{name:"90% U.S. Quarter",category:"Constitutional",oz:0.18084},
    half:{name:"90% U.S. Half Dollar",category:"Constitutional",oz:0.36169},
    morgan:{name:"Morgan Silver Dollar",category:"Constitutional",oz:0.77344},
    peace:{name:"Peace Silver Dollar",category:"Constitutional",oz:0.77344},
    kennedy40:{name:"40% Kennedy Half Dollar (1965–1970)",category:"Constitutional",oz:0.1479},
    warNickel:{name:"35% Silver War Nickel (1942–1945)",category:"Constitutional",oz:0.05626},
    genericRound:{name:"1 oz Silver Round",category:"Rounds",oz:1},
    round2:{name:"2 oz Silver Round",category:"Rounds",oz:2},
    round5:{name:"5 oz Silver Round",category:"Rounds",oz:5},
    round10:{name:"10 oz Silver Round",category:"Rounds",oz:10},
    eagle:{name:"American Silver Eagle — 1 oz",category:"Rounds",oz:1},
    maple:{name:"Canadian Maple Leaf — 1 oz",category:"Rounds",oz:1},
    britannia:{name:"British Britannia — 1 oz",category:"Rounds",oz:1},
    philharmonic:{name:"Austrian Philharmonic — 1 oz",category:"Rounds",oz:1},
    tenth:{name:"1/10 oz Silver Round",category:"Rounds",oz:0.1},
    quarterOz:{name:"1/4 oz Silver Round",category:"Rounds",oz:0.25},
    halfOz:{name:"1/2 oz Silver Round",category:"Rounds",oz:0.5},
    bar1:{name:"1 oz Silver Bar",category:"Bars",oz:1},
    bar5:{name:"5 oz Silver Bar",category:"Bars",oz:5},
    bar10:{name:"10 oz Silver Bar",category:"Bars",oz:10},
    barKilo:{name:"1 Kilo Silver Bar",category:"Bars",oz:32.1507466},
    bar100:{name:"100 oz Silver Bar",category:"Bars",oz:100}
  };
  const totalOz = () => items.reduce((s,x)=>s+(Number(x.qty)||0)*(Number(x.oz)||0),0);
  const totalCost = () => items.reduce((s,x)=>s+(Number(x.cost)||0),0);
  const safe = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function saveLocal(){if(session)return;localStorage.setItem(STORAGE_KEY,JSON.stringify({items,sales,categoryGoals,goal,portfolioHistory,milestones}));}
  function toast(msg){const t=$("toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2600);}
  function dateLabel(d){if(!d)return "Date not recorded";return new Date(d+"T12:00:00").toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"});}
  async function loadSpot(){
    try{
      const r=await fetch("https://api.gold-api.com/price/XAG",{cache:"no-store"});
      if(!r.ok)throw new Error("Price service unavailable");
      const d=await r.json();
      const p=Number(d.price ?? d.ask ?? d.rate);
      if(!Number.isFinite(p)||p<=0)throw new Error("Invalid spot quote");
      spot=p;freshQuote=true;marketHistory=addObservation(marketHistory,{day:localDay(),price:p});saveHistory(historyKey,marketHistory);spotUpdated=d.updatedAt||d.updated_at||d.timestamp||new Date().toISOString();
      render();
      $("spotUpdated").textContent="Updated "+new Date(spotUpdated).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"});
    }catch(e){
      freshQuote=false;$("spotUpdated").textContent="Live quote unavailable";
      $("spotPrice").textContent="Unavailable";
      $("sideSpot").textContent="Unavailable";
    }
  }
  function render(){
    const oz=totalOz(), value=spot===null?null:oz*spot, cost=totalCost();
    $("totalOz").innerHTML=fmt(oz,4)+' <small>ozt</small>';
    $("meltValue").textContent=value===null?"—":money(value);
    $("itemCount").textContent=items.length;
    const knownOz=items.filter(x=>Number(x.cost)>0).reduce((s,x)=>s+Number(x.qty)*Number(x.oz),0);
    $("avgCost").textContent=knownOz>0&&cost>0?money(cost/knownOz):"—";
    $("spotPrice").textContent=spot===null?"$—":money(spot);
    $("sideSpot").textContent=spot===null?"Loading…":money(spot)+"/ozt";
    const pct=goal>0?Math.min(100,oz/goal*100):0;
    $("goalProgress").textContent=fmt(oz,2)+" / "+fmt(goal,2)+" ozt";
    $("goalPercent").textContent=fmt(pct,1)+"%";
    $("goalBar").style.width=pct+"%";
    $("remainingOz").textContent=fmt(Math.max(0,goal-oz),4)+" ozt to go";
    $("goalInput").value=goal;
    renderBreakdown();renderRecent();renderInventory();renderActivity();renderAnalytics();renderAnalytics29();renderOverview29();renderMilestones29();renderTools();renderSales();renderHistory();
  }
  function renderMilestones29(){
    const oz=totalOz(), ready=!session||cloudReady;
    $("editMilestones").disabled=!authResolved||busy||!ready||(!!session&&!milestoneCloudReady);
    if(!ready){$("milestones29").textContent="Loading collection…";return;}
    const targets=[...new Set([...milestones,...(Number.isFinite(goal)&&goal>0?[goal]:[])])].sort((a,b)=>a-b);
    $("milestones29").innerHTML=targets.map(t=>{const pct=Math.min(100,Math.max(0,oz/t*100)),left=Math.max(0,t-oz);return `<div class="milestone29"><strong>${fmt(t,Number.isInteger(t)?0:3)} ozt${t===goal?" · Your goal":""}</strong><small>${left===0?"Reached":fmt(left,4)+" ozt remaining"}</small><div class="progress-track" role="progressbar" aria-label="${t} ounce milestone" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct.toFixed(2)}"><div class="progress-fill" style="width:${pct}%"></div></div><small>${left===0?"100% complete":spot===null?fmt(pct,1)+"% complete":money(left*spot)+" remaining at spot"}</small></div>`;}).join("");
  }
  function renderOverview29(){
    const known=items.filter(x=>Number(x.cost)>0), cost=known.reduce((a,x)=>a+Number(x.cost),0), weight=known.reduce((a,x)=>a+Number(x.qty)*Number(x.oz),0);
    const gain=spot!==null&&cost>0?weight*spot-cost:null;
    const sold=sales.reduce((a,s)=>a+Number(s.oz||0),0), ready=!session||cloudReady;
    $("overviewCost").textContent=ready&&known.length?money(cost):"—";
    $("overviewGain").textContent=ready&&gain!==null?(gain>0?"+":"")+money(gain):"—";
    $("overviewROI").textContent=ready&&gain!==null?(gain>0?"+":"")+fmt(gain/cost*100,2)+"%":"—";
    for(const id of ["overviewGain","overviewROI"]) $(id).className=ready&&gain!==null?(gain>0?"positive":gain<0?"negative":""):"";
    $("overviewPurchased").textContent=ready?fmt(totalOz()+sold,4)+" ozt":"—";
    $("overviewSold").textContent=ready?fmt(sold,4)+" ozt":"—";
    $("overviewGoalCost").textContent=ready&&spot!==null?money(Math.max(0,goal-totalOz())*spot):"—";
    $("overviewAllocation").innerHTML=$("allocationChart").innerHTML;
  }
  function renderAnalytics(){
    const known=items.filter(x=>Number(x.cost)>0), cost=known.reduce((s,x)=>s+Number(x.cost),0), weight=known.reduce((s,x)=>s+Number(x.qty)*Number(x.oz),0), total=totalOz();
    const gain=spot!==null&&cost>0?weight*spot-cost:null;
    $("analyticsCost").textContent=cost>0?money(cost):"—";
    $("analyticsGain").textContent=gain===null?"—":(gain>0?"+":"")+money(gain);
    $("analyticsROI").textContent=gain===null?"—":(gain>0?"+":"")+fmt(gain/cost*100,2)+"%";
    for(const id of ["analyticsGain","analyticsROI"]) $(id).className=gain===null?"":gain<0?"negative":gain>0?"positive":"";
    $("analyticsCoverage").textContent=fmt(weight,4)+" of "+fmt(total,4)+" ozt have recorded positive purchase costs. Blank or zero costs are treated as unknown.";
    const cats=["Rounds","Bars","Constitutional","Foreign coins","Collectibles","Other"], colors=["#35685b","#d7b66d","#789b8c","#6b829b","#a68a72","#9b9ca5"];
    const groups=cats.map((name,i)=>({name,color:colors[i],oz:items.filter(x=>(cats.includes(x.category)?x.category:"Other")===name).reduce((s,x)=>s+Number(x.qty)*Number(x.oz),0)})).filter(x=>x.oz>0);
    let offset=0;const stops=groups.map(x=>{const start=offset;offset+=x.oz/total*100;return `${x.color} ${start}% ${offset}%`;});
    $("allocationChart").innerHTML=total>0?`<div class="allocation-ring" style="background:conic-gradient(${stops.join(",")})"><div><strong>${fmt(total,2)}</strong><small>ozt</small></div></div><div class="allocation-legend">${groups.map(x=>`<div><i style="background:${x.color}"></i><span>${x.name}</span><strong>${fmt(x.oz,4)} ozt · ${fmt(x.oz/total*100,1)}%</strong></div>`).join("")}</div>`:'<p class="muted">Add silver to see your allocation.</p>';
    const dates=new Map();let undated=0;
    for(const x of items){const w=Number(x.qty)*Number(x.oz);if(/^\d{4}-\d{2}-\d{2}$/.test(x.date||"")&&Number.isFinite(Date.parse(x.date))){dates.set(x.date,(dates.get(x.date)||0)+w);}else undated+=w;}
    let running=0;const points=[...dates].sort((a,b)=>a[0].localeCompare(b[0])).map(([date,w])=>({date,oz:running+=w}));
    $("growthNote").textContent="Based on dated current holdings only. "+fmt(undated,4)+" ozt without dates excluded. Edits and deletions can change this reconstructed history.";
    if(!points.length){$("growthChart").innerHTML='<p class="muted">Add purchase dates to see stack growth.</p>';return;}
    const max=Math.max(running,0.001), first=Date.parse(points[0].date), last=Date.parse(points.at(-1).date), px=p=>last===first?280:55+(Date.parse(p.date)-first)/(last-first)*475, py=p=>190-p.oz/max*155;
    $("growthChart").innerHTML=`<svg class="growth-svg" viewBox="0 0 560 235" role="img" aria-label="Cumulative dated current silver holdings"><g fill="none" stroke="#dfe6e1">${[0,.25,.5,.75,1].map(v=>`<path d="M55 ${190-v*155}H530"/>`).join("")}</g><g fill="currentColor" font-size="11">${[0,.25,.5,.75,1].map(v=>`<text x="48" y="${194-v*155}" text-anchor="end">${fmt(max*v,1)}</text>`).join("")}<text x="55" y="216">${safe(points[0].date)}</text>${last!==first?`<text x="530" y="216" text-anchor="end">${safe(points.at(-1).date)}</text>`:""}</g><polyline fill="none" stroke="#35685b" stroke-width="3" points="${points.map(p=>px(p)+","+py(p)).join(" ")}"/>${points.map(p=>`<circle cx="${px(p)}" cy="${py(p)}" r="4" fill="#35685b"><title>${safe(p.date)}: ${fmt(p.oz,4)} ozt</title></circle>`).join("")}</svg>`;
  }
  function renderAnalytics29(){
    const ready=!session||cloudReady;
    const eligible=ready?items.filter(x=>Number(x.cost)>0&&Number(x.purchaseSpot)>0&&Number(x.qty)*Number(x.oz)>0):[];
    const oz=eligible.reduce((a,x)=>a+Number(x.qty)*Number(x.oz),0), premium=eligible.reduce((a,x)=>a+Number(x.cost)-Number(x.purchaseSpot)*Number(x.qty)*Number(x.oz),0);
    const card=(label,value)=>`<article class="stat-card"><span>${label}</span><strong>${value}</strong></article>`;
    $("premiumStats").innerHTML=card("RECORDED PREMIUM",oz?money(premium):"—")+card("AVERAGE PREMIUM / OZT",oz?money(premium/oz):"—")+card("COVERED SILVER",ready?fmt(oz,4)+" ozt":"—");
    $("premiumCoverage").textContent=ready?"Current holdings only: "+fmt(oz,4)+" of "+fmt(totalOz(),4)+" ozt have both positive recorded cost and purchase spot. Includes any taxes or fees entered in purchase cost.":"Cloud records loading or unavailable.";
    const months=Number($("analyticsMonths").value), now=new Date(), rows=[];
    for(let i=months-1;i>=0;i--){const d=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-i,1));rows.push({month:d.toISOString().slice(0,7),bought:0,sold:0});}
    const byMonth=new Map(rows.map(r=>[r.month,r]));
    if(ready){for(const x of items){const r=byMonth.get(String(x.date||"").slice(0,7));if(r)r.bought+=Number(x.qty)*Number(x.oz);}for(const x of sales){const r=byMonth.get(String(x.date||"").slice(0,7));if(r)r.sold+=Number(x.oz);}}
    const max=Math.max(0.001,...rows.flatMap(r=>[r.bought,r.sold]));
    $("monthlyActivity").innerHTML=ready?`<div class="monthly-legend"><span>● Remaining purchases</span><span>● Recorded sales</span></div><div class="monthly-table">${rows.slice().reverse().map(r=>`<div class="monthly-row"><strong>${r.month}</strong><div class="monthly-bars"><div><i style="width:${r.bought/max*100}%"></i><span>${fmt(r.bought,4)} ozt</span></div><div><i style="width:${r.sold/max*100}%"></i><span>${fmt(r.sold,4)} ozt</span></div></div><small>Difference ${fmt(r.bought-r.sold,4)} ozt</small></div>`).join("")}</div>`:"Cloud records loading or unavailable.";
  }
  $("analyticsMonths").onchange=renderAnalytics29;
  function renderBreakdown(){
    const cats=["Rounds","Bars","Constitutional","Foreign coins","Collectibles","Other"];
    const totals=cats.map(c=>({name:c,oz:items.filter(x=>x.category===c).reduce((s,x)=>s+x.qty*x.oz,0)}));
    const max=Math.max(0.0001,...totals.map(x=>x.oz));
    $("breakdown").innerHTML=totals.filter(x=>x.oz>0).map(x=>`<div class="breakdown-row"><span>${x.name}</span><div class="bar"><i style="width:${x.oz/max*100}%"></i></div><strong>${fmt(x.oz,3)}</strong></div>`).join("")||'<div class="empty-small">Add your first silver item to see the breakdown.</div>';
  }
  function renderRecent(){
    const sorted=[...items].sort((a,b)=>(b.createdAt||"").localeCompare(a.createdAt||"")).slice(0,4);
    $("recentItems").innerHTML=sorted.map(x=>`<div class="recent-row"><div><strong>${safe(x.name)}</strong><small>${safe(x.category)} · ${dateLabel(x.date)}</small></div><div class="oz">${fmt(x.qty*x.oz,4)} ozt</div><div class="value">${x.cost?money(x.cost):"—"}</div></div>`).join("")||'<div class="empty-small">Your latest additions will appear here.</div>';
  }
  function visibleItems(){
    const q=$("inventorySearch").value.toLowerCase(),cat=$("categoryFilter").value;
    const list=items.filter(x=>(cat==="all"||x.category===cat)&&(`${x.name} ${x.category} ${x.dealer||""}`).toLowerCase().includes(q));
    const sort=$("inventorySort").value;return list.sort((a,b)=>sort==="name"?a.name.localeCompare(b.name):sort==="weight"||sort==="value"?b.qty*b.oz-a.qty*a.oz:sort==="cost"?b.cost-a.cost:sort==="date"?(b.date||"").localeCompare(a.date||""):(b.createdAt||"").localeCompare(a.createdAt||""));
  }
  function renderInventory(){
    const list=visibleItems();for(const id of selected)if(!list.some(x=>x.id===id))selected.delete(id);
    $("inventoryRows").innerHTML=list.map(x=>`<tr><td><input type="checkbox" data-select="${safe(x.id)}" aria-label="Select ${safe(x.name)}" ${selected.has(x.id)?"checked":""}></td><td><strong>${safe(x.name)}</strong><small>${safe(x.dealer||"")}</small></td><td>${safe(x.category)}</td><td>${fmt(x.qty,3)}</td><td><strong>${fmt(x.qty*x.oz,4)} ozt</strong></td><td>${x.cost?money(x.cost):"—"}</td><td>${spot===null?"—":money(x.qty*x.oz*spot)}</td><td>${x.purchaseSpot>0&&x.cost>0&&x.qty*x.oz>0?money(x.cost/(x.qty*x.oz)-x.purchaseSpot):"—"}</td><td class="row-actions"><button data-edit="${safe(x.id)}">Edit</button> · <button data-duplicate="${safe(x.id)}">Duplicate</button> · <button data-delete="${safe(x.id)}">Delete</button></td></tr>`).join("")||'<tr><td colspan="9" class="empty-cell">No matching silver found.</td></tr>';
    $("selectionCount").textContent=selected.size+" selected";$("selectVisible").checked=!!list.length&&selected.size===list.length;$("mobileSelectVisible").checked=$("selectVisible").checked;$("bulkEdit").disabled=!selected.size||busy||(!!session&&!cloudReady);
    const totals=xs=>{const w=xs.reduce((a,x)=>a+x.qty*x.oz,0),cost=xs.reduce((a,x)=>a+x.cost,0);return `${fmt(xs.reduce((a,x)=>a+x.qty,0),3)} items · ${fmt(w,4)} ozt · ${money(cost)} recorded cost · ${spot===null?"—":money(w*spot)} spot value`;};
    const expanded=new Set([...$("categorySummary").querySelectorAll("details[open]")].map(d=>d.dataset.cat));
    $("categorySummary").innerHTML=categories.map((cat,i)=>{const xs=items.filter(x=>x.category===cat),w=xs.reduce((a,x)=>a+x.qty*x.oz,0),g=Number(categoryGoals[cat])||0;return `<div class="summary-row"><strong>${cat}</strong><p>${totals(xs)}</p><button class="text-button" data-category-goal="${i}">${g?fmt(w,2)+" / "+fmt(g,2)+" ozt — edit goal":"Set goal"}</button>${g?`<div class="progress-track"><div class="progress-fill" style="width:${Math.min(100,w/g*100)}%"></div></div>`:""}<details class="category-detail29" data-cat="${i}" ${expanded.has(String(i))?"open":""}><summary>${xs.length} inventory ${xs.length===1?"line":"lines"}</summary>${xs.map(x=>`<div class="category-lot29"><span>${safe(x.name)}<small>${safe(x.dealer||"")}</small></span><strong>${fmt(Number(x.qty)*Number(x.oz),4)} ozt</strong></div>`).join("")||'<p class="muted">No holdings in this category.</p>'}</details></div>`;}).join("");
    const dealers=new Map();for(const x of items){const key=(x.dealer||"").trim()||"Not recorded";if(!dealers.has(key))dealers.set(key,[]);dealers.get(key).push(x);}$("dealerSummary").innerHTML=[...dealers].map(([name,xs])=>`<div class="summary-row"><strong>${safe(name)}</strong><p>${totals(xs)}</p></div>`).join("")||"No holdings recorded.";
  }
  function transactionRows(){
    if(session&&!cloudReady)return [];
    return [...items.map(x=>({type:"purchase",name:x.name,date:x.date||"",source:x.dealer||"",qty:Number(x.qty),oz:Number(x.qty)*Number(x.oz),amount:Number(x.cost)>0?Number(x.cost):null,fees:null,basis:null})),...sales.map(x=>({type:"sale",name:x.name,date:x.date||"",source:x.buyer||"",qty:Number(x.qty),oz:Number(x.oz),amount:Number(x.proceeds),fees:Number(x.fees),basis:x.basis}))].sort((a,b)=>b.date.localeCompare(a.date));
  }
  function filteredTransactions(){const q=$("transactionSearch").value.trim().toLowerCase(),type=$("transactionFilter").value;return transactionRows().filter(x=>(type==="all"||x.type===type)&&[x.name,x.source,x.date].some(v=>String(v||"").toLowerCase().includes(q)));}
  function renderActivity(){
    const ready=!session||cloudReady, sold=sales.reduce((a,x)=>a+Number(x.oz),0), known=sales.filter(x=>x.basis!==null), basis=known.reduce((a,x)=>a+Number(x.basis),0), gain=known.reduce((a,x)=>a+Number(x.proceeds)-Number(x.fees)-Number(x.basis),0);
    const card=(label,value,note="")=>`<article class="stat-card"><span>${label}</span><strong>${ready?value:"—"}</strong><small>${note}</small></article>`;
    $("transactionSummary").innerHTML=card("RECORDED ACQUISITIONS",fmt(totalOz()+sold,4)+" ozt","Holdings plus recorded sales")+card("SILVER SOLD",fmt(sold,4)+" ozt")+card("NET HOLDINGS",fmt(totalOz(),4)+" ozt")+card("RECORDED ACQUISITION COST",money(totalCost()+basis),"Known costs only")+card("GROSS SALES PROCEEDS",money(sales.reduce((a,x)=>a+Number(x.proceeds),0)))+card("REALIZED PROFIT / LOSS",known.length?money(gain):"—","Known sale costs only")+card("REALIZED RETURN",basis>0?fmt(gain/basis*100,2)+"%":"—","Known sale costs only");
    $("transactionNote").textContent=ready?"Purchase rows show remaining inventory lots, not original purchase quantities. Acquisition totals include recorded sold weight and known sold cost basis. Deleted or unrecorded purchases cannot be recovered; sale dates are not purchase dates.":"Cloud records loading or unavailable.";
    $("activityList").innerHTML=filteredTransactions().map(x=>`<div class="activity-card transaction-row"><div><strong>${safe(x.name)}</strong><small>${x.type==="sale"?"Sale":"Purchase · remaining lot"} · ${safe(dateLabel(x.date))} · ${fmt(x.qty,4)} items</small><small>${safe(x.source||"Source not recorded")}${x.type==="sale"?" · Fees "+money(x.fees)+" · Cost "+(x.basis===null?"Unknown":money(x.basis)):""}</small></div><div class="transaction-amount"><b class="${x.type==="sale"?"transaction-sold":"positive"}">${x.type==="sale"?"−":"+"}${fmt(x.oz,4)} ozt</b><small>${x.amount===null?"Cost not recorded":money(x.amount)}</small></div></div>`).join("")||'<p class="muted">No matching records.</p>';
    $("exportTransactions").disabled=!ready;
  }
  $("transactionSearch").addEventListener("input",renderActivity);
  $("transactionFilter").addEventListener("change",renderActivity);
  $("exportTransactions").onclick=()=>{if(session&&!cloudReady)return;const rows=[["Type","Name","Date","Source","Quantity","Fine silver ozt","Cost or gross proceeds USD","Fees USD","Sold cost basis USD"],...filteredTransactions().map(x=>[x.type==="purchase"?"Purchase - remaining lot":"Sale",x.name,x.date,x.source,x.qty,x.oz,x.amount,x.fees,x.basis])];const cell=v=>{let t=String(v??"");if(typeof v==="string"&&/^[\s]*[=+@-]|^[\t\r]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';};downloadFile("silver-stack-transactions.csv",rows.map(r=>r.map(cell).join(",")).join("\n"),"text/csv");};
  function switchView(view){
    currentView=view;
    $("mobileMenu").classList.add("hidden");$("mobileMore").setAttribute("aria-expanded","false");
    if(matchMedia("(max-width:700px)").matches) window.scrollTo(0,0);
    document.querySelectorAll(".view").forEach(el=>el.classList.add("hidden"));
    $(view+"View").classList.remove("hidden");
    document.querySelectorAll(".nav-item").forEach(el=>el.classList.toggle("active",el.dataset.view===view));
    $("mobileMore").classList.toggle("active",["activity","analytics","sales","settings"].includes(view));
    document.querySelectorAll(".nav-item").forEach(el=>{if(el.dataset.view===view)el.setAttribute("aria-current","page");else el.removeAttribute("aria-current");});
    const titles={market:"Silver market",overview:"Overview",inventory:"My inventory",activity:"Transactions",analytics:"Portfolio analytics",tools:"Stacking tools",sales:"Sales history",settings:"Settings & account",about:"About TrackMySilver",help:"Help & FAQ",feedback:"Feedback & bug reporting",privacy:"Privacy policy",history:"Update history"};
    $("pageTitle").textContent=titles[view];$("eyebrow").textContent=view==="overview"?"YOUR COLLECTION":view.toUpperCase().replace("INVENTORY","COLLECTION");
    render();
  }
  function updateItemPreview(){
    const qty=Number($("itemQty").value)||0, oz=Number($("itemOz").value)||0;
    $("itemTotalOz").textContent=fmt(qty*oz,4)+" ozt";
  }
  function applyPreset(key){
    const p=SILVER_PRESETS[key];
    if(!p)return;
    $("itemName").value=p.name;
    $("itemCategory").value=p.category;
    $("itemOz").value=p.oz;
    updateItemPreview();
  }
  let cloudReady=false, busy=false;
  function openItem(item,duplicate=false){
    if(session&&(!cloudReady||busy)){toast("Cloud is loading or busy.");return;}
    $("itemForm").reset();$("itemId").value=duplicate?"":item?.id||"";
    $("modalTitle").textContent=duplicate?"Duplicate silver":item?"Edit silver":"Add silver";
    $("itemName").value=item?.name||"";$("itemCategory").value=item?.category||"Rounds";
    $("itemQty").value=item?.qty??1;$("itemOz").value=item?.oz??1;
    $("itemCost").value=item?.cost??"";$("itemDate").value=item?.date||new Date().toISOString().slice(0,10);
    $("itemDealer").value=item?.dealer||"";$("itemNotes").value=item?.notes||"";
    $("itemPurchaseSpot").value=item?.purchaseSpot??"";if(duplicate){$("itemDate").value=new Date().toISOString().slice(0,10);}updateItemPreview();$("itemDialog").showModal();
  }
  $("itemForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const id=$("itemId").value||crypto.randomUUID();
    const old=items.find(x=>x.id===id);
    const item={id,name:$("itemName").value.trim(),category:$("itemCategory").value,qty:Number($("itemQty").value),oz:Number($("itemOz").value),cost:Number($("itemCost").value)||0,date:$("itemDate").value,dealer:$("itemDealer").value.trim(),notes:$("itemNotes").value.trim(),purchaseSpot:Number($("itemPurchaseSpot").value)||null,createdAt:old?.createdAt||new Date().toISOString()};
    if(!item.name||!Number.isFinite(item.qty)||item.qty<=0||!Number.isFinite(item.oz)||item.oz<0){toast("Check the item name, quantity, and silver weight.");return;}
    if(session){await changeCloud(item,old);return;}
    const idx=items.findIndex(x=>x.id===id);if(idx>=0)items[idx]=item;else items.push(item);
    saveLocal();$("itemDialog").close();render();toast(idx>=0?"Item updated":"Silver added to your stack");
  });
  $("itemPreset").addEventListener("change",e=>{if(e.target.value)applyPreset(e.target.value);});
  $("itemQty").addEventListener("input",updateItemPreview);
  $("itemOz").addEventListener("input",updateItemPreview);
  $("closeDialog").onclick=$("cancelDialog").onclick=()=>$("itemDialog").close();
  $("quickAdd").onclick=()=>openItem();
  let milestoneDraft=[], milestoneOwner=null;
  function drawMilestoneEditor(){
    $("milestoneRows").innerHTML=milestoneDraft.map((n,i)=>`<div class="milestone-edit-row"><label>Target ${i+1} (ozt)<input type="number" min="0.0001" max="100000000" step="0.0001" required value="${safe(n)}" data-mile-input="${i}"></label><button type="button" class="text-button" data-mile-remove="${i}" aria-label="Remove target ${i+1}">Remove</button></div>`).join("");
    $("addMilestone").disabled=milestoneDraft.length>=30;
  }
  $("editMilestones").onclick=()=>{if(!authResolved||busy||(session&&(!cloudReady||!milestoneCloudReady)))return;milestoneOwner=session?.user.id||null;milestoneDraft=[...milestones];drawMilestoneEditor();$("milestoneDialog").showModal();};
  $("milestoneRows").oninput=e=>{if(e.target.dataset.mileInput!==undefined)milestoneDraft[Number(e.target.dataset.mileInput)]=e.target.value;};
  $("milestoneRows").onclick=e=>{if(e.target.dataset.mileRemove!==undefined){milestoneDraft.splice(Number(e.target.dataset.mileRemove),1);drawMilestoneEditor();}};
  $("addMilestone").onclick=()=>{if(milestoneDraft.length<30){milestoneDraft.push("");drawMilestoneEditor();$("milestoneRows").querySelector("div:last-child input")?.focus();}};
  $("resetMilestones").onclick=()=>{milestoneDraft=[...defaultMilestones];drawMilestoneEditor();};
  $("cancelMilestones").onclick=()=>$("milestoneDialog").close();
  $("milestoneForm").onsubmit=async e=>{e.preventDefault();if(busy||!authResolved||(session?.user.id||null)!==milestoneOwner)return;const next=milestoneDraft.map(Number);if(!validMilestones(next)){toast("Enter valid positive milestone targets.");return;}const clean=normalizeMilestones(next),u=milestoneOwner;busy=true;$("saveMilestones").disabled=true;try{if(u){if(!cloudReady||!milestoneCloudReady)throw Error("Cloud milestone settings unavailable.");const {error}=await supabase.from("silver_stack_settings").upsert({user_id:u,milestones:clean},{onConflict:"user_id"});if(error)throw Error(error.message);}if((session?.user.id||null)!==u)return;const old=milestones;milestones=clean;try{saveLocal();}catch(err){milestones=old;throw err;}$("milestoneDialog").close();toast("Milestones saved");}catch(err){toast(err.message);}finally{busy=false;$("saveMilestones").disabled=false;render();}};
  $("editGoal").onclick=()=>switchView("settings");
  $("saveGoal").onclick=()=>{const v=Number($("goalInput").value);if(v>0){goal=v;saveLocal();render();syncSettings();toast("Stacking goal updated");}};
  $("inventorySearch").addEventListener("input",renderInventory);$("categoryFilter").addEventListener("change",renderInventory);
  $("mobileMore").onclick=()=>{const open=$("mobileMenu").classList.toggle("hidden")===false;$("mobileMore").setAttribute("aria-expanded",String(open));};
  document.addEventListener("click",e=>{if(!e.target.closest("#mobileMenu,#mobileMore")){$("mobileMenu").classList.add("hidden");$("mobileMore").setAttribute("aria-expanded","false");}});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("mobileMenu").classList.contains("hidden")){$("mobileMenu").classList.add("hidden");$("mobileMore").setAttribute("aria-expanded","false");$("mobileMore").focus();}});
  $("mobileSelectVisible").onchange=e=>{$("selectVisible").checked=e.target.checked;$("selectVisible").dispatchEvent(new Event("change"));};
  document.querySelectorAll(".nav-item").forEach(b=>b.onclick=()=>switchView(b.dataset.view));
  document.querySelectorAll("[data-goto]").forEach(b=>b.onclick=()=>switchView(b.dataset.goto));
  $("inventoryRows").addEventListener("click",async e=>{
    const edit=e.target.dataset.edit,del=e.target.dataset.delete,dup=e.target.dataset.duplicate;if(dup){const x=items.find(i=>i.id===dup);if(x)openItem(x,true);}
    if(edit){const x=items.find(i=>i.id===edit);if(x)openItem(x);}
    if(del&&confirm("Remove this item from your inventory?")){if(session){await changeCloud(null,items.find(i=>i.id===del));return;}items=items.filter(i=>i.id!==del);saveLocal();render();toast("Item removed");}
  });
  function exportInventory29(list,label){
    if(!authResolved||busy||(session&&!cloudReady)){toast("Wait for synchronization, then retry.");return;}
    const rows=[["Name","Category","Quantity","Fine silver per item (ozt)","Total fine silver (ozt)","Recorded purchase cost USD","Purchase date","Dealer","Notes","Purchase spot USD/ozt","Estimated spot value USD","Premium USD/ozt"],...list.map(x=>{const w=Number(x.qty)*Number(x.oz);return [x.name,x.category,x.qty,x.oz,w,Number(x.cost)>0?Number(x.cost):null,x.date,x.dealer,x.notes,Number(x.purchaseSpot)>0?Number(x.purchaseSpot):null,spot===null?null:w*spot,w>0&&x.cost>0&&x.purchaseSpot>0?x.cost/w-x.purchaseSpot:null];})];
    const cell=v=>{let t=String(v??"");if(typeof v==="string"&&(/^[\s]*[=+@-]/.test(t)||/^[\t\r\n]/.test(t)))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';};
    downloadFile("silver-stack-"+label+"-"+new Date().toISOString().slice(0,10)+".csv","\uFEFF"+rows.map(r=>r.map(cell).join(",")).join("\r\n"),"text/csv;charset=utf-8");toast("CSV exported");
  }
  $("exportCsv").onclick=()=>exportInventory29(items,"inventory");
  $("exportVisible29").onclick=()=>exportInventory29(visibleItems(),"filtered-inventory");
  $("printSummary29").onclick=()=>{
    if(!authResolved||busy||(session&&!cloudReady)){toast("Wait for synchronization, then retry.");return;}
    const oz=totalOz(), cost=totalCost();
    $("printReport29").innerHTML=`<h1>TrackMySilver — Collection summary</h1><p>${safe(new Date().toLocaleDateString())} · All current holdings</p><p>Fine silver: ${fmt(oz,4)} ozt</p><p>Recorded cost: ${money(cost)}</p><p>Estimated spot value: ${spot===null?"Unavailable":money(oz*spot)}</p><p>Inventory lines: ${items.length}</p><p>Goal: ${fmt(goal,2)} ozt</p><h2>Category breakdown</h2>${categories.map(cat=>`<p>${safe(cat)}: ${fmt(items.filter(x=>x.category===cat).reduce((s,x)=>s+Number(x.qty)*Number(x.oz),0),4)} ozt</p>`).join("")}<p>Costs may be incomplete. Spot estimates exclude premiums and collectible value.</p>`;
    document.body.classList.add("print-summary29");try{window.print();}finally{document.body.classList.remove("print-summary29");$("printReport29").replaceChildren();}
  };
  $("downloadBackup").onclick=async()=>{try{const b=await currentBackup();exportBackup(b);toast("Backup downloaded");}catch(e){toast(e.message);}};
  $("clearLocal").onclick=()=>{if(confirm("This clears the inventory saved in this browser. It does not delete any cloud account data. Continue?")){if(session){toast("Sign out first.");return;}items=[];sales=[];portfolioHistory=[];localStorage.removeItem(guestHistoryKey);saveLocal();render();toast("Local inventory cleared");}};
  function downloadFile(name,data,type){const a=document.createElement("a"),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);}
  function syncSettings(){if(!supabase||!session)return;supabase.from("silver_stack_settings").upsert({user_id:session.user.id,goal_oz:goal},{onConflict:"user_id"}).then(({error})=>{if(error)console.error(error);});}
  async function changeCloud(item,old){
    if(!cloudReady||busy||!session)return;
    const u=session.user.id;busy=true;renderSales();
    try{
      const payload=item&&{id:item.id,user_id:u,name:item.name,category:item.category,quantity:item.qty,fine_oz_each:item.oz,cost_total:item.cost,purchase_date:item.date||null,dealer:item.dealer,notes:item.notes,purchase_spot:item.purchaseSpot??null,created_at:item.createdAt};
      let q;
      if(old){q=(item?supabase.from("silver_stack_items").update(payload):supabase.from("silver_stack_items").delete()).eq("id",old.id).eq("user_id",u).eq("quantity",old.qty).eq("cost_total",old.cost).eq("fine_oz_each",old.oz).select("id");}else{q=supabase.from("silver_stack_items").insert(payload).select("id");}
      const {data,error}=await q;if(error||!data?.length)throw Error(error?.message||"Inventory changed on another device.");
      if(session?.user.id===u){if($("itemDialog").open)$("itemDialog").close();toast("Inventory saved");}
    }catch(e){toast(e.message);}finally{if(session?.user.id===u)await loadCloud();busy=false;renderSales();}
  }
  async function loadCloud(){
    const userId=session?.user.id;if(!userId)return;cloudReady=false;renderSales();
    const {data,error}=await supabase.from("silver_stack_items").select("*").eq("user_id",userId).order("created_at",{ascending:false});
    if(error){toast("Could not load cloud inventory: "+error.message);return;}
    if(session?.user.id!==userId)return;
    const loadedItems=(data||[]).map(x=>({id:x.id,name:x.name,category:x.category,qty:Number(x.quantity),oz:Number(x.fine_oz_each),cost:Number(x.cost_total||0),date:x.purchase_date||"",dealer:x.dealer||"",notes:x.notes||"",purchaseSpot:x.purchase_spot===null?null:Number(x.purchase_spot)||null,createdAt:x.created_at}));
    const {data:s}=await supabase.from("silver_stack_settings").select("goal_oz,category_goals").eq("user_id",userId).maybeSingle();
    if(session?.user.id!==userId)return;
    const {data:ms,error:msError}=await supabase.from("silver_stack_settings").select("milestones").eq("user_id",userId).maybeSingle();
    if(session?.user.id!==userId)return;
    milestoneCloudReady=!msError;milestones=normalizeMilestones(ms?.milestones);
    const {data:history,error:saleError}=await supabase.from("silver_stack_sales").select("*").eq("user_id",userId).order("created_at",{ascending:true});
    if(session?.user.id!==userId)return;
    if(saleError){toast("Cloud sales unavailable: "+saleError.message);return;}
    items=loadedItems;categoryGoals=s?.category_goals||{};goal=Number(s?.goal_oz||100);sales=(history||[]).map(x=>({id:x.id,itemId:x.item_id,name:x.name,qty:Number(x.quantity),oz:Number(x.fine_oz),basis:x.basis===null?null:Number(x.basis),proceeds:Number(x.proceeds),fees:Number(x.fees),date:x.sale_date,buyer:x.buyer||""}));cloudReady=true;
    render();loadHistory(userId);toast("Your cloud collection is synced");
  }
  const recoveryReturn = new URLSearchParams(location.search).get("recovery")==="1";
  let recoveryMode="email";
  function openRecovery(passwordMode){
    recoveryMode=passwordMode?"password":"email";
    $("recoveryForm").reset();
    $("recoveryEmail").value=$("authEmail").value;
    $("recoveryEmailFields").classList.toggle("hidden",passwordMode);
    $("recoveryPasswordFields").classList.toggle("hidden",!passwordMode);
    $("recoveryEmail").disabled=passwordMode;
    $("newPassword").disabled=$("confirmPassword").disabled=!passwordMode;
    $("recoveryTitle").textContent=passwordMode?"Choose a new password":"Reset your password";
    $("recoveryHint").textContent=passwordMode?"Use at least 8 characters and confirm your new password.":"Enter your account email to receive a secure reset link.";
    $("submitRecovery").textContent=passwordMode?"Save new password":"Send reset email";
    $("recoveryMessage").textContent="";
    switchView("settings");
    if(!$("recoveryDialog").open)$("recoveryDialog").showModal();
  }
  function closeRecovery(){
    $("recoveryForm").reset();
    $("recoveryDialog").close();
    recoveryMode="email";
    if(recoveryReturn)history.replaceState(null,"",location.pathname);
  }
  $("forgotPassword").onclick=()=>openRecovery(false);
  $("cancelRecovery").onclick=async()=>{
    if(recoveryMode==="password" && supabase){const {error}=await supabase.auth.signOut({scope:"local"});if(error){$("recoveryMessage").textContent=error.message;return;}}
    closeRecovery();
  };
  $("recoveryDialog").addEventListener("cancel",e=>{e.preventDefault();if(!$("submitRecovery").disabled)$("cancelRecovery").click();});
  $("recoveryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const msg=$("recoveryMessage"),button=$("submitRecovery");
    if(!supabase){msg.textContent="Cloud accounts are unavailable.";return;}
    button.disabled=$("cancelRecovery").disabled=true;
    try{
      if(recoveryMode==="email"){
        const email=$("recoveryEmail").value.trim();
        if(!email||!$("recoveryEmail").checkValidity()){msg.textContent="Enter a valid email address.";return;}
        const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:"https://trackmysilver.com/?recovery=1"});
        if(error){msg.textContent="Unable to send a reset email right now. Please try again later.";return;}
        msg.textContent="If an account exists for that email, a reset link will arrive shortly. Check your spam folder too.";
      }else{
        const password=$("newPassword").value;
        if(password.length<8||password!==$("confirmPassword").value){msg.textContent="Passwords must match and contain at least 8 characters.";return;}
        if(!session){msg.textContent="Your recovery session expired. Request a new link.";return;}
        const {error}=await supabase.auth.updateUser({password});
        if(error){msg.textContent=error.message;return;}
        closeRecovery();toast("Password updated successfully");
      }
    }catch(error){msg.textContent="Unable to complete the request. Check your connection and try again.";}
    finally{button.disabled=$("cancelRecovery").disabled=false;}
  });
  async function initAuth(){
    if(!config.supabaseUrl||!config.supabaseAnonKey||!window.supabase){authResolved=true;$("authStatus").textContent="Guest mode is ready. Cloud accounts become available after Supabase is configured in config.js.";return;}
    supabase=window.supabase.createClient(config.supabaseUrl,config.supabaseAnonKey);
    supabase.auth.onAuthStateChange((event,s)=>{
      applySession(s);
      if(event==="PASSWORD_RECOVERY" && s){openRecovery(true);}
      if(event==="SIGNED_OUT" && recoveryMode==="password"){closeRecovery();}
    });
    const {data}=await supabase.auth.getSession();
    applySession(data.session);
    if(recoveryReturn && recoveryMode!=="password"){
      openRecovery(false);
      $("recoveryMessage").textContent="This reset link is invalid or expired. Request a new email below.";
    }
  }
  function resetCollection(){
    if($("backupDialog").open)$("backupDialog").close();
    cloudReady=false;items=[];sales=[];goal=100;categoryGoals={};milestones=normalizeMilestones(null);milestoneCloudReady=false;if($("milestoneDialog").open)$("milestoneDialog").close();selected.clear();if($("bulkDialog").open)$("bulkDialog").close();
    if($("saleDialog").open)$("saleDialog").close();
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem("silver-stack-goal");
    $("authEmail").value="";$("authPassword").value="";
    $("inventorySearch").value="";$("categoryFilter").value="all";
    if($("itemDialog").open)$("itemDialog").close();
    $("itemForm").reset();$("itemId").value="";
    render();
  }
  function applySession(next){
    authResolved=true;
    const previous=session?.user.id;
    session=next;
    if(previous!==session?.user.id){
      portfolioHistory=[];historyOwner=null;historyMessage="";localStorage.removeItem(guestHistoryKey);
      resetCollection();
      if(session){const id=session.user.id;setTimeout(()=>{if(session?.user.id===id)loadCloud();},0);}
    }
    updateAuthUI();
  }
  function updateAuthUI(){
    const logged=!!session;
    $("authHeading").textContent=logged?"Account connected":"Your account";
    $("authStatus").textContent=logged?`Signed in as ${session.user.email}. Your collection is connected to cloud sync.`:"You're using guest mode. Create an account to sync your private collection across devices.";
    $("authForm").classList.toggle("hidden",logged);$("signOut").classList.toggle("hidden",!logged);
    $("accountMini").innerHTML=logged?`<span>${safe(session.user.email)}</span><small>Cloud sync enabled</small>`:"Guest collection <small>Stored on this device</small>";
  }
  $("signUp").onclick=async()=>{if(sales.length){toast("Guest sales exist. Account switching is disabled to protect them.");return;}if(!supabase){toast("Cloud setup needed first — see README.");return;}const email=$("authEmail").value,password=$("authPassword").value;if(password.length<8){toast("Use a password with at least 8 characters.");return;}const {error}=await supabase.auth.signUp({email,password});toast(error?error.message:"Check your email to confirm your account.");};
  $("signIn").onclick=async()=>{if(sales.length){toast("Guest sales exist. Export your backup before switching accounts; account switching clears guest data.");return;}if(!supabase){toast("Cloud setup needed first — see README.");return;}const {error}=await supabase.auth.signInWithPassword({email:$("authEmail").value,password:$("authPassword").value});if(error)toast(error.message);};
  $("signOut").onclick=async()=>{const {error}=await supabase.auth.signOut();if(error){toast(error.message);return;}session=null;portfolioHistory=[];historyOwner=null;historyMessage="";localStorage.removeItem(guestHistoryKey);resetCollection();updateAuthUI();switchView("settings");toast("Signed out");};
  const faceValues={dime:.1,quarter:.25,half:.5,morgan:1,peace:1,kennedy40:.5,warNickel:.05};
  for(const key of Object.keys(faceValues)){const o=document.createElement("option");o.value=key;o.textContent=SILVER_PRESETS[key].name;$("coinType").append(o);}
  function renderTools(){
    const manual=$("manualSpot").checked;$("toolSpot").disabled=!manual;
    if(!manual)$("toolSpot").value=spot===null?"":spot;
    const s=Number($("toolSpot").value), validSpot=s>0&&Number.isFinite(s);
    $("toolSpotNote").textContent=manual?"Manual quote (does not change portfolio values).":validSpot?"Using the latest available market quote.":"Quote unavailable; enable manual override.";
    function results(id,w,priceId,face){
      const raw=$(priceId).value,p=Number(raw),validPrice=raw!==""&&p>=0&&Number.isFinite(p),m=w*s;
      if(!Number.isFinite(w)||w<=0){$(id).textContent="Enter a valid positive quantity and weight.";return;}
      const rows=[["Fine silver",fmt(w,4)+" ozt"],...(face===undefined?[]:[["Face value",money(face)]]),["Melt value",validSpot?money(m):"—"],["Cost per ounce",validPrice?money(p/w):"—"],["Total premium",validPrice&&validSpot?money(p-m):"—"],["Premium per ounce",validPrice&&validSpot?money((p-m)/w):"—"],["Premium percentage",validPrice&&validSpot?fmt((p-m)/m*100,2)+"%":"—"]];
      $(id).innerHTML=rows.map(([a,b])=>`<div><span>${a}</span><strong>${b}</strong></div>`).join("");
    }
    const q=Number($("bullQty").value),w=Number($("bullOz").value);results("bullResults",q>0&&w>0?q*w:0,"bullPrice");
    const k=$("coinType").value,f=faceValues[k],a=Number($("coinAmount").value),n=$("coinMode").value==="face"?a/f:a;
    results("coinResults",n>0&&Math.abs(n-Math.round(n))<1e-7?Math.round(n)*SILVER_PRESETS[k].oz:0,"coinPrice",Math.round(n)*f);
  }
  for(const id of ["manualSpot","toolSpot","bullQty","bullOz","bullPrice","coinType","coinMode","coinAmount","coinPrice"]) $(id).addEventListener("input",renderTools);
  let pendingBackup=null;
  const uuidOK=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
  function validateBackup(b){
    if(!b||!Array.isArray(b.items)||b.items.length>10000|| (b.version!==undefined&&b.version!==3))throw Error("Unsupported backup format.");
    const full=b.version===3;
    if(full&&(!Array.isArray(b.sales)||!Array.isArray(b.portfolioHistory)||!b.categoryGoals||typeof b.categoryGoals!=="object"||Array.isArray(b.categoryGoals)))throw Error("Incomplete full backup.");
    const num=(v,min,max)=>{if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max)throw Error("Invalid numeric value.");return v;};
    const str=(v,max=10000)=>{if(typeof v!=="string"||v.length>max)throw Error("Invalid text field.");return v;};
    const day=v=>{if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw Error("Invalid date.");return v;};
    const id=(v,seen)=>{if(!uuidOK(v)||seen.has(v.toLowerCase()))throw Error("Invalid or duplicate ID.");seen.add(v.toLowerCase());return v.toLowerCase();};
    const ids=new Set(),sids=new Set(),days=new Set();
    const clean=b.items.map(x=>{if(!x||!categories.includes(x.category)||!str(x.name,500).trim())throw Error("Invalid inventory entry.");return {id:id(x.id,ids),name:x.name,category:x.category,qty:num(x.qty,.000001,99999999),oz:num(x.oz,0,999999),cost:num(x.cost,0,999999999999),date:x.date?day(x.date):"",dealer:str(x.dealer||""),notes:str(x.notes||""),purchaseSpot:x.purchaseSpot==null?null:num(x.purchaseSpot,.01,999999999999),createdAt:x.createdAt&&Number.isFinite(Date.parse(x.createdAt))?new Date(x.createdAt).toISOString():new Date().toISOString()};});
    const ss=b.sales??[];if(!Array.isArray(ss)||ss.length>10000)throw Error("Invalid sales list.");
    const sold=ss.map(x=>{if(!uuidOK(x.itemId))throw Error("Invalid sale item ID.");return {id:id(x.id,sids),itemId:x.itemId.toLowerCase(),name:str(x.name,500),qty:num(x.qty,.000001,99999999),oz:num(x.oz,0,1e15),basis:x.basis==null?null:num(x.basis,0,999999999999),proceeds:num(x.proceeds,0,999999999999),fees:num(x.fees,0,999999999999),date:day(x.date),buyer:str(x.buyer||"")};});
    const hist=b.portfolioHistory??[];if(!Array.isArray(hist)||hist.length>10000)throw Error("Invalid history list.");
    const snapshots=hist.map(x=>{const d=day(x.day);if(days.has(d))throw Error("Duplicate snapshot date.");days.add(d);const price=num(x.price,.000001,1e12),oz=num(x.oz,0,1e15);return {day:d,price,oz,value:price*oz};});
    const goals={};for(const [k,v] of Object.entries(b.categoryGoals||{})){if(!categories.includes(k))throw Error("Invalid category goal.");goals[k]=num(v,.000001,1e9);}
    if(b.milestones!==undefined&&!validMilestones(b.milestones))throw Error("Invalid milestone targets.");
    return {...(b.milestones!==undefined?{milestones:normalizeMilestones(b.milestones)}:{}),version:full?3:2,items:clean,sales:sold,goal:b.goal==null?null:num(b.goal,.000001,99999999),categoryGoals:goals,portfolioHistory:snapshots};
  }
  function localBackup(){return {version:3,items,sales,goal,categoryGoals,portfolioHistory,milestones,exportedAt:new Date().toISOString()};}
  async function currentBackup(){if(!authResolved||busy||historyBusy)throw Error("Wait for synchronization, then retry.");if(!session)return localBackup();const uid=session.user.id;const {data,error}=await supabase.rpc("export_silver_backup");if(error)throw Error(error.message);if(session?.user.id!==uid)throw Error("Account changed.");const {data:ms,error:me}=await supabase.from("silver_stack_settings").select("milestones").eq("user_id",uid).maybeSingle();if(me)throw Error(me.message);if(session?.user.id!==uid)throw Error("Account changed.");return {...data,milestones:normalizeMilestones(ms?.milestones)};}
  function exportBackup(b){downloadFile("silver-stack-backup-"+new Date().toISOString().slice(0,10)+".json",JSON.stringify(b,null,2),"application/json");}
  $("importBackup").onclick=()=>{if(busy||!authResolved)return;$("backupFile").click();};
  $("backupFile").onchange=async()=>{const f=$("backupFile").files[0];$("backupFile").value="";if(!f)return;const uid=session?.user.id||null;try{if(f.size>10000000)throw Error("Backup exceeds 10 MB.");const b=validateBackup(JSON.parse(await f.text()));if((session?.user.id||null)!==uid)throw Error("Account changed.");pendingBackup={b,uid};$("backupPreview").textContent=`${b.items.length} inventory entries · ${fmt(b.items.reduce((s,x)=>s+x.qty*x.oz,0),4)} ozt · ${b.sales.length} sales · ${b.portfolioHistory.length} snapshots. ${b.version===3?"Complete backup":"Legacy backup: merge only"}.`;$("backupMode").value="merge";$("backupMode").options[1].disabled=b.version!==3;$("restoreGoal").checked=false;$("restoreGoal").disabled=b.goal===null;$("restoreMilestones").checked=false;$("restoreMilestones").disabled=b.milestones===undefined;$("backupDialog").showModal();}catch(e){toast(e.message);}};
  $("cancelBackup").onclick=()=>$("backupDialog").close();$("backupDialog").addEventListener("close",()=>{pendingBackup=null;});
  $("backupForm").onsubmit=async e=>{e.preventDefault();if(!pendingBackup||busy||historyBusy)return;const {b,uid}=pendingBackup;if((session?.user.id||null)!==uid)return;const replace=$("backupMode").value==="replace", restore=$("restoreGoal").checked, restoreMs=$("restoreMilestones").checked&&b.milestones!==undefined;const button=e.target.querySelector('[type="submit"]');
    try{const before=await currentBackup();if((session?.user.id||null)!==uid||busy||historyBusy)throw Error("Account or synchronization changed; retry.");
      if(replace&&b.version!==3)throw Error("Only complete backups can replace a collection.");
      if(!replace&&(before.sales.length||b.sales.length))throw Error("Merge is disabled when either collection contains sales, to avoid resurrecting sold inventory. Use a complete replacement backup instead.");
      if(replace){exportBackup(before);if(!confirm("A safety backup was requested. Confirm it downloaded successfully before replacing ALL inventory, sales and portfolio history. Continue?"))return;}
      busy=true;button.disabled=true;
      if(uid){const {milestones:ignored,...rpcBackup}=b;const {milestones:previous,...rpcBefore}=before;const {error}=await supabase.rpc("restore_silver_backup",{p_backup:rpcBackup,p_before:rpcBefore,p_replace:replace,p_goals:restore});if(error)throw Error(error.message);if(session?.user.id===uid){$("backupDialog").close();if(restoreMs){const {error:msError}=await supabase.from("silver_stack_settings").upsert({user_id:uid,milestones:b.milestones},{onConflict:"user_id"});if(msError){await loadCloud();toast("Collection restored, but milestones failed: "+msError.message);return;}}await loadCloud();toast("Cloud restoration saved");}}
      else{const ids=new Set(items.map(x=>x.id)),key=x=>JSON.stringify([x.name,x.category,x.qty,x.oz,x.cost,x.date,x.dealer,x.notes,x.purchaseSpot??null]),keys=new Set(items.map(key));const next=replace?b.items:[...items,...b.items.filter(x=>!ids.has(x.id)&&!keys.has(key(x)))];const nextSales=replace?b.sales:sales;const nextHistory=replace?b.portfolioHistory:[...portfolioHistory,...b.portfolioHistory.filter(x=>!portfolioHistory.some(y=>y.day===x.day))].sort((x,y)=>x.day.localeCompare(y.day));const nextGoal=restore?b.goal:goal,nextGoals=restore&&b.version===3?b.categoryGoals:categoryGoals;localStorage.setItem(STORAGE_KEY,JSON.stringify({items:next,sales:nextSales,goal:nextGoal,categoryGoals:nextGoals,portfolioHistory:nextHistory,milestones:restoreMs?b.milestones:milestones}));if(restoreMs)milestones=b.milestones;items=next;sales=nextSales;goal=nextGoal;categoryGoals=nextGoals;portfolioHistory=nextHistory;$("backupDialog").close();render();toast("Guest restoration saved");}
    }catch(err){toast("Restore not confirmed: "+err.message);}finally{busy=false;button.disabled=false;renderSales();}};

  function saleDraft(){
    const x=items.find(i=>i.id===$("saleItem").value), q=Number($("saleQty").value), p=Number($("salePrice").value), f=Number($("saleFees").value);
    if(!x||!Number.isFinite(q)||q<=0||q>Number(x.qty)||!$("salePrice").value||!Number.isFinite(p)||p<0||!Number.isFinite(f)||f<0||!$("saleDate").value)return null;
    const basis=Number(x.cost)>0?Math.round(Number(x.cost)*q/Number(x.qty)*100)/100:null;
    return {id:crypto.randomUUID(),itemId:x.id,name:x.name,qty:q,oz:q*Number(x.oz),basis,proceeds:p,fees:f,date:$("saleDate").value,buyer:$("saleBuyer").value.trim()};
  }
  function renderSales(){
    const known=sales.filter(s=>s.basis!==null), basis=known.reduce((a,s)=>a+s.basis,0), gain=known.reduce((a,s)=>a+s.proceeds-s.fees-s.basis,0);
    const card=(label,value)=>`<article class="stat-card"><span>${label}</span><strong>${value}</strong></article>`;
    const realized=card("REALIZED PROFIT / LOSS",known.length?money(gain):"—")+card("REALIZED ROI",basis>0?fmt(gain/basis*100,2)+"%":"—");
    $("realizedSummary").innerHTML=session&&!cloudReady?card("REALIZED RETURNS","Unavailable"):realized;
    $("salesSummary").innerHTML=card("SILVER SOLD",fmt(sales.reduce((a,s)=>a+s.oz,0),4)+" ozt")+card("GROSS PROCEEDS",money(sales.reduce((a,s)=>a+s.proceeds,0)))+realized;
    $("salesStatus").textContent=session?(cloudReady?"Sales are saved to your account. Returns exclude unknown purchase costs.":"Cloud data loading or unavailable. Refresh to retry."):"Guest sales are saved on this device. Returns exclude sales with unknown purchase costs.";
    $("newSale").disabled=(!!session&&!cloudReady)||busy||!items.length;
    $("salesList").innerHTML=sales.slice().reverse().map(s=>`<div class="activity-card"><div><strong>${safe(s.name)}</strong><small>${safe(s.date)} · ${fmt(s.qty,4)} items · ${fmt(s.oz,4)} ozt · ${safe(s.buyer)}</small><small>Gross ${money(s.proceeds)} · Fees ${money(s.fees)} · Cost ${s.basis===null?"Unknown":money(s.basis)}</small></div><b>${s.basis===null?"Unknown gain":money(s.proceeds-s.fees-s.basis)}</b></div>`).join("")||'<p class="muted">No sales recorded.</p>';
  }
  function previewSale(){const s=saleDraft();$("salePreview").textContent=s?`${fmt(s.oz,4)} ozt sold · Net ${money(s.proceeds-s.fees)} · Realized gain ${s.basis===null?"unknown":money(s.proceeds-s.fees-s.basis)}`:"Enter a valid quantity within the selected lot and sale price.";}
  $("newSale").onclick=()=>{if((session&&!cloudReady)||busy||!items.length)return;$("saleForm").reset();$("saleItem").replaceChildren(...items.map(x=>{const o=document.createElement("option");o.value=x.id;o.textContent=x.name+" — "+x.qty+" available";return o;}));$("saleQty").value=Math.min(1,Number(items[0].qty));$("saleDate").value=new Date().toISOString().slice(0,10);previewSale();$("saleDialog").showModal();};
  $("saleForm").addEventListener("input",previewSale);$("cancelSale").onclick=()=>$("saleDialog").close();
  $("saleForm").onsubmit=async e=>{e.preventDefault();if(busy||(session&&!cloudReady))return;const s=saleDraft();if(!s){toast("Check sale details.");return;}if(!confirm("Record this sale and deduct the quantity? This cannot be undone in this release."))return;
    if(session){const u=session.user.id,x=items.find(i=>i.id===s.itemId);busy=true;renderSales();const button=$("saleForm").querySelector('button[type="submit"],button:not([type])');if(button)button.disabled=true;
      try{const {error}=await supabase.rpc("record_silver_sale",{p_id:s.id,p_item:s.itemId,p_qty:s.qty,p_proceeds:s.proceeds,p_fees:s.fees,p_date:s.date,p_buyer:s.buyer,p_expected_qty:x.qty,p_expected_cost:x.cost,p_expected_oz:x.oz});if(error)throw Error(error.message);if(session?.user.id===u)toast("Cloud sale recorded");}catch(e){toast("Sale result uncertain or rejected. Check history before retrying: "+e.message);}finally{if(session?.user.id===u){$("saleDialog").close();await loadCloud();}busy=false;if(button)button.disabled=false;renderSales();}return;}
    const next=items.map(x=>x.id===s.itemId?{...x,qty:Number(x.qty)-s.qty,cost:s.basis===null?0:Math.max(0,Math.round((Number(x.cost)-s.basis)*100)/100)}:x).filter(x=>x.qty>0), history=[...sales,s];
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify({items:next,sales:history,categoryGoals,goal,portfolioHistory,milestones}));}catch(e){toast("Sale not saved. Inventory unchanged.");return;}
    items=next;sales=history;$("saleDialog").close();render();toast("Sale recorded");
  };

  $("feedbackForm").addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]'),status=$("feedbackStatus");button.disabled=true;status.textContent="Sending…";try{const response=await fetch("/",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(new FormData(form)).toString()});if(!response.ok)throw Error("Submission failed");form.reset();status.textContent="Report submitted. Thank you for your feedback!";}catch(err){status.textContent="Could not send feedback. Your message is still here; please try again later.";}finally{button.disabled=false;}});

  $("inventorySort").onchange=renderInventory;
  $("inventoryRows").addEventListener("change",e=>{const id=e.target.dataset.select;if(id){e.target.checked?selected.add(id):selected.delete(id);renderInventory();}});
  $("selectVisible").onchange=e=>{selected.clear();if(e.target.checked)visibleItems().forEach(x=>selected.add(x.id));renderInventory();};
  $("bulkEdit").onclick=()=>{if(!selected.size||busy||(session&&!cloudReady))return;$("bulkForm").reset();$("bulkDialog").showModal();};
  $("cancelBulk").onclick=()=>$("bulkDialog").close();
  $("bulkForm").onsubmit=async e=>{e.preventDefault();if(busy||(session&&!cloudReady))return;const patch={},cat=$("bulkCategory").value;if(cat)patch.category=cat;if($("bulkDealerChange").checked)patch.dealer=$("bulkDealer").value.trim();const ids=[...selected];if(!ids.length||!Object.keys(patch).length)return;if(!confirm(`Update ${ids.length} entries?`))return;
    if(session){const u=session.user.id;busy=true;try{const {data,error}=await supabase.from("silver_stack_items").update(patch).eq("user_id",u).in("id",ids).select("id");if(error)throw Error(error.message);if(session?.user.id===u)toast(`${data.length} entries updated`);}catch(err){toast(err.message);}finally{if(session?.user.id===u)await loadCloud();busy=false;}}else{items=items.map(x=>ids.includes(x.id)?{...x,...patch}:x);saveLocal();toast("Entries updated");}selected.clear();$("bulkDialog").close();render();};
  $("categorySummary").onclick=async e=>{if(e.target.dataset.categoryGoal===undefined||busy||(session&&!cloudReady))return;const cat=categories[Number(e.target.dataset.categoryGoal)],raw=prompt(`Goal for ${cat} in troy ounces (0 removes goal)`,categoryGoals[cat]||"");if(raw===null)return;const n=Number(raw);if(!Number.isFinite(n)||n<0||n>1e9){toast("Enter a valid goal");return;}const next={...categoryGoals};if(n)next[cat]=n;else delete next[cat];if(session){const u=session.user.id;busy=true;try{const {error}=await supabase.from("silver_stack_settings").upsert({user_id:u,category_goals:next},{onConflict:"user_id"});if(error)throw Error(error.message);if(session?.user.id!==u)return;}catch(err){toast(err.message);return;}finally{busy=false;}}categoryGoals=next;saveLocal();render();};
  $("printInventory").onclick=()=>{if(session&&!cloudReady)return;window.print();};

  const historyKey="silver-stack-market-history", guestHistoryKey="silver-stack-guest-history";
  function readHistory(key){try{const a=JSON.parse(localStorage.getItem(key)||"[]");return Array.isArray(a)?a.filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.day)&&Number.isFinite(x.price)&&x.price>0):[];}catch(e){return [];}}
  let marketHistory=readHistory(historyKey), portfolioHistory=Array.isArray(stored.portfolioHistory)?stored.portfolioHistory:readHistory(guestHistoryKey), historyOwner=null, historyBusy=false, historyMessage="", authResolved=false, freshQuote=false;
  function saveGuestSnapshot(){try{saveLocal();return true;}catch(e){return false;}}
  function saveHistory(key,rows){try{localStorage.setItem(key,JSON.stringify(rows));return true;}catch(e){return false;}}
  function addObservation(rows,row){return [...rows.filter(x=>x.day!==row.day),row].sort((a,b)=>a.day.localeCompare(b.day));}
  function localDay(d=new Date()){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
  function historyFilter(rows,n){const d=new Date();d.setDate(d.getDate()-Math.max(0,n-1));return rows.filter(x=>!n||x.day>=localDay(d));}
  function chartHistory(id,rows,key,format){
    const el=$(id);if(!rows.length){el.textContent="No observations in this period yet.";return;}
    const vals=rows.map(x=>x[key]);
    if(rows.length<2|| (key!=='price'&&vals.every(v=>v===0))){el.innerHTML=`<div class="history-summary"><strong>${safe(format(vals.at(-1)))}</strong></div><div class="history-empty">${rows.length<2?'More daily snapshots are needed to show a trend.':'No holdings recorded in this period.'}</div>`;return;}
    const min=Math.min(...vals),max=Math.max(...vals),pad=(max-min||Math.max(max*.1,1))*.1,lo=Math.max(0,min-pad),hi=max+pad,span=hi-lo||1;
    const first=Date.parse(rows[0].day),last=Date.parse(rows.at(-1).day),pts=rows.map((x,i)=>[last===first?220:78+324*(Date.parse(x.day)-first)/(last-first),160-130*(vals[i]-lo)/span]);
    const delta=vals.at(-1)-vals[0],change=rows.length>1?`${delta>0?'+':delta<0?'−':''}${format(Math.abs(delta))}${vals[0]>0?' ('+ (delta>0?'+':'')+fmt(delta/vals[0]*100,2)+'%)':''}`:'Not enough data';
    const ticks=[...new Set([0,Math.round((rows.length-1)/3),Math.round((rows.length-1)*2/3),rows.length-1])];
    const label=d=>d.slice(5).replace('-','/');
    el.innerHTML=`<div class="history-summary"><strong>${safe(format(vals.at(-1)))}</strong><span class="${delta<0?'history-down':delta>0?'history-up':''}">${safe(change)}</span><small>Change over selected observations</small></div><svg class="growth-svg history-chart enhanced-chart" viewBox="0 0 420 190" role="img" aria-label="${safe(format(vals[0]))} to ${safe(format(vals.at(-1)))}">${[0,1,2,3,4].map(i=>{const y=160-i*32.5,v=lo+span*i/4;return `<path d="M78 ${y}H402" stroke="currentColor" opacity=".14"/><text x="72" y="${y+4}" text-anchor="end" font-size="10" fill="currentColor">${safe(key==='oz'?fmt(v,2)+' ozt':money(v))}</text>`}).join('')}<polygon points="${pts[0][0]},160 ${pts.map(p=>p.join(',')).join(' ')} ${pts.at(-1)[0]},160" fill="currentColor" opacity=".07"/><polyline points="${pts.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#77988a" stroke-width="2.5"/>${pts.map(p=>`<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#77988a"/>`).join('')}${ticks.map(i=>`<text x="${pts[i][0]}" y="180" text-anchor="middle" font-size="10" fill="currentColor">${label(rows[i].day)}</text>`).join('')}<circle class="history-marker" r="5" fill="currentColor" visibility="hidden"/></svg><label class="history-scrub">Explore recorded dates <input type="range" min="0" max="${rows.length-1}" value="${rows.length-1}" step="1" ${rows.length===1?'disabled':''}></label><div class="history-detail" aria-live="polite"></div>`;
    const svg=el.querySelector('svg'),slider=el.querySelector('input'),marker=el.querySelector('.history-marker'),detail=el.querySelector('.history-detail');
    function select(i){const r=rows[i];slider.value=i;marker.setAttribute('cx',pts[i][0]);marker.setAttribute('cy',pts[i][1]);marker.setAttribute('visibility','visible');detail.textContent=`${r.day} · ${format(r[key])}`+(key!=='price'?` · Spot ${money(r.price)}/ozt`:'');}
    slider.oninput=()=>select(Number(slider.value));svg.onpointerdown=e=>{const point=svg.createSVGPoint();point.x=e.clientX;point.y=e.clientY;const matrix=svg.getScreenCTM();if(!matrix)return;const x=point.matrixTransform(matrix.inverse()).x;select(pts.reduce((best,p,i)=>Math.abs(p[0]-x)<Math.abs(pts[best][0]-x)?i:best,0));};svg.onpointermove=e=>{if(e.pointerType==='mouse'||e.buttons)svg.onpointerdown(e);};select(rows.length-1);
  }
  function historyStats(id,rows,key,format){const v=rows.map(x=>x[key]);$(id).textContent=v.length?`Latest ${format(v.at(-1))} · Low ${format(Math.min(...v))} · High ${format(Math.max(...v))} · Change ${v.length>1?format(v.at(-1)-v[0])+(v[0]>0?" ("+fmt((v.at(-1)-v[0])/v[0]*100,2)+"%)":""):"Not enough data"}`:"No recorded data";}
  function renderHistory(){const n=Number($("historyRange").value), filter=a=>historyFilter(a,n);const m=filter(marketHistory),p=filter(portfolioHistory);$("marketStatus").textContent="Source: Gold API live quotes observed on this device. No pre-launch historical feed. New observations use device-local dates; older dates are retained.";$("snapshotStatus").textContent=historyMessage||(session?"Account snapshots synchronize when signed in.":"Guest snapshots are stored on this device.");historyStats("marketStats",m,"price",money);chartHistory("marketChart",m,"price",money);historyStats("portfolioStats",p,"value",money);chartHistory("portfolioChart",p,"value",money);chartHistory("weightChart",p,"oz",v=>fmt(v,4)+" ozt");chartHistory("analyticsValueHistory",historyFilter(portfolioHistory,Number($("analyticsValueRange").querySelector('[aria-pressed="true"]').dataset.range)),"value",money);chartHistory("analyticsWeightHistory",historyFilter(portfolioHistory,Number($("analyticsWeightRange").querySelector('[aria-pressed="true"]').dataset.range)),"oz",v=>fmt(v,4)+" ozt");}
  async function recordHistory(){if(!freshQuote||!spot||!authResolved||busy||historyBusy||(session&&!cloudReady))return;const day=localDay(),row={day,price:spot,oz:totalOz(),value:totalOz()*spot};if(!Number.isFinite(row.value)||row.oz<0)return;const uid=session?.user.id||null;if(!uid){portfolioHistory=addObservation(portfolioHistory,row);historyMessage=saveGuestSnapshot()?"Guest snapshots saved on this device.":"Unable to save guest history.";renderHistory();return;}if(historyOwner!==uid)return;const previous=portfolioHistory.find(x=>x.day===day);if(previous&&previous.oz===row.oz&&previous.price===row.price)return;historyBusy=true;try{const {error}=await supabase.from("silver_stack_snapshots").upsert({user_id:uid,day,price:row.price,oz:row.oz},{onConflict:"user_id,day"});if(session?.user.id!==uid)return;if(error)throw error;portfolioHistory=addObservation(portfolioHistory,row);historyMessage="Account snapshot saved.";}catch(e){if(session?.user.id===uid)historyMessage="Snapshot unavailable; check database setup or connection.";}finally{historyBusy=false;renderHistory();}}
  async function loadHistory(uid){historyOwner=null;portfolioHistory=[];historyMessage="Loading account history…";renderHistory();try{let rows=[],offset=0;while(true){const {data,error}=await supabase.from("silver_stack_snapshots").select("day,price,oz").eq("user_id",uid).order("day").range(offset,offset+499);if(session?.user.id!==uid)return;if(error)throw error;rows.push(...data);if(data.length<500)break;offset+=500;}portfolioHistory=rows.map(x=>({day:x.day,price:Number(x.price),oz:Number(x.oz),value:Number(x.price)*Number(x.oz)}));historyOwner=uid;historyMessage="Account history synchronized.";renderHistory();recordHistory();}catch(e){if(session?.user.id===uid){historyMessage="Account history unavailable; check database setup.";renderHistory();}}}
  $("historyRange").onchange=renderHistory;
  for(const id of ['analyticsValueRange','analyticsWeightRange']){const group=$(id);group.addEventListener('click',e=>{const button=e.target.closest('button[data-range]');if(!button)return;group.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));renderHistory();});}

  if("serviceWorker" in navigator && location.protocol.startsWith("http"))navigator.serviceWorker.register("./sw.js", {updateViaCache:"none"}).then(reg=>reg.update()).catch(()=>{});
  if(config.supabaseUrl&&config.supabaseAnonKey&&!localStorage.getItem("silver-stack-cache-isolated-v2")){resetCollection();localStorage.setItem("silver-stack-cache-isolated-v2","1");}
  render();loadSpot().then(recordHistory);setInterval(()=>loadSpot().then(recordHistory),30000);initAuth();
})();