function props_(){return PropertiesService.getScriptProperties()}
function bot_(method,body){
  let r;
  try {r=JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot'+props_().getProperty('BOT_TOKEN')+'/'+method,{method:'post',contentType:'application/json',payload:JSON.stringify(body||{}),muteHttpExceptions:true}).getContentText())}catch(e){throw Error('Проверь BOT_TOKEN и доступ к Telegram')}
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
  p.setProperties({BOOK:ss.getId(),PAIR:code,UNTIL:String(Date.now()+600000)})
  console.log('Отправь @'+bot.username+' в личном чате в течение 10 минут отдельным сообщением, затем запусти connect.\n\n'+code)
}
// 2. Сохраняем ID отправителя кода из личного чата.
function connect(){
 const p=props_(),code=p.getProperty('PAIR')
 if(!code||Date.now()>Number(p.getProperty('UNTIL'))||p.getProperty('OWNER'))throw Error('Проверь привязку или повтори prepare')
 const m=bot_('getUpdates',{limit:100}).map(x=>x.message).find(m=>m&&m.chat.type==='private'&&m.text===code&&!m.from.is_bot)
 if(!m)throw Error('Код не найден. Отправь только код в личный чат бота.')
 p.setProperty('OWNER',String(m.from.id));p.deleteProperty('PAIR')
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
 if(!raw||!p.OWNER||!p.BOT_TOKEN)throw Error()
 const a=Object.create(null)
 raw.split('&').forEach(pair=>{
   const i=pair.indexOf('='),decode=x=>decodeURIComponent(x.replace(/\+/g,' '))
   const k=decode(pair.slice(0,i))
   if(i<1||k in a)throw Error()
   a[k]=decode(pair.slice(i+1))
 })
 const hash=a.hash;delete a.hash
 const txt=Object.keys(a).sort().map(k=>k+'='+a[k]).join('\n')
 const key=Utilities.computeHmacSha256Signature(p.BOT_TOKEN,'WebAppData')
 const h=Utilities.computeHmacSha256Signature(Utilities.newBlob(txt).getBytes(),key).map(x=>(x&255).toString(16).padStart(2,'0')).join('')
 if(!hash||hash.length!==64)throw Error()
 let diff=0
 for(let i=0;i<64;i++) diff|=hash.charCodeAt(i)^h.charCodeAt(i)
 const age=Date.now()/1000-Number(a.auth_date)
 if(diff||!(age>=-30&&age<3600)||String(JSON.parse(a.user).id)!==p.OWNER)throw Error()
}
// Запрос без save читает колоды. Запрос с save обновляет версию прогресса.
function doPost(e){
 const out=x=>ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON)
 try{
 const req=JSON.parse(e.postData.contents),p=props_().getProperties()
 if(!p.BOOK||!p.OWNER)throw Error()
 check_(req.auth,p)
 const lock=LockService.getScriptLock();lock.waitLock(5000)
 try{
 const ss=SpreadsheetApp.openById(p.BOOK)
 let prog=ss.getSheetByName('Progress')
 if(!prog){prog=ss.insertSheet('Progress');prog.appendRow(['Версия','Состояние тренировки'])}
 const row=prog.getRange('A2:B2'),[v,json]=row.getValues()[0]
 if(req.save){
 const data=JSON.stringify(req.save)
 if(data.length>49000||Number(v)!==req.version)return out({error:true})
 row.setValues([[Number(v)+1,data]]);SpreadsheetApp.flush()
 return out({version:Number(v)+1})
 }
 const sheet=ss.getSheetByName('Cards')
 const rows=sheet.getRange(2,1,Math.max(1,sheet.getLastRow()-1),5).getDisplayValues().map(r=>r.map(x=>x.trim())).filter(r=>r[0]&&r[1]&&r[2])
 const groups=new Map()
 for(const [name,...card] of rows){if(!groups.has(name))groups.set(name,[]);groups.get(name).push(card)}
 const decks=Array.from(groups)
 const keys=decks.map(([name,c])=>Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify([name,c.map(x=>x[0])]))))
 return out({decks,keys,version:Number(v),saved:json?JSON.parse(json):null})
 }finally{lock.releaseLock()}
 }catch(e){return out({error:true})}
}
