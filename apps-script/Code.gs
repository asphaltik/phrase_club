function props_(){return PropertiesService.getScriptProperties()}
function bot_(method,body){
  let r;
  try {r=JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot'+props_().getProperty('BOT_TOKEN')+'/'+method,{method:'post',followRedirects:false,contentType:'application/json',payload:JSON.stringify(body||{}),muteHttpExceptions:true}).getContentText())}catch(e){throw Error('Проверь BOT_TOKEN и доступ к Telegram')}
  if(!r.ok) throw Error(method+' не выполнен. Проверь токен, адрес сайта и отсутствие webhook.')
  return r.result
}
// 1. Проверяем настройки и выдаём временный код.
function prepare(){
  const p=props_()
  const match=(p.getProperty('SHEET_URL')||'').trim().match(/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
  if(!match) throw Error('В SHEET_URL вставь ссылку на личную Google Таблицу')
  if(!p.getProperty('BOT_TOKEN'))throw Error('Добавь BOT_TOKEN в свойства скрипта')
  const ss=SpreadsheetApp.openById(match[1])
  const sheet = ss.getSheetByName('Cards')
  if(!sheet || sheet.getLastRow()<2) throw Error('Нужен лист Cards с заголовками и хотя бы одной карточкой')
  const bot = bot_('getMe')
  if(p.getProperty('OWNER'))throw Error('Бот уже привязан')
  const code=Utilities.getUuid()
  p.setProperties({BOOK:ss.getId(),PAIR:digest_(code),UNTIL:String(Date.now()+600000)})
  console.log('Отправь @'+bot.username+' в личном чате в течение 10 минут отдельным сообщением, затем запусти connect.\n\n'+code)
}
// 2. Сохраняем ID отправителя кода из личного чата.
function connect(){
 const p=props_(),code=p.getProperty('PAIR')
 if(!code||!(Date.now()<Number(p.getProperty('UNTIL')))||p.getProperty('OWNER'))throw Error('Проверь привязку или повтори prepare')
 const m=bot_('getUpdates',{limit:100}).map(x=>x.message).find(m=>m&&m.chat.type==='private'&&typeof m.text==='string'&&m.text.length===36&&digest_(m.text)===code&&!m.from.is_bot)
 if(!m)throw Error('Код не найден. Отправь только код в личный чат бота.')
 p.setProperty('OWNER',String(m.from.id));p.deleteProperty('PAIR');p.deleteProperty('UNTIL')
 bot_('sendMessage',{chat_id:m.from.id,text:'Аккаунт привязан к Phrase Club ⭐'})
}
// 3. Показываем кнопку только в личном чате владельца.
function activate(){
 const p=props_(),url=(p.getProperty('APP_URL')||'').trim(),id=p.getProperty('OWNER')
 if(!id)throw Error('Сначала запусти connect')
 if(!/^https:\/\/[a-z0-9-]+\.github\.io\/(?:[a-z0-9_.-]+\/)*$/i.test(url))throw Error('Проверь APP_URL. Нужен адрес GitHub Pages со слешем в конце.')
 bot_('setChatMenuButton',{chat_id:Number(id),menu_button:{type:'web_app',text:'Карточки',web_app:{url}}})
 bot_('sendMessage',{chat_id:id,text:'Открой «Карточки» в меню чата.'})
}
// Сверяем подпись Telegram, срок действия и владельца до чтения таблицы.
function check_(raw,p){
 if(typeof raw!=='string'||!raw||raw.length>16384||!p.OWNER||!p.BOT_TOKEN)throw Error()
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
 if(diff||!(age>=-30&&age<300)||String(JSON.parse(a.user).id)!==p.OWNER)throw Error()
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
function cards_(ss) {
  const sheet = ss.getSheetByName('Cards');
  require_(sheet && sheet.getLastRow() <= 10001);
  const rows = sheet.getRange(2,1,Math.max(1,sheet.getLastRow()-1),5).getDisplayValues();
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
    require_(p.BOOK && p.OWNER && p.BOT_TOKEN);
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
      const ss = SpreadsheetApp.openById(p.BOOK);
      let prog = ss.getSheetByName('Progress');
      if (!prog && !write) {
        prog = ss.insertSheet('Progress');
        prog.appendRow(['Версия','Состояние тренировки']);
      }
      require_(prog && prog.getRange('A1:B1').getValues()[0].join('|') === 'Версия|Состояние тренировки');
      const row = prog.getRange('A2:B2');
      const [v,old] = row.getValues()[0];
      const version = Number(v);
      require_(Number.isSafeInteger(version) && version>=0);
      if (write) {
        require_(version === req.version);
        row.setValues([[version+1,json]]);
        SpreadsheetApp.flush();
        return out({version:version+1});
      }
      const {decks,keys,sizes} = cards_(ss);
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
