"use strict";
const $ = selector => document.querySelector(selector);
const info = $("#info");

// Без запуска из Telegram сайт показывает только демонстрационные карточки.
async function boot() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.has("tgWebAppData") && !params.has("tgWebAppVersion")) {
    info.innerHTML = 'Демо · <a href="README.md">Как создать свою копию</a>';
    if (location.hostname.endsWith(".github.io")) {
      const account = location.hostname.split(".")[0];
      const repo = location.pathname.split("/")[1] || location.hostname;
      info.querySelector("a").href = "https://github.com/" + account + "/" + repo + "#readme";
    }
    train(DEMO, [], null, () => {});
    return;
  }

  // Форк со скопированными настройками не должен отправлять данные старому серверу.
  const site = location.origin + location.pathname.replace(/index\.html$/, "");
  if (CONFIG.site !== site || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(CONFIG.api)) {
    info.textContent = "Проверь site и api в config.js своего форка.";
    return;
  }
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-web-app.js";
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  const tg = window.Telegram.WebApp;
  tg.ready();
  tg.expand();
  if (!tg.initData) throw Error("Telegram");
  // В новой версии данные входа нужны только для чтения колод.
  // Пока владелец не обновил Apps Script, поддерживаем прежний ответ без session.
  let session;
  async function request(extra = {}) {
    const payload = session ? {session, ...extra} : {auth: tg.initData, ...extra};
    const response = await fetch(CONFIG.api, {
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
      cache: "no-store",
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw Error("HTTP");
    const result = await response.json();
    if (result.error) throw Error("Access or conflict");
    return result;
  }

  const opened = await request();
  if (opened.setupId) {
    info.textContent = "Твой Telegram ID — " + opened.setupId + ". Если это твой проект, сохрани этот номер в свойстве OWNER в Apps Script и заново открой приложение.";
    return;
  }
  const {decks, keys, saved, version} = opened;
  session = opened.session;
  if (!decks.length) {
    info.textContent = "Заполни первые три столбца на листе Cards.";
    return;
  }
  info.textContent = "Колоды загружены";
  train(decks, keys, saved, saveQueue(request, version));
}

// Одновременно отправляем один запрос. При быстрых свайпах сохраняем последний снимок.
function saveQueue(request, version) {
  let pending, busy = false, failed = false;
  return async state => {
    if (failed) return;
    pending = JSON.parse(JSON.stringify(state));
    if (busy) return;
    busy = true;
    info.textContent = "Сохраняю…";
    try {
      while (pending) {
        const save = pending;
        pending = null;
        version = (await request({save, version})).version;
      }
      info.textContent = "Прогресс сохранён ✓";
    } catch {
      failed = true;
      info.textContent = "Прогресс не сохраняется. Открой приложение заново через бота.";
    } finally {
      busy = false;
    }
  };
}

function train(decks, keys, saved, save) {
  const card = $("#card"), dialog = $("dialog");
  const closeMenu = $("#closeMenu");
  if (closeMenu) closeMenu.onclick = () => dialog.close();
  const states = {};
  let current = 0, reverse = false, flipped = false, round;
  if (saved) {
    keys.forEach((key, i) => {
      const old = saved.keys.indexOf(key);
      if (old >= 0 && saved.states[old]) states[i] = saved.states[old];
    });
    current = Math.max(0, keys.indexOf(saved.keys[saved.k]));
    reverse = !!saved.rev;
  }
  const cards = () => decks[current][1];
  const indices = () => cards().map((_, i) => i);
  const finished = () => round.pos === round.deck.length;
  function start(deck) {
    round = states[current] = {deck, pos: 0, hist: [], miss: []};
    flipped = false;
  }
  function select(index) {
    current = index;
    flipped = false;
    round = states[index];
    if (!round) start(indices());
  }
  function render(changed = true) {
    const {pos, deck, miss} = round;
    const done = finished();
    const [title] = decks[current];
    const entry = cards()[deck[pos]];
    const side = Number(reverse !== flipped);
    $("h1").textContent = title;
    $("#topic").textContent = keys.length ? "Мои колоды" : "Демо · 5 карточек";
    $("#dir").textContent = reverse ? "RU ⇄ EN" : "EN ⇄ RU";
    $("#count").textContent = done ? "Раунд завершён" : "Карточка " + (pos+1) + " из " + deck.length;
    $("#undo").disabled = !pos;
    $("nav").replaceChildren(...deck.map((id, i) => {
      const bar = document.createElement("i");
      if (i < pos) bar.style.background = miss.includes(id) ? "#f5a38c" : "#82be58";
      if (i === pos) bar.style.background = "#574ada";
      return bar;
    }));
    card.classList.toggle("back", flipped);
    $("#lang").textContent = done ? "ИТОГИ" : side ? "RU" : "EN";
    $("#num").textContent = done ? "✓" : entry[2];
    $("strong").textContent = done ? "Знаю " + (pos-miss.length) + " из " + pos : entry[side];
    $("strong").style.fontSize = $("strong").textContent.length > 48 ? "clamp(21px,6vw,27px)" : "";
    $("em").textContent = done ? (miss.length ? "Повторить — " + miss.length : "Все фразы знакомы!") : flipped ? entry[3] : "";
    $("#hint").textContent = done ? "Начать заново ↻" : flipped ? "↻ Вернуться к фразе" : "↻ Коснись, чтобы перевернуть";
    $("#again").hidden = done && !miss.length;
    $("#again").textContent = done ? "Повторить " + miss.length : "← Повторить";
    $("#yes").textContent = done ? "Все заново" : "Знаю →";
    $("aside").textContent = done ? title : "Смахни карточку влево или вправо";
    if (changed) save({keys, states, k: current, rev: reverse});
  }

  function rate(known) {
    if (finished()) start(known ? indices() : round.miss);
    else {
      round.hist.push(known);
      if (!known) round.miss.push(round.deck[round.pos]);
      round.pos++;
      flipped = false;
    }
    render();
    card.animate([{opacity: .45, transform: "translateX(" + (known ? -22 : 22) + "px)"}, {}], 180);
  }
  $("#again").onclick = () => rate(false);
  $("#yes").onclick = () => rate(true);
  $("#dir").onclick = () => { reverse = !reverse; flipped = false; render(); };
  $("#undo").onclick = () => {
    if (!round.pos) return;
    if (!round.hist.pop()) round.miss.pop();
    round.pos--;
    flipped = false;
    render();
  };
  let x = null, dragged = false;
  card.onpointerdown = e => {
    x = e.clientX;
    dragged = false;
    card.setPointerCapture(e.pointerId);
  };
  card.onpointermove = e => {
    if (x === null || finished()) return;
    const d = e.clientX - x;
    card.style.transform = "translateX(" + d*.45 + "px) rotate(" + d*.04 + "deg)";
  };
  card.onpointercancel = () => { x = null; card.style.transform = ""; };
  card.onpointerup = e => {
    if (x === null) return;
    const d = e.clientX - x;
    card.onpointercancel();
    if (!finished() && Math.abs(d) > 55) {
      dragged = true;
      rate(d > 0);
    }
  };
  card.onclick = e => {
    if (dragged && e.detail) return;
    if (finished()) return rate(true);
    flipped = !flipped;
    render(false);
    card.animate([{transform:"scaleX(.78)"}, {}], 170);
  };
  function menu(title, items, choose) {
    dialog.querySelector("h1").textContent = title;
    $("#rows").replaceChildren();
    items.forEach(([label, hint], i) => {
      const row = document.createElement("p");
      const button = document.createElement("button");
      const note = document.createElement("span");
      button.textContent = label;
      note.textContent = hint;
      button.append(note);
      row.append(button);
      button.onclick = () => { dialog.close(); choose(i); };
      $("#rows").append(row);
    });
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  $("#list").onclick = () => menu("Колоды", decks.map(([name, list], i) => [
    name + (i === current ? " ✓" : ""), list.length + " карт. · " +
    (states[i]?.pos || 0) + " из " + (states[i]?.deck.length || list.length) + " в раунде"
  ]), i => { select(i); render(); });
  $("#browse").onclick = () => menu("Начать с фразы", cards(), i => {
    if (!round.pos || finished() || confirm("Начать новый раунд с этой фразы?")) {
      start(indices().slice(i).concat(indices().slice(0, i)));
      render();
    }
  });
  select(current);
  render(false);
  $("main").hidden = false;
}
boot().catch(() => {
  info.textContent = "Нет доступа или связи с таблицей. Открой приложение заново через меню своего бота.";
});
