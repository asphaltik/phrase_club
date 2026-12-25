// Fresh install. Use the adjacent appsscript.json and a new standalone project.
function props_(){return PropertiesService.getScriptProperties()}

function createPrivateBook() {
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store=props_();
    if (!store.getProperty('BOT_TOKEN')) throw Error('Добавь BOT_TOKEN в свойства скрипта.');
    let id=store.getProperty('BOOK');
    if (!id) {
      const book=Sheets.Spreadsheets.create({
        properties:{title:'Phrase Club · Private'},
        sheets:['Cards','Progress'].map((title,i)=>({
          properties:{title,gridProperties:{rowCount:i?10:10001,columnCount:i?2:5,frozenRowCount:1}}
        }))
      });
      id=book.spreadsheetId;
      store.setProperties({BOOK:id,PC_SETUP:id});
    }
    // Retry an interrupted setup only for our newly created file. Never replace existing rows.
    if (store.getProperty('PC_SETUP')===id && store.getProperty('READY')!=='1') {
      if (!readRows_(id,'Cards!A:E',5).length) writeRaw_(id,'Cards!A1:E6',sampleCards_());
      if (!readRows_(id,'Progress!A:B',2).length)
        writeRaw_(id,'Progress!A1:B1',[['Версия','Состояние тренировки']]);
      readProgress_(id);
      require_(cards_(id).keys.length>0);
      store.setProperty('READY','1');
      store.deleteProperty('PC_SETUP');
    }
    if (store.getProperty('READY')!=='1') throw Error('Используй новый проект без старых свойств.');
    console.log('https://docs.google.com/spreadsheets/d/'+id+'/edit');
  } finally {lock.releaseLock();}
}

function sampleCards_() {
  return [
  [
    "Колода",
    "Фраза на английском",
    "Перевод",
    "Тема",
    "Пример"
  ],
  [
    "В дороге",
    "Is this seat taken?",
    "Здесь занято?",
    "В поезде",
    "Excuse me, is this seat taken?"
  ],
  [
    "В дороге",
    "A return ticket",
    "Билет туда и обратно",
    "На вокзале",
    "A return ticket to York, please."
  ],
  [
    "В дороге",
    "Get off",
    "Выйти из транспорта",
    "В автобусе",
    "We get off at the next stop."
  ],
  [
    "В кофейне",
    "To go",
    "С собой",
    "Заказ",
    "One flat white to go, please."
  ],
  [
    "В кофейне",
    "Keep the change",
    "Сдачи не надо",
    "Оплата",
    "Thanks, keep the change."
  ]
];
}
function readRows_(id,range,width){
  const values=Sheets.Spreadsheets.Values.get(id,range,{valueRenderOption:'FORMATTED_VALUE'}).values||[];
  return values.map(row=>Array.from({length:width},(_,i)=>String(row[i]??'')));
}
function writeRaw_(id,range,values){
  Sheets.Spreadsheets.Values.update({values},id,range,{valueInputOption:'RAW'});
}
function readProgress_(id){
  const rows=readRows_(id,'Progress!A1:B2',2);
  require_(rows.length && rows[0].join('|')==='Версия|Состояние тренировки');
  return rows[1]||['',''];
}
// Сверяем подпись Telegram, срок действия и владельца до чтения таблицы.
function telegramId_(raw,p){
 if(typeof raw!=='string'||!raw||raw.length>16384||!p.BOT_TOKEN)throw Error()
 const a=Object.create(null)
 raw.split('&').forEach(pair=>{
   const i=pair.indexOf('='),decode=x=>decodeURIComponent(x.replace(/\+/g,' '))
   const k=decode(pair.slice(0,i))
   if(i<1||k in a||!/^[a-zA-Z0-9_]+$/.test(k))throw Error()
   a[k]=decode(pair.slice(i+1))
   if(/[\r\n]/.test(a[k]))throw Error()
 })
 const hash=a.hash;delete a.hash
 const txt=Object.keys(a).sort().map(k=>k+'='+a[k]).join('\n')
 const key=Utilities.computeHmacSha256Signature(p.BOT_TOKEN,'WebAppData')
 const h=Utilities.computeHmacSha256Signature(Utilities.newBlob(txt).getBytes(),key).map(x=>(x&255).toString(16).padStart(2,'0')).join('')
 if(!/^[a-f0-9]{64}$/.test(hash||'')||!/^\d{10}$/.test(a.auth_date||''))throw Error()
 let diff=0
 for(let i=0;i<64;i++) diff|=hash.charCodeAt(i)^h.charCodeAt(i)
 const age=Date.now()/1000-Number(a.auth_date)
 if(diff||!(age>=-30&&age<300))throw Error()
 const user=JSON.parse(a.user)
 require_(Number.isSafeInteger(user.id) && user.id>0 && !user.is_bot)
 return String(user.id)
}
function check_(raw,p){
 require_(p.OWNER && telegramId_(raw,p)===p.OWNER)
}
// Проверки выполняются до сохранения. В таблицу попадает только JSON состояния.
function require_(ok) { if (!ok) throw Error('Rejected'); }
function fields_(obj, names) {
  require_(obj && typeof obj === 'object' && !Array.isArray(obj));
  require_(Object.keys(obj).sort().join('|') === names.split(' ').sort().join('|'));
  require_(Object.keys(obj).every(k => names.split(' ').includes(k)));
}
function digest_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8
  ));
}
function validate_(state, sizes) {
  fields_(state, 'k keys rev states');
  const {keys, states, k, rev} = state;
  require_(Array.isArray(keys) && keys.length > 0 && keys.length <= 1000);
  require_(keys.every(key => typeof key === 'string' && /^[\w-]{43}=?$/.test(key)));
  require_(new Set(keys).size === keys.length && typeof rev === 'boolean');
  require_(Number.isSafeInteger(k) && k >= 0 && k < keys.length);
  require_(states && typeof states === 'object' && !Array.isArray(states));
  require_(Object.prototype.hasOwnProperty.call(states, String(k)));
  for (const [id, round] of Object.entries(states)) {
    require_(/^(0|[1-9]\d*)$/.test(id) && Number(id) < keys.length);
    fields_(round, 'deck hist miss pos');
    const {deck, hist, miss, pos} = round;
    require_(Array.isArray(deck) && deck.length && new Set(deck).size === deck.length);
    require_(deck.every(n => Number.isSafeInteger(n) && n >= 0 && n < sizes[id]));
    require_(Number.isSafeInteger(pos) && pos >= 0 && pos <= deck.length);
    require_(Array.isArray(hist) && hist.length === pos && hist.every(b => typeof b === 'boolean'));
    require_(Array.isArray(miss) && JSON.stringify(miss) === JSON.stringify(
      deck.slice(0, pos).filter((_, i) => !hist[i])
    ));
  }
}

