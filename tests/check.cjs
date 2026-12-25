// Run from the repository root with node tests/check.cjs. No network or credentials.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const crypto = require("node:crypto");
const read = file => fs.readFileSync(file, "utf8");

function backend() {
  const mac = (key, value) => crypto.createHmac("sha256", key).update(value).digest();
  const context = {
    Utilities: {
      computeHmacSha256Signature: (value, key) => Array.from(mac(Buffer.from(key), value)),
      newBlob: text => ({getBytes: () => Buffer.from(text)})
    }
  };
  vm.runInNewContext(read("apps-script/Code.gs"), context);
  const props = {OWNER:"99", BOT_TOKEN:"test-only"};
  function signed(age) {
    const date = Math.floor(Date.now()/1000) - age;
    const user = JSON.stringify({id:99,first_name:"A B"});
    const signature = mac(mac("WebAppData",props.BOT_TOKEN),"auth_date="+date+"\nuser="+user);
    return new URLSearchParams({user,auth_date:date,hash:signature.toString("hex")}).toString();
  }
  const valid = signed(0);
  context.check_(valid,props);
  assert.throws(() => context.check_(valid,{...props,OWNER:"98"}));
  assert.throws(() => context.check_(signed(4000),props));
  assert.throws(() => context.check_(valid.replace("A+B","A+C"),props));
  assert.throws(() => context.check_(valid+"&user=x",props));
  // End-to-end handler checks with a local, in-memory sheet.
  assert.throws(() => context.check_(signed(310),props));


  const cache = {};
  let reads = 0, writes = 0;
  Object.assign(context.Utilities, {
    getUuid:crypto.randomUUID,
    base64EncodeWebSafe:v=>Buffer.from(v).toString("base64url")+"=",
    Charset:{UTF_8:"utf8"}, DigestAlgorithm:{SHA_256:"sha256"},
    computeDigest:(alg,val)=>crypto.createHash(alg).update(val).digest()
  });
  context.PropertiesService = {getScriptProperties:()=>({
    getProperties:()=>({...props}), getProperty:k=>props[k], setProperty:(k,v)=>props[k]=v,
    deleteProperty:k=>delete props[k],setProperties:o=>Object.assign(props,o)
  })};
  context.LockService = {getScriptLock:()=>({waitLock(){},tryLock:()=>true,releaseLock(){}})};
  context.CacheService = {getScriptCache:()=>({get:k=>cache[k],put:(k,v)=>cache[k]=v})};
  context.ContentService = {MimeType:{},createTextOutput:t=>({setMimeType:()=>JSON.parse(t)})};
  const manifest = JSON.parse(read("apps-script/appsscript.json"));
  assert.deepEqual(manifest.oauthScopes,["https://www.googleapis.com/auth/drive.file"]);
  assert.equal(manifest.dependencies.enabledAdvancedServices[0].serviceId,"sheets");
  const book={};
  let created=0;
  context.Sheets = {Spreadsheets:{
    create:()=>{created++;return {spreadsheetId:"fixture"};},
    Values:{
      get(id,range) {
        assert.equal(id,"fixture");
        reads++;
        const [name,cell]=range.split("!");
        return {values:(book[name]||[]).slice(cell.startsWith("A2")?1:0)};
      },
      update({values},id,range,options) {
        assert.equal(id,"fixture");
        assert.equal(options.valueInputOption,"RAW");
        if(range==="Progress!A2:B2"){ writes++;book.Progress[1]=values[0]; }
        else book[range.split("!")[0]]=values;
      }
    }
  }};
  delete props.BOOK;
  delete props.OWNER;
  context.createPrivateBook();
  context.createPrivateBook();
  assert.equal(created,1);
  assert.equal(book.Cards.length,6);
  assert.equal(props.READY,"1");
  reads=0;
  const post = input => {
    const contents = JSON.stringify(input);
    return context.doPost({postData:{contents},contentLength:Buffer.byteLength(contents)});
  };
  assert(post({auth:signed(600)}).error);
  assert(post({auth:valid,extra:1}).error);
  assert.deepEqual(post({auth:valid}),{setupId:"99"});
  assert.equal(props.OWNER,undefined);
  props.OWNER="98";
  assert(post({auth:valid}).error);
  props.OWNER="99";
  assert.equal(reads,0);
  const {keys,session,version} = post({auth:valid});
  assert(session && keys.length===2 && version===0);
  const round = {pos:1,deck:[0,1],hist:[false],miss:[0]};
  const save = {states:{0:round},keys,k:0,rev:false};
  const request = {session,version,save};
  assert(post({session}).error);
  assert(post({auth:valid,save,version}).error);
  for(const bad of [{pos:9},{hist:[1]},{deck:[1,1]},{deck:[0,3]},{miss:[]},{extra:true}]) {
    assert(post({...request,save:{...save,states:{0:{...round,...bad}}}}).error);
  }
  assert.equal(reads,2);
  assert.equal(post(request).version,1);
  assert(post(request).error);
  assert.deepEqual(post({auth:valid}).saved,save);
  const id = Object.keys(props).find(k=>k.startsWith("TRAIN_"));
  props[id]=JSON.stringify({...JSON.parse(props[id]),until:0});
  assert(post({...request,version:1}).error);
  assert.equal(writes,1);
}

