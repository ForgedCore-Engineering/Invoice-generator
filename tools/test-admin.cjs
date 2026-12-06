// Real HTTP authentication and administration checks in an isolated temporary copy.
// No live user files, database, or settings are read or modified by the fixture.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn, execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const net = require('node:net');
const root = path.resolve(__dirname, '..');
const php = process.env.PHP_BINARY || 'php';
const owner = 'e.kuwornu@forgedcoreengineering.com';
const member = 'test@forgedcoreengineering.com';
const password = 'Fixture-only-123!';
async function run() {
 const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-admin-test-'));
 for (const dir of ['includes','assets','auth-private']) fs.mkdirSync(path.join(fixture,dir));
 for (const file of ['auth.php','admin.php','login.php','logout.php','signed-out.php','includes/admin.php','includes/header.php','includes/footer.php','includes/auth-brand.php','includes/auth-hero.php','assets/admin.css','assets/auth.css']) fs.copyFileSync(path.join(root,file),path.join(fixture,file));
 const hash = execFileSync(php,['-r',`echo password_hash('${password}', PASSWORD_DEFAULT);`],{encoding:'utf8'});
 fs.writeFileSync(path.join(fixture,'auth-private/users.json'),JSON.stringify({domain:'forgedcoreengineering.com',users:{[owner]:{name:'Test Administrator',password_hash:hash},[member]:{name:'Test Member',password_hash:hash}}}));
 const protectedPage = "<?php require __DIR__.'/auth.php'; fc_require_login(); require __DIR__.'/includes/header.php'; echo 'Protected fixture content'; require __DIR__.'/includes/footer.php';";
 for (const file of ['index.php','new-receipt.php','edit-receipt.php','accounting.php','accounting-setup.php','setup-database.php','save-receipt.php','get-invoice-info.php','download.php','search-clients.php']) fs.writeFileSync(path.join(fixture,file),protectedPage);
 const port = await new Promise(resolve => {const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
 const server = spawn(php,['-S',`127.0.0.1:${port}`,'-t',fixture],{stdio:['ignore','ignore','pipe'],windowsHide:true});
 let serverLog='';server.stderr.on('data',d=>serverLog+=d);
 const base=`http://127.0.0.1:${port}/`;
 let checks=0;
 function client() {
  const jar=new Map();
  return async (file,data,headers={}) => {
   const response=await fetch(base+file,{redirect:'manual',signal:AbortSignal.timeout(15000),headers:{Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; '),...headers},...(data?{method:'POST',body:new URLSearchParams(data)}:{})});
   for(const c of response.headers.getSetCookie()){const [pair]=c.split(';');const i=pair.indexOf('=');jar.set(pair.slice(0,i),pair.slice(i+1));}
   const text=await response.text();assert.doesNotMatch(text,/Fatal error:|Warning:|Parse error:|Notice:/);checks++;
   return {status:response.status,text,headers:response.headers};
  };
 }
 const token = r => {const m=r.text.match(/name="csrf" value="([^"]+)"/);assert.ok(m,'CSRF token exists');return m[1];};
 async function login(c,email){const r=await c('login.php');return c('login.php',{csrf:token(r),email,password});}
 try {
  for(let i=0;i<60;i++){try{await fetch(base+'login.php',{signal:AbortSignal.timeout(2000)});break;}catch{await new Promise(r=>setTimeout(r,100));}}
  const anonymous=client(), admin=client(), team=client(), dormant=client();
  assert.equal((await anonymous('admin.php')).status,302);
  assert.equal((await login(admin,owner)).status,303);assert.equal((await login(team,member)).status,303);assert.equal((await login(dormant,member)).status,303);
  assert.match((await admin('index.php')).text,/System controls/);assert.doesNotMatch((await team('index.php')).text,/System controls/);
  assert.equal((await team('admin.php')).status,403);assert.equal((await team('setup-database.php')).status,403);
  assert.equal((await team('admin.php',{action:'mode',mode:'maintenance'})).status,403);
  let page=await admin('admin.php');assert.equal(page.status,200);
  let csrf=token(page);
  assert.equal((await admin('admin.php',{csrf:'bad',version:'0',action:'mode',mode:'maintenance'})).status,403);
  assert.equal((await admin('admin.php',{csrf,version:'0',action:'mode',mode:'maintenance'},{Origin:'https://untrusted.example'})).status,403);
  async function update(data){const r=await admin('admin.php');return admin('admin.php',{csrf:token(r),version:r.text.match(/name="version" value="(\d+)"/)[1],...data});}
  assert.equal((await update({action:'mode',mode:'invalid'})).status,400);
  assert.equal((await update({action:'suspend',email:owner})).status,400);
  assert.equal((await update({action:'mode',mode:'maintenance',message:'Maintenance <script>alert(1)</script>'})).status,303);
  assert.equal((await admin('index.php')).status,200);
  const blocked=await team('index.php');assert.equal(blocked.status,503);assert.match(blocked.text,/&lt;script&gt;/);assert.doesNotMatch(blocked.text,/<script>alert/);
  assert.equal((await team('save-receipt.php',{})).status,503);
  assert.equal((await update({action:'mode',mode:'read_only'})).status,303);
  assert.equal((await team('index.php')).status,200);assert.equal((await team('download.php')).status,200);
  for(const file of ['new-receipt.php','edit-receipt.php','accounting.php?new=1','accounting.php?edit=1'])assert.equal((await team(file)).status,403,file);
  assert.equal((await team('save-receipt.php',{})).status,403);assert.equal((await team('get-invoice-info.php',{})).status,403);
  assert.equal((await team('search-clients.php',{})).status,200);assert.equal((await admin('save-receipt.php',{})).status,200);
  assert.equal((await update({action:'mode',mode:'normal'})).status,303);
  assert.equal((await team('save-receipt.php',{})).status,200);
  assert.equal((await update({action:'suspend',email:member})).status,303);
  assert.equal((await team('index.php')).status,302);
  assert.match((await login(client(),member)).text,/Email or password is incorrect/);
  assert.equal((await update({action:'restore',email:member})).status,303);
  assert.equal((await dormant('index.php')).status,302,'A pre-suspension session cannot revive on restore');
  assert.equal((await login(team,member)).status,303);
  assert.equal((await update({action:'sign_out'})).status,303);
  assert.equal((await team('index.php')).status,302);assert.equal((await admin('admin.php')).status,200);
  assert.equal((await login(team,member)).status,303);
  assert.equal((await admin('admin.php',{csrf,version:'0',action:'mode',mode:'maintenance'})).status,400,'Stale page cannot overwrite current settings');
  const state=JSON.parse(fs.readFileSync(path.join(fixture,'auth-private/admin-state.json'),'utf8'));
  assert.equal(state.mode,'normal');assert.equal(state.history.length,6);assert.ok(state.history.every(e=>e.actor===owner));
  assert.equal((await update({action:'mode',mode:'maintenance'})).status,303);
  const denied=await team('index.php');assert.equal((await team('logout.php',{csrf:token(denied)})).status,303);
  assert.doesNotMatch(serverLog,/PHP (?:Warning|Fatal|Parse)/);
  console.log(`${checks} isolated HTTP checks passed: owner-only UI and routes, CSRF, origin, modes, suspended accounts, session revocation, stale updates, escaped messages, audit and logout.`);
  if(process.env.ADMIN_BROWSER_QA==='1') {
   const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
   const browser=await chromium.launch({channel:'msedge',headless:true});
   try {
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',r=>r.abort());
    await page.goto(base+'login.php');
    await page.locator('[name=email]').fill(owner);await page.locator('[name=password]').fill(password);
    await Promise.all([page.waitForURL('**/index.php'),page.locator('button.submit').click()]);
    await page.goto(base+'admin.php');
    assert.equal(await page.getByRole('heading',{name:'Operating mode',exact:true}).count(),1);
    await page.locator('input[value=read_only]').check();
    await Promise.all([page.waitForURL('**/admin.php'),page.getByRole('button',{name:'Save operating mode'}).click()]);
    await page.waitForSelector('.admin-success');
    for(const width of [1440,768,390,320]) {
      await page.setViewportSize({width,height:1000});await page.waitForTimeout(350);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Admin layout overflows at '+width);
      if(width===1440 || width===390)await page.screenshot({path:path.join(os.tmpdir(),'fc-admin-'+width+'.png'),fullPage:true});
    }
    assert.deepEqual(errors,[]);console.log('Admin browser checks passed: real sign-in, mode form save, and 1440/768/390/320px layouts.');
   } finally {await browser.close();}
  }
  // Retain only with explicit opt-in for local browser QA.
  if(process.env.KEEP_ADMIN_FIXTURE==='1')console.log('Fixture: '+fixture);
 } finally {
  server.kill();await new Promise(resolve=>server.exitCode!==null?resolve():server.once('exit',resolve));
  if(process.env.KEEP_ADMIN_FIXTURE!=='1') {
   const resolved=path.resolve(fixture);
   assert.equal(path.dirname(resolved),path.resolve(os.tmpdir()));
   assert.ok(path.basename(resolved).startsWith('fc-admin-test-'));
   fs.rmSync(resolved,{recursive:true,force:true});
  }
 }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
