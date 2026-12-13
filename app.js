const $ = (id) => document.getElementById(id);
const KEY = "only-us-v1";
const state = (() => {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
})();
state.messages ||= [];
state.moments ||= [];
state.names ||= ["Я", "Она"];

function persist(){ localStorage.setItem(KEY, JSON.stringify(state)); }
function escapeHTML(value){
  return String(value).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function renderMessages(){
  const root = $("messages");
  if(!state.messages.length){
    root.innerHTML = '<div class="empty-state">Здесь будут ваши сообщения.<br>Пока можно оставить первое.</div>';
    return;
  }
  root.innerHTML = state.messages.map(item => '<article class="message">'+escapeHTML(item.text)+'<time>'+escapeHTML(item.time)+'</time></article>').join("");
  root.scrollTop = root.scrollHeight;
}
function renderMoments(){
  $("momentCount").textContent = state.moments.length;
  const root = $("momentList");
  if(!state.moments.length){ root.innerHTML = '<div class="empty-state">Пока ни одного момента.<br>Самое время сохранить первый.</div>'; return; }
  root.innerHTML = state.moments.map(item => '<article class="moment-card"><h2>'+escapeHTML(item.title)+'</h2><p>'+escapeHTML(item.note)+'</p><time>'+escapeHTML(item.date)+'</time></article>').join("");
}
function renderNames(){
  $("nameOne").value = state.names[0];
  $("nameTwo").value = state.names[1];
  $("avatarOne").textContent = (state.names[0] || "Я").trim().charAt(0).toUpperCase() || "Я";
  $("avatarTwo").textContent = (state.names[1] || "♡").trim().charAt(0).toUpperCase() || "♡";
}
document.querySelectorAll(".nav-button").forEach(button => button.addEventListener("click", () => {
  const target = button.dataset.view;
  document.querySelectorAll(".view").forEach(view => view.classList.toggle("active", view.id === "view-"+target));
  document.querySelectorAll(".nav-button").forEach(nav => nav.classList.toggle("active", nav === button));
  location.hash = target;
}));
$("profileShortcut").addEventListener("click", () => document.querySelector('[data-view="us"]').click());
$("messageForm").addEventListener("submit", event => {
  event.preventDefault();
  const text = $("messageInput").value.trim();
  if(!text) return;
  state.messages.push({text, time:new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})});
  persist(); $("messageInput").value = ""; renderMessages();
});
$("momentForm").addEventListener("submit", event => {
  event.preventDefault();
  const title = $("momentTitle").value.trim();
  const note = $("momentNote").value.trim();
  if(!title && !note) return;
  state.moments.unshift({title:title || "Без названия",note,date:new Date().toLocaleDateString("ru-RU")});
  persist(); $("momentTitle").value = ""; $("momentNote").value = ""; renderMoments();
});
$("saveProfiles").addEventListener("click", () => {
  state.names = [$("nameOne").value.trim() || "Я", $("nameTwo").value.trim() || "Она"];
  persist(); renderNames();
  $("saveProfiles").textContent = "Сохранено";
  setTimeout(() => $("saveProfiles").textContent = "Сохранить имена", 1400);
});
if("serviceWorker" in navigator && location.protocol.startsWith("http")){
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(()=>{}));
}
renderMessages(); renderMoments(); renderNames();