async function frontend(mode, saved = null) {
  const elements = {};
  const element = () => ({
    style:{}, classList:{toggle(){}}, append(){}, replaceChildren(){},
    animate(){}, setPointerCapture(){}
  });
  const select = id => elements[id] ||= element();
  const site = "https://example.github.io/cards/";
  let calls = 0;
  const context = {
    document: {
      querySelector:select, createElement:element,
      head:{append:script => script.onload()}
    },
    location: {
      hostname:"example.github.io",origin:"https://example.github.io",pathname:"/cards/",
      hash:mode==="demo" ? "" : "#tgWebAppData=sample"
    },
    window:{Telegram:{WebApp:{ready(){},expand(){},initData:"sample"}}},
    URLSearchParams,
    fetch: async (_,options) => {
      calls++;
      const req = JSON.parse(options.body);
      if (mode==="setup") return {ok:true,json:async()=>({setupId:"99"})};
      if (req.save) {
        assert.equal(req.session,"write-only");
        assert.equal(req.auth,undefined);
        saved = req.save;
      } else assert.equal(req.auth,"sample");
      return {ok:true,json:async()=>({saved,session:"write-only",version:1,keys:["one"],decks:[["Test",[["a","б","",""],["b","в","",""]]]]})};
    }
  };
  select("#info").querySelector = element;
  vm.runInNewContext(read("config.js")+read("demo.js")+
    (["live","setup"].includes(mode) ? 'CONFIG.site="'+site+'";CONFIG.api="https://script.google.com/macros/s/test/exec";' : "")+
    read("app.js"), context);
  await new Promise(resolve => setImmediate(resolve));
  if (mode==="setup") {assert.match(select("#info").textContent,/99.*OWNER/);return;}
  if (mode==="blocked") {
    assert.match(select("#info").textContent,/config/);
    assert.equal(calls,0);
    return;
  }
  const click = id => select(id).onclick({detail:1});
  if (mode==="live") {
    if (saved) return assert.equal(select("strong").textContent,"b");
    click("#yes");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls,2);
    return frontend("live",saved);
  }
  click("#card");
  assert.equal(select("strong").textContent,"Здесь занято?");
  click("#again"); click("#undo");
  const card = select("#card");
  card.onpointerdown({clientX:240});
  card.onpointerup({clientX:60});
  click("#card");
  click("#yes"); click("#yes");
  assert.equal(select("strong").textContent,"Знаю 2 из 3");
  click("#again");
  assert.equal(select("#count").textContent,"Карточка 1 из 1");
  click("#dir");
  assert.equal(select("strong").textContent,"Здесь занято?");
  assert.equal(calls,0);
}
backend();
Promise.all(["demo","blocked","live","setup"].map(mode=>frontend(mode))).then(()=>console.log("OK"));
