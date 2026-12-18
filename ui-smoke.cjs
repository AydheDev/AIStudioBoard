const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1520,height:940}});
 page.setDefaultTimeout(4500);
 page.on('pageerror',e=>console.log('pageerror',e.stack));
 const read=p=>fs.readFileSync(p,'utf8');
 const html=read('app.html').replace('/*live.css*/',()=>read('live.css')+'\n'+read('studio.css')).replace('/*live.js*/',()=>['answers.cjs','live.js','studio.js'].map(read).join('\n'));
 await page.evaluate(()=>{window.__studioTestQueue=[];window.chrome=window.chrome||{};window.chrome.webview={postMessage:m=>window.__studioTestQueue.push(m),addEventListener:(k,f)=>window.receive=m=>f({data:m})}});
 await page.setContent(html);
 const settings={model:'',budget:3,cap:3,columns:['Queue','Working','Review','Done'],autonomy:'semi'};
 const job={pid:'lab',origin:'lab',role:'Studio Director',phase:'ask',thread:'thread1',saved:1,created:1,attempt:0,priority:1,brief:'Question',title:'First question',result:'OK',status:'completed',policy:JSON.stringify(settings)};
 const jobs=[{...job,id:'g',phase:'wrap',thread:'g',status:'approval',created:4},{...job,id:'b',created:2,follow:'a'},{...job,id:'a'}];
 await page.evaluate(({settings,jobs})=>{
  receive({type:'monitor',tasks:[],devices:[],models:[{id:'test',default:true,efforts:['low','medium','high']}]});
  receive({type:'board',jobs,projects:[{id:'lab',name:'Example',settings}],roles:[],preferences:settings,events:[],deps:[],cli:true,memory:[],hidden:[],checks:[]});
  receive({type:'chatHistory',thread:'thread1',turns:[{id:'t',brief:'From desktop',result:'External reply',created:3,status:'completed'}]});
 },{jobs,settings});
 const messages=()=>page.evaluate(()=>window.__studioTestQueue);
 console.log('init',await messages(),await page.locator('#toast').textContent());
 assert.ok((await messages()).some(m=>m.type==='chatHistory'));
 assert.match(await page.locator('#conversation').innerText(),/External reply/);
 const width=()=>page.locator('#director').evaluate(el=>el.offsetWidth);
 const initial=await width();
 const box=await page.locator('#chatGrip').boundingBox();
 await page.mouse.move(box.x+5,box.y+150);await page.mouse.down();await page.mouse.move(box.x-180,box.y+150);await page.mouse.up();
 const resized=await width();assert.ok(resized>initial+150);
 await page.click('#chatExpand');assert.equal(await width(),1520);await page.keyboard.press('Escape');assert.equal(await width(),resized);
 await page.click('[data-tab="network"]');
 await page.waitForSelector('.node');assert.equal(await page.locator('.node').count(),2);
 await page.click('.node[data-task="g"]');console.log('inspector',await page.locator('#toast').textContent());
 await page.click('[data-revise="g"]');await page.fill('#feedback','Revise the plan');await page.click('#submit');
 assert.ok((await messages()).some(m=>m.type==='revise'&&m.body==='Revise the plan'&&m.attempt===0));
 await page.evaluate(()=>receive({type:'accepted',action:'revise'}));
 await page.click('#inspect [data-act="close"]');await page.click('[data-tab="live"]');
 await page.focus('#chatBudget');await page.keyboard.press('End');
 await page.fill('#request','Another question');await page.click('#send');
 assert.ok((await messages()).some(m=>m.type==='new'&&m.thread==='thread1'&&m.share===true&&m.overrides.budget===5));
 console.log('UI smoke passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});