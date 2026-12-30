#!/usr/bin/env node
// Offline smoke and regression checks. Never requires ESPN credentials.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ROOT=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
const data=JSON.parse(fs.readFileSync(path.join(ROOT,'data/league.json'),'utf8'));
const definitions=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/metric_definitions.json'),'utf8'));
const acquisitionDna=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/acquisition_dna.json'),'utf8'));
const continuity=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/franchise_continuity.json'),'utf8'));
const espnMapping=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/team_id_map.json'),'utf8'));
const championshipHistory=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/championship_history.json'),'utf8'));
const historicalScores=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/historical_regular_season_scores.json'),'utf8'));
const playoffHistory=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/historical_playoff_brackets.json'),'utf8'));
const draftHistory=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/historical_draft_picks.json'),'utf8'));
const legacyDrafts=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/historical_legacy_draft_picks_2014_2017.json'),'utf8'));
const gradedDrafts=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/historical_draft_grades.json'),'utf8'));

function embedded(id){
 const begin='<script id="'+id+'" type="application/json">';
 const a=html.indexOf(begin),b=html.indexOf('</script>',a+begin.length);
 assert.ok(a>=0 && b>a,'Missing embedded '+id);
 return JSON.parse(html.slice(a+begin.length,b));
}
assert.deepStrictEqual(embedded('fantasydata'),data,'External JSON and embedded fallback must match');
assert.deepStrictEqual(embedded('metricdefs'),definitions,'HTML definitions must come from one canonical file');
assert.deepStrictEqual(embedded('acquisitiondna'),acquisitionDna,'Acquisition DNA must match approved canonical reference');
assert.equal(acquisitionDna.source_readiness.audit_status,'sampled_endpoints_only_not_qualified_for_source_mix');
assert.deepStrictEqual(definitions.acquisitionDna.sourceCategories,['draft','trade','waiver','free_agent','other','unknown']);
assert.equal(definitions.scoring.bandRelativePct,5,'Descriptive scoring bands use an explicit +/-5% league-relative cut');
assert.equal(definitions.scoring.sensitivityMinimumWeeks,7,'DNA leave-one-week-out gate must not run prematurely');
assert.ok(!html.includes("keeper:'Keeper'"),'Unsupported keeper UI category must be removed');
assert.equal(acquisitionDna.coverage.verified_source_starter_weeks,0,'Sampled source endpoints cannot be mistaken for verified acquisition events');
const historyEmbedded={
 league_id:championshipHistory.league_id,
 season_to_franchise:continuity.season_to_franchise,
 dashboard_to_espn:espnMapping.baseline_to_espn,
 champions:championshipHistory.champions,
 legacy_champions:championshipHistory.legacy_champions
};
assert.deepStrictEqual(embedded('championships'),historyEmbedded,'Embedded champion metadata must match the verified reference files');
assert.deepStrictEqual(embedded('historicalscores'),historicalScores,'Embedded historical scores must come from the sanctioned reference file');
const recordBook=embedded('recordbook');
const officialLegacy=JSON.parse(fs.readFileSync(path.join(ROOT,'reference/historical_legacy_official_standings_2014_2017.json'),'utf8'));
assert.deepStrictEqual(recordBook.standings,officialLegacy.seasons);
for(const year of [2014,2015,2016,2017]){
 const source=JSON.parse(fs.readFileSync(path.join(ROOT,'research/espn-791996-2014-2017','season_'+year+'.json'),'utf8'));
 const games=source.matchups.filter(m=>m.week<=14&&m.playoff_tier_type==='NONE').map(m=>({week:m.week,matchup_id:m.matchup_id,winner:m.winner,sides:m.sides.map(s=>({side:s.side,espn_team_id:s.espn_team_id,points:s.points}))}));
 assert.equal(games.length,70);
 assert.deepStrictEqual(recordBook.matchups[year],games);
}
assert.deepStrictEqual(embedded('historicalplayoffs'),playoffHistory,'Embedded playoffs must match the validated bracket reference');
assert.deepStrictEqual(embedded('historicaldrafts'),draftHistory,'Embedded drafts must match source-verified JSON');
assert.deepStrictEqual(embedded('legacydrafts'),legacyDrafts,'Embedded 2014-17 ESPN drafts must match source-verified JSON');
assert.deepStrictEqual(embedded('historicaldraftgrades'),gradedDrafts,'Published grading matches verified reference');
assert.equal(gradedDrafts.coverage.pick_count,820);