// До четырёх открытых тренировок. В свойствах хранятся только отпечатки ключей доступа.
function newSession_(p, keys, sizes) {
  const token = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(
    'PhraseClub/save/' + Utilities.getUuid() + '/' + Utilities.getUuid(), p.BOT_TOKEN
  ));
  const ids = ['TRAIN_0','TRAIN_1','TRAIN_2','TRAIN_3'];
  const store = props_();
  const expires = id => JSON.parse(store.getProperty(id) || '{"until":0}').until;
  const slot = ids.sort((a,b) => expires(a)-expires(b))[0];
  const entry = {
    until:Date.now()+3600000, bound:digest_(JSON.stringify([p.OWNER,p.BOOK,p.BOT_TOKEN,token])),
    decks:digest_(JSON.stringify(keys)), sizes
  };
  const encoded = JSON.stringify(entry);
  require_(encoded.length < 8500);
  store.setProperty(slot, encoded);
  return token;
}
function session_(p, token) {
  require_(typeof token === 'string' && /^[\w-]{43}=?$/.test(token));
  const bound = digest_(JSON.stringify([p.OWNER,p.BOOK,p.BOT_TOKEN,token]));
  for (let i=0; i<4; i++) {
    const row = JSON.parse(p['TRAIN_'+i] || 'null');
    if (row && row.until > Date.now() && row.bound === bound) return row;
  }
  throw Error('Expired');
}

// Мягкое ограничение для подтверждённого владельца. Кэш Google может очищаться раньше.
function limit_(write) {
  const cache = CacheService.getScriptCache();
  const key = 'pc:' + (write?'save':'open') + ':' + Math.floor(Date.now()/60000);
  const count = Number(cache.get(key) || 0);
  require_(count < (write ? 120 : 15));
  cache.put(key, String(count+1), 65);
}
function cards_(id) {
  const rows=readRows_(id,'Cards!A2:E',5);
  require_(rows.length<=10000);
  const groups = new Map();
  for (const row of rows) {
    const [name,...card] = row.map(v=>v.trim());
    if (!name || !card[0] || !card[1]) continue;
    if (!groups.has(name)) groups.set(name,[]);
    groups.get(name).push(card);
  }
  require_(groups.size <= 1000);
  const decks = Array.from(groups);
  const keys = decks.map(([name,c])=>digest_(JSON.stringify([name,c.map(x=>x[0])])));
  return {decks, keys, sizes:decks.map(d=>d[1].length)};
}
function doPost(e) {
  const out = obj => ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
  try {
    const body = e.postData.contents;
    require_(typeof body === 'string' && body.length <= 66000 && e.contentLength <= 100000);
    const req = JSON.parse(body);
    const write = Object.prototype.hasOwnProperty.call(req, 'save');
    fields_(req, write ? 'session save version' : 'auth');
    const p = props_().getProperties();
    require_(p.READY==="1" && p.BOOK && p.BOT_TOKEN);
    // No automatic first-visitor binding. Only the script editor can set OWNER.
    if (!p.OWNER) {
      require_(!write);
      return out({setupId:telegramId_(req.auth,p)});
    }
    let json;
    if (write) {
      const session = session_(p,req.session);
      require_(Number.isSafeInteger(req.version) && req.version >= 0);
      json = JSON.stringify(req.save);
      require_(json.length <= 49000 && session.decks === digest_(JSON.stringify(req.save.keys)));
      validate_(req.save,session.sizes);
    } else {
      check_(req.auth,p);
    }
    const lock = LockService.getScriptLock();
    require_(lock.tryLock(4000));
    try {
      limit_(write);
      const [v,old] = readProgress_(p.BOOK);
      const version = Number(v);
      require_(Number.isSafeInteger(version) && version>=0);
      if (write) {
        require_(version === req.version);
        writeRaw_(p.BOOK,'Progress!A2:B2',[[version+1,json]]);
        return out({version:version+1});
      }
      const {decks,keys,sizes} = cards_(p.BOOK);
      let saved = null;
      if (old) {
        try {
          const candidate = JSON.parse(old);
          validate_(candidate,candidate.keys.map(key=>keys.includes(key)?sizes[keys.indexOf(key)]:10000));
          saved = candidate;
        } catch (_) { return out({error:true}); }
      }
      const session = newSession_(p,keys,sizes);
      return out({decks,keys,version,saved,session});
    } finally { lock.releaseLock(); }
  } catch (_) { return out({error:true}); }
}