assert.equal(draftHistory.seasons.reduce((n,s)=>n+s.picks.length,0),980,'980 actual ESPN draft picks');
assert.equal(historicalScores.seasons.reduce((n,s)=>n+s.teams.reduce((n,t)=>n+t.scores.length,0),0),1260);
assert.deepStrictEqual(historicalScores.seasons.map(s=>s.year),[2014,2015,2016,2017,2021,2022,2023,2024,2025]);
assert.equal(legacyDrafts.seasons.reduce((n,s)=>n+s.picks.length,0),680);
assert.equal(legacyDrafts.seasons.reduce((n,s)=>n+s.picks.filter(p=>p.player_name&&p.position).length,0),680);
assert.deepStrictEqual(championshipHistory.champions.map(x=>[x.season,x.espn_team_id,x.franchise_id]),[
 [2021,3,'franchise-07'],[2022,5,'franchise-03'],[2023,7,'franchise-07'],[2024,10,'franchise-10'],[2025,1,'franchise-01']
]);
assert.equal(data.teams.length,10);
assert.ok(Number.isInteger(data.completedThrough) && data.completedThrough>=4,'At least four approved, completed weeks');
assert.equal(data.rosterAnalysis.throughWeek,data.completedThrough,'Lineup coverage must match approved scoring coverage');
assert.equal(data.rosterAnalysis.weeks.length,data.completedThrough,'Every completed week requires finalized lineup coverage');
assert.deepStrictEqual(data.rosterAnalysis.weeks.map(w=>w.week),Array.from({length:data.completedThrough},(_,i)=>i+1));
const possible=definitions.lineup.weightedPossible;
for(const w of data.rosterAnalysis.weeks){
 assert.equal(w.teams.length,10,'10 finalized rosters per week');
 for(const x of w.teams){
  assert.ok(x.weightedHits<=x.weightedMax && x.weightedMax<=possible);
  assert.ok(Math.abs((x.weightedMax-x.weightedHits)-(x.missedWeighted+x.reassignmentWeighted))<.001);
  assert.equal(x.slots.length,9);
 }
}
const mean=a=>a.reduce((n,v)=>n+v,0)/a.length;
function category(t,n=data.completedThrough){
 const scores=t.weeks.slice(0,n).map(w=>w.pf),av=mean(scores);
 const sd=Math.sqrt(mean(scores.map(x=>(x-av)**2)));
 const league=mean(data.teams.map(z=>mean(z.weeks.slice(0,n).map(w=>w.pf))));
 return definitions.scoring.quadrants[(av>=league?1:0)+(sd/av>definitions.scoring.quadrantCvBoundary?0:2)];
}
for(const t of data.teams){
 const historical=data.dnaHistory.at(-1).teams.find(x=>x.id===t.id);
 assert.equal(historical.category,category(t),'HTML and approved history quadrant must match for '+t.name);
}
assert.equal(category(data.teams.find(t=>t.id===4),4),'Steady, lower-output','Original Week 4 DNA must remain stable');
assert.equal(category(data.teams.find(t=>t.id===5),4),'Steady, lower-output','Original Week 4 DNA must remain stable');
const haily=data.teams.find(t=>t.id===7),cats=data.teams.find(t=>t.id===6);
assert.ok(haily.weeks[3].weekLuck>cats.weeks[3].weekLuck);
const originalFourWeekLuck=t=>t.weeks.slice(0,4).reduce((n,w)=>n+w.weekLuck,0);
assert.ok(originalFourWeekLuck(cats)>originalFourWeekLuck(haily),'Original Week 4 weekly talking point and cumulative schedule luck use different windows');
assert.ok(!html.includes('function badBeatReport(){'),'Premature Bad Beats section should be removed');
assert.ok(!html.includes('function leagueOverview(){'),'Overview must not start with league-only KPIs');
assert.ok(!html.includes('function oldPerf(){'),'Unverified projection section should be removed');
assert.ok(html.includes('const RANK_COLORS=METRICS.rankColors;'));
// Exercise actual page rendering with a minimal document, without browser deps or network.
const elements=new Map(),events={};
function node(id){
 if(!elements.has(id))elements.set(id,{
  id,innerHTML:'',textContent:'',value:'',title:'',listeners:{},style:{},
  classList:{toggle(){}},
  addEventListener(name,handler){this.listeners[name]=handler},
  setAttribute(name,value){this[name]=String(value)}
 });
 return elements.get(id);
}
const doc={
 getElementById(id){const el=node(id);if(id==='fantasydata')el.textContent=JSON.stringify(data);if(id==='metricdefs')el.textContent=JSON.stringify(definitions);if(id==='acquisitiondna')el.textContent=JSON.stringify(acquisitionDna);if(id==='championships')el.textContent=JSON.stringify(historyEmbedded);if(id==='historicalscores')el.textContent=JSON.stringify(historicalScores);if(id==='recordbook')el.textContent=JSON.stringify(recordBook);if(id==='historicalplayoffs')el.textContent=JSON.stringify(playoffHistory);if(id==='historicaldrafts')el.textContent=JSON.stringify(draftHistory);if(id==='legacydrafts')el.textContent=JSON.stringify(legacyDrafts);if(id==='historicaldraftgrades')el.textContent=JSON.stringify(gradedDrafts);return el;},querySelectorAll:()=>[],
 addEventListener(name,handler){events[name]=handler}
};
const fetch=async()=>({ok:true,json:async()=>data});
const script=html.match(/<script>\s*([\s\S]*?)<\/script>/);
assert.ok(script,'Dashboard JavaScript missing');
const instrumented=script[1].replace(/\}\)\(\);\s*$/,'globalThis.__championshipTest={franchiseFor,championshipYears,teamName,raceModel,allTimeFranchiseRows,postseasonRecord,playoffScoutingStats,playoffPairStats,playoffRosterStats,currentPostseason2026};})();');
assert.notEqual(instrumented,script[1],'Champion renderer test hook could not be installed');
const sandbox={document:doc,window:{scrollTo(){}},fetch,console};
vm.runInNewContext(instrumented,sandbox,{timeout:5000});
const names=sandbox.__championshipTest;

const raceConfig=definitions.allPlayRace;
assert.equal(raceConfig.regularSeasonWeeks,14);
assert.equal(raceConfig.minimumWeeks,6);
assert.equal(raceConfig.scenarioMaximumRemaining,4);
const race=names.raceModel(data,raceConfig);
if(data.completedThrough>=raceConfig.minimumWeeks&&data.completedThrough<=raceConfig.regularSeasonWeeks){
 assert.equal(race.rows.length,10);
 assert.equal(race.left,raceConfig.regularSeasonWeeks-data.completedThrough);
 for(const r of race.rows){
  const t=data.teams.find(t=>t.id===r.id);
  assert.equal(r.ap,Math.round(t.winsAllPlay*2)/2,'Race AP must equal verified standings');
  assert.equal(r.history.length,data.completedThrough+1);
  assert.equal(r.history.at(-1),r.ap);
  assert.ok(r.projected>=r.ap-1e-8&&r.projected<=r.max+1e-8);
  assert.ok(Math.abs(r.rankProb.reduce((a,b)=>a+b,0)-1)<1e-8);
  assert.ok(r.best<=r.worst);
  if(r.best>1)assert.equal(r.first,0,'Mathematical elimination overrides simulation');
 }
 assert.ok(Math.abs(race.rows.reduce((a,b)=>a+b.first,0)-1)<1e-8);
 assert.ok(Math.abs(race.rows.reduce((a,b)=>a+b.top3,0)-3)<1e-8);
 assert.ok(Math.abs(race.rows.reduce((a,b)=>a+b.projected,0)-45*raceConfig.regularSeasonWeeks)<1e-7,'Every future week contributes exactly 45 league comparison wins');
 assert.deepStrictEqual(race,names.raceModel(data,raceConfig),'Seeded results must be reproducible');
}
const synthetic=(done,score)=>({completedThrough:done,teams:Array.from({length:10},(_,i)=>({id:i+1,wins:0,weeks:Array.from({length:done},(_,w)=>({week:w+1,pf:score(i,w)}))}))});
const cfg={...raceConfig,simulationRuns:50};
assert.equal(names.raceModel(synthetic(5,()=>100),cfg),null,'Early season must not forecast');
const tied=names.raceModel(synthetic(13,()=>100),cfg);
for(const r of tied.rows){assert.equal(r.ap,58.5);assert.equal(r.projected,63);assert.ok(Math.abs(r.first-.1)<1e-8);assert.ok(Math.abs(r.top3-.3)<1e-8);assert.equal(r.status,'In contention');}
const runaway=names.raceModel(synthetic(13,i=>200-i*10),cfg);
assert.equal(runaway.rows[0].status,'Clinched outright');
assert.equal(runaway.rows[0].first,1);
assert.equal(runaway.rows[1].status,'Out of first');
const finale=names.raceModel(synthetic(14,()=>100),cfg);
assert.equal(finale.left,0);
assert.equal(finale.rows[0].status,'Final leader');
assert.equal(finale.rows[0].first,1);
assert.equal(finale.rows[1].first,0);
assert.equal(finale.rows[0].projected,finale.rows[0].ap);
assert.deepStrictEqual(names.raceModel(synthetic(15,(i,w)=>w===14?i*1000:100),cfg),finale,'Postseason scores cannot enter the final regular-season recap');

assert.deepStrictEqual(championshipHistory.legacy_champions.map(x=>[x.season,x.espn_team_id,x.source_league_id]),[[2014,8,791996],[2015,2,791996],[2016,9,791996],[2017,3,791996]]);
for(const [year,tid,alias] of [[2014,8,"Sleazy Veasey's Teenie Peenie"],[2016,9,"Jaqiuzz so much I Philip Rivers"],[2017,3,"The Bear Jew"]]){
 assert.ok(names.teamName({espn_team_id:tid,name:alias},year).includes('League champion: '+year),'Old-era winning alias gets trophy only in the winning season');
 assert.ok(!names.teamName({espn_team_id:tid,name:alias},2015).includes('champion-trophy'),'Old-era team IDs do not inherit trophies in disputed 2015');
}
assert.ok(names.teamName({espn_team_id:2,name:'The General\'s "Dorm Room"'},2015).includes('League champion: 2015'),'2015 ESPN recorded-final winner receives historical trophy');
assert.ok(!names.teamName({espn_team_id:8,name:'Cuckleberry Finn'},2017).includes('champion-trophy'),'Runner-up must not receive trophy');
assert.ok(names.teamName({id:3,name:'Israeli Nutonyaboob'},2026).includes('2014'),'Confirmed current franchise inherits 2014 trophy');
assert.ok(names.teamName({id:4,name:'Golden Ponies'},2026).includes('2016'),'Confirmed Golden Ponies inherit 2016 trophy');
assert.ok(names.teamName({id:1,name:'Aubreys 3rd Leg'},2026).includes('2017'),'Confirmed winning franchise inherits 2017 trophy');
assert.ok(names.teamName({id:8,name:"General's Dorm Room"},2026).includes('2015, 2025'),'General now inherits confirmed 2015 and 2025 championship titles');
assert.ok(names.teamName({espn_team_id:3,name:'Lord Farquaad'},2021).includes('League champion: 2021'),'2021 winner has the season trophy');
assert.ok(names.teamName({espn_team_id:5,name:'Quatro Padres'},2022).includes('League champion: 2022'),'2022 winner has the season trophy');
assert.ok(names.teamName({id:7,name:'Project Haily Mary'},2026).includes('2021, 2023'),'Current 2026 franchise owns both 2021 and 2023 titles');
assert.ok(names.teamName({id:5,name:'Quattro Padres'},2026).includes('League champion: 2022'),'Current Padres retain verified 2022 title');
assert.ok(names.teamName({espn_team_id:7,name:'The Load Warriors'},2023).includes('League champion: 2023'),'Historic 2023 winning alias gets trophy');
assert.ok(names.teamName({espn_team_id:10,name:'Mike Oxlong'},2024).includes('League champion: 2024'),'Historic 2024 winning alias gets trophy');
assert.ok(names.teamName({espn_team_id:1,name:"General's Dorm Room"},2025).includes('League champion: 2025'),'Historic 2025 winning alias gets trophy');
assert.ok(!names.teamName({espn_team_id:6,name:'Team Figueroa'},2023).includes('champion-trophy'),'Legacy slot 6 never inherits current franchise record');
assert.ok(!names.teamName({espn_team_id:3,name:'Quattro Padres'},2025).includes('champion-trophy'),'No unverified Quattro title');
assert.ok(!names.teamName({espn_team_id:7,name:'The Load Warriors'},2022).includes('champion-trophy'),'Older historical years must never inherit titles from future seasons');
async function main(){
 for(let i=0;i<8;i++)await Promise.resolve();
 let view=node('view').innerHTML;
 const click=(selector,dataset)=>events.click({target:{closest(q){return q===selector?{dataset}:null;}}});
 const tab=name=>{click('[data-tab]',{tab:name});return node('view').innerHTML;};
 const sub=(kind,value)=>{click('[data-'+kind+'-view]',{[kind+'View']:value});return node('view').innerHTML;};
 assert.deepStrictEqual((html.match(/class="navbtn[^"]*" data-tab="[^"]+"/g)||[]).map(x=>x.match(/data-tab="([^"]+)"/)[1]),['overview','teams','playoffs','history']);
 assert.equal((node('mobileNav').innerHTML.match(/<option value=/g)||[]).length,4,'Mobile navigation has four destinations');
 assert.ok(html.includes('id="weekStatus"')&&!html.includes('id="sourceStatus"')&&!html.includes('id="sideStatus"')&&!html.includes('id="footerStatus"'),'Only one persistent data-status indicator remains');
 assert.equal(node('weekStatus').textContent,`2026 · Finalized through Week ${data.completedThrough}`,'Data-status indicator is based on approved completed weeks');
 assert.ok(view.includes('<h2>League Performance</h2>')&&view.includes('Schedule luck · extra wins'),'Overview presents performance rankings and independent schedule luck');
 assert.equal(node('pageTitle').textContent,'League Performance','Page title matches the new performance purpose');
 assert.ok(view.includes('League avg PF')&&view.includes('League form'),'League strength and trend context retained');
 assert.ok(view.includes('power-desktop')&&view.includes('power-table')&&view.includes('power-mobile-item'));
 assert.equal((view.match(/<tr class="[^"]*" data-select="/g)||[]).length,10);
 assert.ok(view.includes('All-Play')&&view.includes('Extra wins')&&view.includes('Form'));
 assert.ok(!view.includes('What if opponents changed?')&&!view.includes('Alternative completed schedules, not future forecasts.'),'PR #43 intentionally removes the Overview What-if disclosure');
 assert.ok(view.includes('How the numbers work'),'Definitions retained in disclosure');
 assert.ok(view.includes('Race to the Finish · All-Play'),'Overview includes the race module without a fourth nav destination');
 if(data.completedThrough>=definitions.allPlayRace.minimumWeeks&&data.completedThrough<=definitions.allPlayRace.regularSeasonWeeks){
  assert.ok(view.indexOf('League Performance</h2>')<view.indexOf('id="all-play-race"')&&view.indexOf('id="all-play-race"')<view.indexOf('Schedule luck · extra wins'));
  assert.equal((view.match(/class="race-team"/g)||[]).length,10);
  assert.ok(view.includes('independent of ESPN playoff seeding'));
  if(race.left){assert.ok(view.includes('Illustrative')&&view.includes('dashed mean projection')&&view.includes('Exact AP/PF ties share rank probability'));}
  else assert.ok(view.includes('Regular season complete')&&!view.includes('dashed mean projection'));
 }

 assert.ok(view.includes('Positive = favorable schedule · Negative = tougher draw'),'Short luck legend replaces repeated formula');
 assert.ok(!view.includes('PF ranks teams by points scored, not predicted strength.')&&!view.includes('All-play compares each score against all nine teams'),'Remove repeated standings methodology footer');
 assert.ok(view.includes('Ranked by All-Play wins · PF breaks ties'),'All-Play is the initial ranking');
  assert.ok(view.includes('official ESPN playoff rules are unchanged'),'Performance ranking does not purport to be official seeding');
  const orderFromHtml=markup=>[...markup.matchAll(/<tr class="[^"]*" data-select="(\d+)" tabindex="0"/g)].map(x=>Number(x[1]));
  const allWins=t=>Math.round(t.winsAllPlay*2)/2;
  const expectedAll=[...data.teams].sort((a,b)=>allWins(b)-allWins(a)||b.pf-a.pf||b.wins-a.wins||a.id-b.id).map(t=>t.id);
  const expectedPF=[...data.teams].sort((a,b)=>b.pf-a.pf||b.wins-a.wins||a.id-b.id).map(t=>t.id);
  const expectedWL=[...data.teams].sort((a,b)=>b.wins-a.wins||b.pf-a.pf||a.id-b.id).map(t=>t.id);
  assert.deepStrictEqual(orderFromHtml(view),expectedAll,'All-Play default uses weekly opponent comparisons, not rounded expected wins');
  assert.equal(view.match(/data-performance-view="all" aria-pressed="true"/g)?.length,1,'Only All-Play is active initially');
  assert.ok(view.includes('data-expand-standing="'+expectedAll[0]+'"'),'Mobile ranking uses the same first-place franchise');
  const leader=data.teams.find(t=>t.id===expectedAll[0]),leaderWins=allWins(leader),apFormat=n=>Number.isInteger(n)?String(n):n.toFixed(1);
  assert.ok(view.includes('All-Play</small><strong>'+apFormat(leaderWins)+'–'+apFormat(9*data.completedThrough-leaderWins)+'</strong>'),'Mobile primary statistic tracks the actual approved All-Play record');
  assert.ok(view.includes('aria-sort="descending">All-Play'),'Primary sorted desktop column is declared accessibly');
  const originalResults=data.teams.map(t=>[t.id,t.wins,t.losses,t.pf,t.winsAllPlay,t.luck]);
  click('[data-performance-view]',{performanceView:'pf'});view=node('view').innerHTML;
  assert.deepStrictEqual(orderFromHtml(view),expectedPF,'PF view sorts by finalized points');
  assert.ok(view.includes('Ranked by total finalized points scored')&&view.includes('aria-sort="descending">PF'));
  assert.ok(view.includes('data-performance-view="pf" aria-pressed="true"'),'PF mode is selected');
  click('[data-performance-view]',{performanceView:'wl'});view=node('view').innerHTML;
  assert.deepStrictEqual(orderFromHtml(view),expectedWL,'Actual W-L display sorts by matchup wins with PF display ties');
  assert.ok(view.includes('not ESPN seeding')&&view.includes('aria-sort="descending">Actual W–L'),'Actual record mode discloses its independent display tiebreak');
  assert.ok(view.includes('data-performance-view="wl" aria-pressed="true"'),'Actual W-L mode is selected');
  click('[data-performance-view]',{performanceView:'invalid'});view=node('view').innerHTML;
  assert.deepStrictEqual(orderFromHtml(view),expectedWL,'Unknown mode cannot change ranking state');
  click('[data-performance-view]',{performanceView:'all'});view=node('view').innerHTML;
  assert.deepStrictEqual(orderFromHtml(view),expectedAll,'User can restore All-Play ranking');
  assert.deepStrictEqual(data.teams.map(t=>[t.id,t.wins,t.losses,t.pf,t.winsAllPlay,t.luck]),originalResults,'Switching views does not alter official records or computed stats');
  assert.equal(view.match(/data-performance-view="[^"]+" aria-pressed=/g)?.length,3,'Exactly three ranking controls');

 const topicNames=['Results & Schedule Luck','Scoring & Team DNA','Lineup Quality','Historical Franchise DNA','Data & Reliability'];
 assert.equal((view.match(/<details class="method-topic">/g)||[]).length,5,'Exactly five concise methodology topics appear inside Overview');
 assert.equal((view.match(/<div class="method-item">/g)||[]).length,19,'All 19 metric explanations, including Acquisition DNA and All-Play Race, remain accessible');
 assert.ok(view.includes('<h4>Race to the Finish</h4>'),'Forecast method is accessible in the calculation guide');
 for(const topic of topicNames)assert.ok(view.includes('<summary><strong>'+topic+'</strong>'),'Missing calculation topic: '+topic);
 assert.ok(!view.includes('<details class="method-topic" open'),'All methodology topics start collapsed');
 for(const phrase of ['What it measures','How we calculate it','How to read it'])assert.ok(view.includes(phrase),'Each metric uses approachable explanatory language');
 assert.ok(view.includes('Actual wins − all-play expected wins'),'Extra wins is plainly explained');
 assert.ok(view.includes('above 20% CV'),'DNA CV cutoff is derived from the shared definitions');
 assert.ok(view.includes('short-window scoring snapshot')&&view.includes('Descriptive scoring bands'),'Methodology clarifies recent DNA and non-ranking scoring cohorts');
 assert.ok(html.includes('Ties are not resolved using ESPN playoff tiebreakers.')&&!html.includes('finished #${t.divrank}'),'What If uses a current wins-only place, not a premature official finish');
 assert.ok(!view.includes('${m.')&&!view.includes('${fmt('),'No unresolved template expressions may appear in rendered definitions');
 assert.ok(view.includes('From Week 6'),'Momentum calculation uses the canonical full-window switch');
 assert.ok(view.includes('Weighted qualifying points ÷ 8'),'Starter-Worthy Rate uses canonical eight weighted slots');
 assert.ok(view.includes('at least 3 independent weekly pregame captures'),'Pregame verification gate is preserved');
 assert.ok(view.includes('Latest completed season: 50%; previous: 30%; third: 20%'),'Historical DNA weights match the canonical definition');
 assert.ok(view.includes('2023 ESPN slot 6 belongs to a different owner'),'Historical continuity boundary stays clear');
 assert.ok(view.includes('unavailable—not a zero score'),'Missing measurements are not zero-filled');
 assert.ok(!view.includes('class="method-details"'),'Old nested technical prose is replaced, not duplicated');
 assert.ok(!view.includes('\\n <h3>Pregame projections'),'Literal escaped newline is not rendered in the method section');

 assert.ok(!view.includes('selhero refinedhero')&&!view.includes('roster-action'),'Remove duplicate selected-team hero/roster from Overview');
 assert.ok(!view.includes('overview-kpis'),'Remove redundant overview KPI group');
 assert.ok(!view.includes('Avg extra wins'),'Do not create a meaningless zero-sum headline');
 for(const [name,year] of [['The Domestic House Cats','2024'],['Project Haily Mary','2021, 2023'],["General&#39;s Dorm Room",'2015, 2025']]){
  assert.ok(view.includes(name+'<span class="champion-trophy"'),'Standings must mark '+name);
  assert.ok(view.includes('League champion: '+year),'Championship year available '+year);
 }
 assert.ok(view.includes('Quattro Padres<span class="champion-trophy"'),'Verified 2022 champion must receive current trophy');
 assert.equal((node('teamSelect').innerHTML.match(/🏆/g)||[]).length,7,'Global team selector displays seven title-owning franchises');
 click('[data-expand-standing]',{expandStanding:'6'});
 view=node('view').innerHTML;
 assert.ok(view.includes('standing-detail-6')&&view.includes('View The Domestic House Cats'),'Mobile expansion retained');
 click('[data-expand-standing]',{expandStanding:'6'});
 assert.ok(!node('view').innerHTML.includes('id="standing-detail-6"'),'Expanded rows collapse');
 click('[data-select]',{select:'6'});
 view=node('view').innerHTML;
 assert.equal(node('pageTitle').textContent,'Teams','Overview team selection opens Teams');
 assert.ok(view.includes('tc-report')&&view.includes('The Domestic House Cats')&&view.includes(`${cats.wins}–${cats.losses}`),'Team report immediately visible');
 assert.ok(view.includes('League champion: 2024'),'Trophy follows current franchise');
 assert.equal((view.match(/class="tc-stat"/g)||[]).length,4,'Card presents four secondary benchmarks');
 assert.ok(view.includes('TEAM DNA')&&view.includes('EXTRA WINS')&&view.includes('STARTER-WORTHY'));
 assert.ok(view.includes('ALL-PLAY')&&view.includes('AVG PF / WEEK')&&view.includes('RECENT FORM')&&view.includes('CEILING CAPTURED'));
 assert.ok(!view.includes("BENCH MISS")&&!view.includes("UNAVOIDABLE"),'Move bench and unavoidable detail to Lineup subview');
 assert.ok(view.includes('SCORING')&&view.includes('LINEUP SWR')&&view.includes('CUMUL. LUCK'),'Preserve all three mini-trends');
 assert.ok(!view.includes('Screenshot the dark report card')&&!view.includes('tc-outside-note'),'Report Card no longer adds screenshot instructions');
 assert.ok(view.includes('LINEUP DETAILS: TEAMS → LINEUP'),'Useful action/context remains on the report card');
 node('teamSelect').listeners.change({target:{value:'3'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('Israeli Nutonyaboob'));
 click('[data-card-step]',{cardStep:'1'});
 const pfOrder=[...data.teams].sort((a,b)=>b.pf-a.pf||b.wins-a.wins),previousRank=pfOrder.findIndex(t=>t.id===3);
assert.ok(previousRank>=0 && pfOrder[previousRank+1] && node('teamSelect').value===String(pfOrder[previousRank+1].id),'Report-card stepping follows current points-scored order');
 node('teamSelect').listeners.change({target:{value:'3'}});
 view=sub('team','dna');
 assert.ok(view.includes('The Scoring Personality Map'),'Keep Scoring Personality Map after concise summary');
 assert.ok(view.includes('<details class="deep-dive score-bands">')&&view.includes('Compare scoring bands · PF/week'),'Scoring bands remain optional and collapsed');
 assert.equal((view.match(/class="score-band-row"/g)||[]).length,3,'All three descriptive scoring bands are present');
 const bandIds=[...view.matchAll(/data-scoring-band-team="(\d+)"/g)].map(m=>Number(m[1]));
 assert.deepStrictEqual(bandIds.slice().sort((a,b)=>a-b),data.teams.map(t=>t.id).sort((a,b)=>a-b),'Every team is assigned to exactly one scoring band');
 for(const [label,sign] of [['Above league pace',1],['Near league pace',0],['Below league pace',-1]]){
  const margin=definitions.scoring.bandRelativePct/100,leagueMean=mean(data.teams.map(t=>t.pf/data.completedThrough));
  const count=data.teams.filter(t=>sign===1?t.pf/data.completedThrough>leagueMean*(1+margin):sign===-1?t.pf/data.completedThrough<leagueMean*(1-margin):t.pf/data.completedThrough>=leagueMean*(1-margin)&&t.pf/data.completedThrough<=leagueMean*(1+margin)).length;
  assert.ok(view.includes('<strong>'+label+'</strong><span>'+count+' '+(count===1?'team':'teams')+'</span>'),'Band membership is derived from the same canonical league-average threshold');
 }
 assert.ok(view.includes('Recent 4-week snapshot')&&view.includes('not a verified permanent change in team identity'),'Four-week category is visibly labelled as short-window hindsight');

 const identityStart=view.indexOf('<section class="identity-strip"'),identityEnd=view.indexOf('</section>',identityStart);
 assert.ok(identityStart>=0&&identityEnd>identityStart,'One unified identity card');
 const identity=view.slice(identityStart,identityEnd);
 const collapsed=identity.split('<details class="deep-dive identity-details">')[0];
 assert.equal((collapsed.match(/class="identity-era"/g)||[]).length,2,'Exactly two compact identity columns');
 assert.ok(collapsed.includes('CURRENTLY · 2026')&&collapsed.includes('HISTORICALLY · 2023, 2024, 2025'),'Current versus history is immediately visible');
 const selectedScores=data.teams.find(t=>t.id===3).weeks.map(w=>w.pf),selectedMean=mean(selectedScores);
 const selectedCv=100*Math.sqrt(mean(selectedScores.map(x=>(x-selectedMean)**2)))/selectedMean;
 const currentTeam=data.teams.find(t=>t.id===3),seasonCategory=category(currentTeam);
 const flipCount=Array.from({length:data.completedThrough},(_,skip)=>skip).filter(skip=>{
  const scores=currentTeam.weeks.filter((_,i)=>i!==skip).map(w=>w.pf),avg=mean(scores);
  const league=mean(data.teams.flatMap(t=>t.weeks.filter((_,i)=>i!==skip).map(w=>w.pf)));
  const cv=Math.sqrt(mean(scores.map(x=>(x-avg)**2)))/avg;
  return definitions.scoring.quadrants[(avg>=league?1:0)+(cv>definitions.scoring.quadrantCvBoundary?0:2)]!==seasonCategory;
 }).length;
 if(data.completedThrough>=definitions.scoring.sensitivityMinimumWeeks&&flipCount){
  assert.ok(collapsed.includes('Removing '+flipCount+' of '+data.completedThrough+' individual completed weeks'),'Borderline classification is independently verified and visible');
 }else{
  assert.ok(!collapsed.includes('dna-boundary-note'),'Stable or premature classifications are not falsely flagged');
 }

 const selectedCategory=category(data.teams.find(t=>t.id===3)),historicalCategory='Steady, lower-output';
 assert.ok(collapsed.includes(selectedCategory)&&collapsed.includes(historicalCategory),'Current scoring identity must use all approved weeks alongside verified historical identity');
 assert.ok(collapsed.includes('PF/wk')&&collapsed.includes(selectedCv.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+'% CV'),'Concise current scoring details track all approved scores');
 assert.ok(collapsed.includes(selectedCategory===historicalCategory?'Matches its recency-weighted franchise tendency.':'Differs from its recency-weighted franchise tendency.'),'Comparison must follow actual current classification');
 const span=selectedScores.length>=definitions.momentum.fullWindowMinimumWeeks?definitions.momentum.window:definitions.momentum.earlyWindow;
 const swing=mean(selectedScores.slice(-span))-mean(selectedScores.slice(-2*span,-span));
 const swingPct=100*swing/Math.max(1,selectedMean);
 const form=swingPct>=definitions.momentum.heatingPct?'Heating up':swingPct<=definitions.momentum.coolingPct?'Cooling off':'Mostly flat';
 assert.ok(collapsed.includes(form+' · '+(swing>0?'+':'')+swing.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+' PF/wk'),'Momentum badge must use current approved scores');
 assert.ok(!collapsed.includes('Typical scoring strength')&&!collapsed.includes('Historical consistency'),'Advanced metrics are not in initial visible summary');
 assert.ok(identity.includes('<details class="deep-dive identity-details"><summary>Historical metrics & season-by-season details</summary>'),'One collapsed advanced details section');
 assert.ok(!identity.includes('<details class="deep-dive identity-details" open'),'Historical details start collapsed');
 assert.ok(identity.includes('Typical scoring strength')&&identity.includes('Typical weekly volatility')&&identity.includes('Historical consistency'),'Keep all advanced metrics available');
 assert.ok(identity.includes('Season-by-season fingerprint')&&identity.includes('Rolling weights: 2025 50.0% · 2024 30.0% · 2023 20.0%'),'Keep yearly source breakdown');
 assert.equal((view.match(/<section class="identity-strip"/g)||[]).length,1,'No repeated hero/historical card');
 assert.ok(view.indexOf('The Scoring Personality Map')>identityEnd,'Scoring map follows concise identity card');
 assert.ok(!view.includes("class='card histdna'"),'No redundant standalone historical card');

 assert.equal((view.match(/<tspan dx="3" font-size="11">🏆<\/tspan>/g)||[]).length,7,'Map marks seven title-owning franchises');
 assert.ok(view.includes('Historical metrics & season-by-season details'),'Historical methods progressively disclosed');
 assert.ok(view.includes('Dashed splits:')&&view.includes('% CV.'),'Keep actual scoring-map split legend');
 assert.ok(!view.includes('Labels may use leader lines'),'Remove redundant visual mechanics from map footer');
 assert.ok(view.includes('CURRENTLY · 2026')&&view.includes('Recent scoring trend'),'Current-season detail accessible');
 assert.ok(!view.includes('lineup-quality'),'Lineup no longer dominates DNA view');
 node('teamSelect').listeners.change({target:{value:'8'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('+8.5%')&&view.includes('15.1%'),'GDR historical scoring and volatility retained');
 node('teamSelect').listeners.change({target:{value:'10'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2025 50.0% · 2024 30.0% · 2022 20.0%')&&!view.includes('Team Figueroa'),'Returning franchise uses its own 2022 results but excludes the 2023 owner');
 view=sub('team','lineup');
 assert.ok(view.includes('lineup-quality')&&view.includes('Roster ceiling')&&view.includes('Weekly lineup quality'),'Deep lineup analysis kept');
 assert.ok(view.includes('Bench upgrades:')&&view.includes('Weekly opponent scores'),'Original lineup/box-score evidence stays available');
 assert.ok(view.includes('Finalized hindsight, not pregame predictions.')&&view.includes(`Week ${data.completedThrough} cutoff:`),'Retain crucial hindsight caveat and actual final-week cutoff');
 view=tab('history');
 assert.ok(view.includes('2026 Season Records')&&view.includes('ESPN team ID')&&view.includes('1,865.00'));
 view=sub('history','scores');
 assert.ok(view.includes('2026 Weekly Scores')&&view.includes(data.completedThrough*10+' finalized team-week scores'));
 events.change({target:{id:'recordYear',value:'2014'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2014 Weekly Scores')&&view.includes('1,662.00'));
 view=sub('history','records');
 assert.ok(view.includes('1,701.00')&&view.includes('2014 Season Records'));
 view=sub('history','games');
 assert.ok(view.includes('70 verified games')&&view.includes('Recorded winner'));
 events.change({target:{id:'recordYear',value:'2021'}});
 assert.ok(node('view').innerHTML.includes('Opponent pairings for this season are not in the verified archive'));
 events.change({target:{id:'recordYear',value:'2019'}});
 assert.ok(node('view').innerHTML.includes('No verified records recovered for 2019'));
 events.change({target:{id:'recordYear',value:'2026'}});
 assert.ok(node('view').innerHTML.includes((data.completedThrough*5)+' verified games'));
 view=sub('history','yearbook');
 assert.ok(view.includes('2025 Yearbook')&&view.includes('Regular-season scoring order'),'Yearbook built from actual completed scoring');
 assert.ok(!view.includes('This yearbook uses finalized regular-season scoring data.'),'Do not repeat yearbook methodology');
 assert.ok(view.includes('Rebuilt Golden Ponies'),'2025 scoring leader visible');
 assert.ok(view.includes('General&#39;s Dorm Room')&&view.includes('League champion: 2025'));
 assert.ok(view.includes('PF-ranked, not official W–L standings.'),'Do not mislabel PF ranking');
 assert.equal((view.split('<tbody>')[1].split('</tbody>')[0].match(/<tr>/g)||[]).length,10,'Yearbook ranks exactly ten verified teams');

 events.change({target:{id:'historyYear',value:'2014'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2014 Yearbook')&&view.includes('Lucille&#39;s Baby Daddy')&&view.includes('Sleazy Veasey'),'2014 archived yearbook and final are visible');
 events.change({target:{id:'historyYear',value:'2015'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2015 Yearbook')&&view.includes('Confirmed champion')&&view.includes('semifinal advancement discrepancy is retained')&&view.includes('League champion: 2015'),'2015 Yearbook credits ESPN final winner while preserving source discrepancy');
 events.change({target:{id:'historyYear',value:'2017'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2017 Yearbook')&&view.includes('The Bear Jew'),'2017 yearbook available');
 events.change({target:{id:'historyYear',value:'2025'}});
 view=node('view').innerHTML;
 events.change({target:{id:'historyYear',value:'2023'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2023 Yearbook')&&view.includes('Team Figueroa'),'Legacy franchise remains in league yearbook');
 events.change({target:{id:'historyYear',value:'2022'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2022 Yearbook')&&view.includes('Puss in Boots'),'Archived 2022 historical names and yearbook are available');
 assert.ok(view.includes('one starting punter (P)')&&view.includes('Lineup Quality is not available'),'Punter-era scoring is disclosed without unsupported lineup quality');
 assert.ok(view.includes('Quatro Padres')&&view.includes('League champion: 2022'),'2022 Yearbook confirms Quatro Padres championship');
 events.change({target:{id:'historyYear',value:'2021'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2021 Yearbook')&&view.includes('Fully Staffed Young Hoes'),'Archived 2021 historical teams are available');
 assert.ok(view.includes('Lord Farquaad')&&view.includes('League champion: 2021'),'2021 Yearbook confirms Lord Farquaad championship');
 events.change({target:{id:'historyYear',value:'2023'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('The Load Warriors')&&view.includes('League champion: 2023'),'Historical champion alias receives trophy');
 view=sub('history','titles');
 assert.ok(view.includes('Championship Archive'));
 assert.ok(view.includes('2014 champion')&&view.includes('2015 champion')&&view.includes('2016 champion')&&view.includes('2017 champion'),'Unified archive lists all four old-era title winners');
 assert.ok(view.includes('League champion: 2014')&&view.includes('League champion: 2015')&&view.includes('League champion: 2016')&&view.includes('League champion: 2017'),'All four old-era winner cards use trophy markers');
 assert.ok(view.includes('Nine championship-game winners across recovered years')&&!view.includes('Titles were reconstructed from ESPN postseason matchup progression'),'Verified title coverage without verbose footer');
 for(const [name,year] of [['Lord Farquaad',2021],['Quatro Padres',2022],['The Load Warriors',2023],['Mike Oxlong',2024],["General&#39;s Dorm Room",2025]]){
  assert.ok(view.includes(name)&&view.includes(year+' champion'),'Every verified title preserved');
 }
 assert.ok(view.includes('Quattro Padres'),'The current Padres franchise is identified for its historical title');
 assert.ok(view.includes('2025 Playoff bracket')&&view.includes('Comepig')&&view.includes('seed 7'),'2025 bracket and seeding caveat appear');
 let playoffView=tab('playoffs');
 assert.ok(playoffView.includes('2026 Playoff Center')&&playoffView.includes('Consolation ladder')&&!playoffView.includes('Choose franchise')&&playoffView.includes('142.08')&&playoffView.includes('115.26'));
 assert.ok(playoffView.includes('Matchup charts')&&playoffView.includes('Roster ceiling')&&playoffView.includes('Viewing matchup analytics'));
 assert.equal(node('teamControls').style.display,'none');
 const current=names.currentPostseason2026(),currentGames=current.games;
 assert.equal(new Set(currentGames.filter(g=>g.week===15).flatMap(g=>g.sides.map(s=>s.id))).size,10);
 assert.deepStrictEqual(JSON.parse(JSON.stringify(currentGames.filter(g=>g.week===15).map(g=>[g.id,g.winner,g.sides.map(s=>s.points)]))),[[71,null,[146.84]],[72,5,[142.08,107.48]],[73,2,[115.26,113.28]],[74,null,[90.1]],[75,6,[133.5,70.94]],[76,3,[122.08,129.98]]]);
 assert.deepStrictEqual(JSON.parse(JSON.stringify(currentGames.filter(g=>g.week===16&&g.bracket==='winners').map(g=>g.sides.map(s=>s.id)))),[[10,5],[8,2]]);
 assert.ok(currentGames.filter(g=>g.preview).every(g=>g.winner===null&&g.sides.every(s=>s.points===null)));
 const semi=currentGames.find(g=>g.id===77);
 assert.ok(Math.abs(names.playoffScoutingStats(current,semi,10,5).recent-(119.48+126.44+146.84)/3)<1e-8);
 click('[data-postseason-match]',{postseasonMatch:'73'});playoffView=node('view').innerHTML;
 assert.ok(playoffView.includes('Viewing matchup analytics')&&playoffView.split('id="playoffScouting"')[1].includes('Golden Ponies'));
 click('[data-postseason-match]',{postseasonMatch:'75'});playoffView=node('view').innerHTML;
 assert.ok(playoffView.includes('Consolation ladder · Week 15 · pre-matchup scouting snapshot')&&playoffView.split('id="playoffScouting"')[1].includes('Got Rice?'));
 events.change({target:{id:'postseasonYear',value:'2025'}});playoffView=node('view').innerHTML;
 assert.ok(playoffView.includes('2025 Playoff Center')&&playoffView.includes('134.38')&&playoffView.includes('91.96')&&playoffView.includes('Comepig')&&!playoffView.includes('Closest game')&&!playoffView.includes('<th>Margin</th>')&&playoffView.includes('Head-to-head matchup analysis')&&playoffView.includes('Playoff matchup log'));
 const postseason=names.postseasonRecord(2025),champGame=postseason.games.find(g=>g.week===17),general=names.playoffScoutingStats(postseason,champGame,1,8),jazz=names.playoffScoutingStats(postseason,champGame,8,1);
 assert.ok(Math.abs(general.recent-(144.84+114.46+130.02)/3)<1e-8,'Recent form excludes selected game and includes prior bye score');
 assert.ok(Math.abs(jazz.recent-(125.54+156.62+146.50)/3)<1e-8);
 assert.equal(general.playoffAvg,130.02);
 assert.equal(general.head,null,'Missing actual pairings are not inferred');
 assert.equal(general.efficiency,null);assert.equal(general.ceiling,null);
 assert.ok(Math.abs(general.model+jazz.model-100)<1e-9);
 assert.ok(Math.abs(general.pairPct+jazz.pairPct-100)<1e-9);
 assert.deepStrictEqual(JSON.parse(JSON.stringify(names.playoffPairStats([10,20,30],[20,20,10]))),{wins:1,losses:1,ties:1,model:100*5.5/9});
 assert.ok(playoffView.includes('Matchup charts')&&playoffView.includes('Pairwise all-play record')&&playoffView.includes('Last 3 scoring weeks volatility'));
 events.change({target:{id:'postseasonMatch',value:'72'}});playoffView=node('view').innerHTML;
 assert.ok(playoffView.includes('Quarterfinals · Week 15 · pre-matchup scouting snapshot'));
 assert.equal(names.playoffScoutingStats(postseason,postseason.games.find(g=>g.id===72),8,9).playoffAvg,null);
 events.change({target:{id:'postseasonWeek',value:'17'}});playoffView=node('view').innerHTML;
 assert.equal((playoffView.split('<tbody>').at(-1).split('</tbody>')[0].match(/<tr>/g)||[]).length,1,'Round filter limits matchup table');
 events.change({target:{id:'postseasonYear',value:'2014'}});playoffView=node('view').innerHTML;
 assert.ok(playoffView.includes('ESPN recorded tiebreak winner')&&playoffView.includes('4 teams · 0 byes'));
 events.change({target:{id:'postseasonYear',value:'2015'}});assert.ok(node('view').innerHTML.includes('semifinal winner field conflicts'));
 events.change({target:{id:'postseasonYear',value:'2019'}});assert.ok(node('view').innerHTML.includes('No recovered postseason records'));
 view=tab('history');
 events.change({target:{id:'playoffYear',value:'2022'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2022 Playoff bracket')&&view.includes('123.43')&&view.includes('109.77'),'2022 championship final is shown');
 assert.ok(view.includes('TimmyT&#39;s Golden Ponies')&&view.includes('Quatro Padres'),'Historic finalists use their season names');
 assert.equal((view.match(/class="playoff-match"/g)||[]).length,7,'All verified winner-bracket matches and first-round byes appear');
 events.change({target:{id:'playoffYear',value:'2021'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2021 Playoff bracket')&&view.includes('Lord Farquaad')&&view.includes('Watertown Teapots'),'2021 final is available by changing the year');
 events.change({target:{id:'playoffYear',value:'2015'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('2015 ESPN winners bracket')&&view.includes('2015 champion'),'2015 title appears once in original-era archive');
 assert.ok(view.includes('173.62')&&view.includes('88.20')&&view.includes('Pokerwithmy Fleener'),'Both original ESPN final scores and finalists are displayed');
 assert.ok(view.includes('recorded Week 16 final')&&view.includes('semifinal winner field disagrees'),'2015 title authority and original semifinal discrepancy are disclosed');
 assert.ok(!view.includes('Championship remains unverified.')&&!view.includes('2015 ESPN final*'),'No outdated 2015 provisional-title UI persists');
 assert.equal((view.match(/<small>2015 champion<\/small>/g)||[]).length,1,'2015 championship summary card is not duplicated in the unified archive');
 view=sub('history','draft');
 assert.ok(view.includes('id="draftTag"'),'Draft outcome selector is rendered');
 assert.ok(view.includes('Draft History · 2014–2026')&&view.includes('Jahmyr Gibbs'),'Current draft is selectable');
 assert.equal((view.split('<tbody id="draftRows">')[1].split('</tbody>')[0].match(/<tr>/g)||[]).length,160,'2026 draft displays all 160 picks');

 events.change({target:{id:'draftYear',value:'2014'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('Shady Akers')&&view.includes('ESPN player ID')&&view.includes('Adrian Peterson')&&view.includes('Verified original-year ESPN player metadata'),'2014 original ESPN draft shows authentic season-specific player names and positions');
 assert.equal((view.split('<tbody id="draftRows">')[1].split('</tbody>')[0].match(/<tr>/g)||[]).length,170,'2014 draft displays all 170 original picks');
 events.change({target:{id:'draftYear',value:'2016'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('The General&#39;s &quot;Dorm Room&quot;')&&view.includes('170 picks'),'2016 draft is available');
 events.change({target:{id:'draftYear',value:'2026'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('Jahmyr Gibbs'),'Changing from legacy draft to modern draft preserves modern view');
 events.change({target:{id:'draftYear',value:'2021'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('Christian McCaffrey')&&view.includes('Includes punters'),'2021 draft recovered with punctuated historical format');
 assert.equal((view.split('<tbody id="draftRows">')[1].split('</tbody>')[0].match(/<tr>/g)||[]).length,170,'2021 draft displays all 170 picks');
 events.change({target:{id:'draftPosition',value:'P'}});
 view=node('view').innerHTML;
 assert.equal((view.split('<tbody id="draftRows">')[1].split('</tbody>')[0].match(/<tr>/g)||[]).length,10,'Punter filter yields ten actual picks');
 events.change({target:{id:'draftYear',value:'2023'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('Team Figueroa')&&view.includes('Historical franchise'),'2023 departing owner is not relabeled as its successor');
 events.change({target:{id:'draftYear',value:'2024'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('Got Rice?')&&view.includes('Alan&#39;s Cordon Bleu Cavern'),'Returning owner resolves to current display with original era alias');
 events.change({target:{id:'draftTag',value:'STEAL'}});
 view=node('view').innerHTML;
 assert.equal((view.split('<tbody id="draftRows">')[1].split('</tbody>')[0].match(/<tr>/g)||[]).length,15,'2024 source-verified steals are filterable');
 view=sub('team','dna');
 assert.ok(view.includes('Acquisition DNA · 2026')&&view.includes('Awaiting provenance')&&view.includes('Lineup execution · ceiling captured'),'Current acquisition model is present and does not fabricate source attribution');
 assert.ok(view.includes('Full W1–W4 executed acquisition chain'),'Live sourcing status explains incomplete chronological verification');
 assert.ok(view.includes('attainable weighted quality points')&&!view.includes('NaN%'),'Current execution comes from independently validated roster ceiling, not source attribution');
 view=sub('history','legacy');
 assert.ok(view.includes('All-time Franchise Leaderboard')&&view.includes('18,481.00')&&view.includes('Team Figueroa'),'All verified current and former franchises included');
 const lifetime=names.allTimeFranchiseRows();
 assert.equal(lifetime.length,11);
 assert.equal(lifetime.reduce((n,r)=>n+r.games,0),1260+10*Math.min(14,data.completedThrough));
 assert.equal(lifetime.reduce((n,r)=>n+r.seasons,0),100);
 assert.ok(Math.abs(lifetime.reduce((n,r)=>n+r.pf,0)-(historicalScores.seasons.flatMap(s=>s.teams.flatMap(t=>t.scores)).reduce((n,v)=>n+v,0)+data.teams.flatMap(t=>t.weeks.filter(w=>w.week<=14).map(w=>w.pf)).reduce((n,v)=>n+v,0)))<.001);
 assert.ok(Math.abs(lifetime.reduce((n,r)=>n+r.ap,0)-lifetime.reduce((n,r)=>n+r.comparisons,0)/2)<.001);
 assert.equal(lifetime.reduce((n,r)=>n+r.titles,0),9);
 assert.equal(lifetime.find(r=>r.fid==='franchise-06-current-2024').seasons,9);
 assert.equal(lifetime.find(r=>r.fid==='franchise-06-legacy-2023').seasons,7);
 assert.equal(lifetime.find(r=>r.fid==='franchise-05').seasons,4);
 events.change({target:{id:'legacySort',value:'relative'}});
 view=node('view').innerHTML;
 assert.ok(view.includes('value="relative" selected')&&view.includes('5.18%'));
 assert.ok(view.includes('Franchise Legacy'));
 assert.ok(view.includes('Historical Acquisition DNA')&&view.includes('No verified historical starter-source seasons yet'),'Historical section honestly awaits original-era transactions and roster provenance');
 assert.ok(view.includes('mRoster returns identical')&&view.includes('Full 14-week source'),'Era-specific historical provenance blockage and next step appear');
 assert.ok(view.includes('Got Rice?')&&view.includes('2025')&&view.includes('2024')&&view.includes('2022')&&view.includes('2021'),'Returning franchise recovers old-league years');
 assert.ok(view.includes('Fully Staffed Young Hoes')&&view.includes('Let&#39;s Go Brandin'),'Historic aliases belong to current team owner');
 assert.ok(!view.includes('2023</td><td class="tiny">'),'Absent owner must have a gap in 2023');
 assert.ok(!view.split('id="franchiseLegacyDetail"')[1].includes('Team Figueroa'),'2023 owner cannot inherit selected franchise detail');
 assert.ok(view.includes('2023 ESPN slot 6 belongs to a different franchise and is excluded here.'),'Affected franchise retains identity continuity caveat');
 click('[data-tab]',{tab:'overview'});
 assert.equal(node('pageTitle').textContent,'League Performance','Returning to Overview retains the new League Performance title');
 console.log('Three-destination dashboard regression checks passed: standings, luck, expanded detail, team reports/DNA/lineup, source-backed history, trophies and ownership continuity.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
