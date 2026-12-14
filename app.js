import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const $ = (id) => document.getElementById(id);
const KEY = "only-us-v1";
const state = (() => {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
})();
state.messages ||= [];
state.moments ||= [];
state.names ||= ["Я", "Она"];
state.profiles ||= [];
state.spaceId ||= null;

const config = window.ONLY_US_CONFIG || {};
const configured = Boolean(config.url && config.anonKey &&
  !config.url.includes("YOUR_") && !config.anonKey.includes("YOUR_"));
let supabase = null;
let currentUser = null;
let realtimeChannel = null;
let callChannel = null,callChannelReady=false,callSignalQueue=Promise.resolve(),peerConnection=null,localCallStream=null,remoteCallStream=null;
let activeCallId=null,activeCallKind=null,pendingCallOffer=null,queuedIceCandidates=[],pendingLocalIce=[],callSignalReadyForIce=false;

if (configured) {
  try { supabase = createClient(config.url, config.anonKey); }
  catch (error) { console.error("Supabase init failed", error); }
}

function persist(){ localStorage.setItem(KEY, JSON.stringify(state)); }
function escapeHTML(value){
  return String(value).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function setStatus(message){
  const gateStatus=$("connectionStatus");
  const appStatus=$("appConnectionStatus");
  if(gateStatus) gateStatus.textContent=message;
  if(appStatus) appStatus.textContent=message;
}
function setAuthScreen(signedIn){
  $("authGate").hidden=Boolean(signedIn);
  $("appShell").hidden=!Boolean(signedIn);
}
function renderMessages(){
  const root = $("messages");
  if(!state.messages.length){
    root.innerHTML = '<div class="empty-state">Здесь начнётся ваша переписка.<br>Напиши первое сообщение или дождись её приглашения.</div>';
    return;
  }
  const emojis=["❤️","😂","🥺","🔥"];
  root.innerHTML = state.messages.map(item => {
    const mine=item.userId===currentUser?.id;
    const sender=state.profiles.find(profile=>profile.user_id===item.userId);
    let media = "";
    if(item.mediaUrl && item.attachmentType === "image"){
      media = '<img class="message-media" loading="lazy" src="'+escapeHTML(item.mediaUrl)+'" alt="'+escapeHTML(item.attachmentName||"Фото")+'">';
    } else if(item.mediaUrl && item.attachmentType === "video"){
      media = '<video class="message-media message-media-video" controls playsinline preload="metadata" src="'+escapeHTML(item.mediaUrl)+'"></video>';
    } else if(item.mediaUrl && item.attachmentType === "audio"){
      media = '<audio class="message-media message-media-audio" controls preload="none" src="'+escapeHTML(item.mediaUrl)+'"></audio>';
    }
    const reactions=emojis.map(emoji=>{
      const users=item.reactions||[];
      const count=users.filter(reaction=>reaction.emoji===emoji).length;
      const mineReaction=users.some(reaction=>reaction.emoji===emoji&&reaction.user_id===currentUser?.id);
      return '<button class="reaction-button'+(mineReaction?' selected':'')+'" type="button" data-message-id="'+escapeHTML(item.id||"")+'" data-emoji="'+emoji+'" aria-label="Реакция '+emoji+'">'+emoji+(count?' <span>'+count+'</span>':'')+'</button>';
    }).join("");
    const senderLine=mine?'':'<p class="message-sender">'+escapeHTML(sender?.display_name||"Она")+'</p>';
    const caption=item.text?'<div class="message-caption">'+escapeHTML(item.text)+'</div>':'';
    return '<article class="message '+(mine?'mine':'theirs')+'">'+senderLine+caption+media+'<time>'+escapeHTML(item.time||"")+'</time><div class="message-reactions">'+reactions+'</div></article>';
  }).join("");
  root.scrollTop = root.scrollHeight;
}
function renderMoments(){
  $("momentCount").textContent = state.moments.length;
  const root = $("momentList");
  if(!state.moments.length){ root.innerHTML = '<div class="empty-state">Пока ни одного момента.<br>Самое время сохранить первый.</div>'; return; }
  root.innerHTML = state.moments.map(item => '<article class="moment-card">'+(item.photoUrl?'<img class="moment-photo" loading="lazy" src="'+escapeHTML(item.photoUrl)+'" alt="'+escapeHTML(item.photoName||item.title)+'">':"")+'<h2>'+escapeHTML(item.title)+'</h2><p>'+escapeHTML(item.note || "")+'</p><time>'+escapeHTML(item.date || "")+'</time></article>').join("");
}
function renderNames(){
  const own = state.profiles.find(profile => profile.user_id === currentUser?.id);
  const partner = state.profiles.find(profile => profile.user_id !== currentUser?.id);
  const ownName = own?.display_name || state.names[0] || "Я";
  const partnerName = partner?.display_name || "Она";
  $("chatTitle").textContent = partnerName;
  $("chatPartnerAvatar").textContent = partnerName.trim().charAt(0).toUpperCase() || "♡";
  $("nameOne").value = ownName;
  $("statusOne").value = own?.status || "";
  $("nameTwo").textContent = partnerName;
  $("statusTwo").textContent = partner?.status || "Пока не заполнила профиль";
  $("avatarOne").textContent = ownName.trim().charAt(0).toUpperCase() || "Я";
  $("avatarTwo").textContent = partnerName.trim().charAt(0).toUpperCase() || "♡";
}
async function loadProfiles(){
  if(!supabase || !currentUser || !state.spaceId) return;
  const {data,error}=await supabase.from("space_profiles")
    .select("user_id,display_name,status,updated_at")
    .eq("space_id",state.spaceId);
  if(error) throw error;
  state.profiles=data||[];
  if(!state.profiles.some(profile=>profile.user_id===currentUser.id)){
    const {data:created,error:createError}=await supabase.from("space_profiles")
      .insert({user_id:currentUser.id,space_id:state.spaceId,display_name:"Я",status:""})
      .select("user_id,display_name,status,updated_at").single();
    if(createError) throw createError;
    state.profiles.push(created);
  }
  renderNames();
}
function showView(target){
  document.querySelectorAll(".view").forEach(view=>{
    const active=view.id==="view-"+target;
    view.classList.toggle("active",active);
    view.hidden=false;
    view.setAttribute("aria-hidden",String(!active));
  });
  document.querySelectorAll(".nav-button").forEach(nav=>nav.classList.toggle("active",nav.dataset.view===target));
  if(target!=="settings")$("settingsShortcut")?.setAttribute("aria-expanded","false");
}
document.querySelectorAll(".nav-button").forEach(button => button.addEventListener("click", () => {
  showView(button.dataset.view);
  location.hash = button.dataset.view;
}));
$("profileShortcut").addEventListener("click", () => document.querySelector('[data-view="us"]').click());

async function loadRemoteData(){
  if(!supabase || !currentUser || !state.spaceId) return;
  const [messagesResult, momentsResult] = await Promise.all([
    supabase.from("messages").select("id,content,created_at,user_id,attachment_path,attachment_type,attachment_name,attachment_size").eq("space_id",state.spaceId).order("created_at",{ascending:true}).limit(300),
    supabase.from("moments").select("id,title,note,created_at,attachment_path,attachment_name").eq("space_id",state.spaceId).order("created_at",{ascending:false}).limit(100)
  ]);
  if(messagesResult.error) throw messagesResult.error;
  if(momentsResult.error) throw momentsResult.error;
  const messageIds=(messagesResult.data||[]).map(row=>row.id);
  let reactions=[];
  if(messageIds.length){
    const {data,error}=await supabase.from("message_reactions").select("message_id,user_id,emoji").in("message_id",messageIds);
    if(error) throw error;
    reactions=data||[];
  }
  state.messages = await Promise.all((messagesResult.data || []).map(async row => {
    let mediaUrl = "";
    if(row.attachment_path){
      const {data,error}=await supabase.storage.from("only-us-media").createSignedUrl(row.attachment_path,3600);
      if(!error) mediaUrl=data.signedUrl;
    }
    return {
      id:row.id,text:row.content,time:new Date(row.created_at).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}),
      userId:row.user_id,mediaUrl,attachmentType:row.attachment_type,attachmentName:row.attachment_name,attachmentSize:row.attachment_size,
      reactions:reactions.filter(reaction=>reaction.message_id===row.id)
    };
  }));
  state.moments = await Promise.all((momentsResult.data || []).map(async row => {
    let photoUrl="";
    if(row.attachment_path){const {data,error}=await supabase.storage.from("only-us-media").createSignedUrl(row.attachment_path,3600);if(!error)photoUrl=data.signedUrl;}
    return {id:row.id,title:row.title,note:row.note||"",date:new Date(row.created_at).toLocaleDateString("ru-RU"),photoUrl,photoName:row.attachment_name||""};
  }));
  persist(); renderMessages(); renderMoments();
}
function subscribeRealtime(){
  if(!supabase || !state.spaceId) return;
  if(realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase.channel("only-us-"+state.spaceId)
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"messages",filter:"space_id=eq."+state.spaceId},async()=>{
      try { await loadRemoteData(); } catch(error) { setStatus("Не удалось обновить чат: "+error.message); }
    })
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"moments",filter:"space_id=eq."+state.spaceId},async payload=>{
      const row=payload.new;
      if(!state.moments.some(item=>item.id===row.id)){
        let photoUrl="";if(row.attachment_path){const {data}=await supabase.storage.from("only-us-media").createSignedUrl(row.attachment_path,3600);photoUrl=data?.signedUrl||"";}
        state.moments.unshift({id:row.id,title:row.title,note:row.note||"",date:new Date(row.created_at).toLocaleDateString("ru-RU"),photoUrl,photoName:row.attachment_name||""});
        persist();renderMoments();
      }
    })
    .on("postgres_changes",{event:"*",schema:"public",table:"space_profiles",filter:"space_id=eq."+state.spaceId},async()=>{
      try { await loadProfiles(); } catch(error) { setStatus("Не удалось обновить профили: "+error.message); }
    })
    .on("postgres_changes",{event:"*",schema:"public",table:"message_reactions",filter:"space_id=eq."+state.spaceId},async()=>{
      try { await loadRemoteData(); } catch(error) { setStatus("Не удалось обновить реакции: "+error.message); }
    }).subscribe();
}
async function sendCallSignal(event,payload={}){
  if(!supabase||!currentUser||!state.spaceId||!callChannelReady)throw new Error("Канал звонка ещё подключается. Попробуй через пару секунд.");
  const {error}=await supabase.from("call_signals").insert({
    space_id:state.spaceId,sender_id:currentUser.id,event,
    payload:{...payload,callId:activeCallId}
  });
  if(error)throw error;
}
async function handleCallSignal(row){
  if(!row||row.sender_id===currentUser?.id)return;
  const payload=row.payload||{},event=row.event;
  try{
    if(!payload.callId)return;
    if(event==="call-offer"){
      if(!["audio","video"].includes(payload.kind)||peerConnection||pendingCallOffer)return;
      pendingCallOffer={...payload,callId:payload.callId};
      activeCallId=payload.callId;activeCallKind=payload.kind;
      setCallMediaLayout(payload.kind);
      showCallPanel(payload.kind==="video"?"Входящий видеозвонок":"Входящий аудиозвонок");
      $("acceptCallButton").hidden=false;$("declineCallButton").hidden=false;$("endCallButton").hidden=true;
      $("audioCallButton").disabled=true;$("videoCallButton").disabled=true;
    }else if(event==="call-answer"){
      if(payload.callId!==activeCallId||!peerConnection)return;
      await peerConnection.setRemoteDescription(payload.description);
      await drainIceCandidates();
      $("callStatus").textContent="Собеседник ответил. Соединяем…";
    }else if(event==="call-ice"){
      if(payload.callId!==activeCallId||!payload.candidate)return;
      if(peerConnection?.remoteDescription){try{await peerConnection.addIceCandidate(payload.candidate);}catch(error){console.warn("ICE candidate rejected",error);}}
      else queuedIceCandidates.push(payload.candidate);
    }else if(event==="call-reject"){
      if(payload.callId===activeCallId){await closeCall(false);setStatus("Звонок отклонён.");}
    }else if(event==="call-hangup"){
      if(payload.callId===activeCallId){await closeCall(false);setStatus("Собеседник завершил звонок.");}
    }
  }catch(error){setStatus("Ошибка сигнала звонка: "+error.message);}
  finally{await supabase.from("call_signals").delete().eq("id",row.id);}
}
function showCallPanel(status){
  $("callPanel").hidden=false;
  $("callStatus").textContent=status;
}
function setCallMediaLayout(kind){
  $("localCallVideo").hidden=kind!=="video";
  $("remoteCallVideo").hidden=kind!=="video";
  $("remoteCallAudio").hidden=kind!=="audio";
}
async function closeCall(sendSignal=false,eventName="call-hangup"){
  if(sendSignal&&activeCallId&&callChannelReady){
    try{await sendCallSignal(eventName,{});}catch(error){console.warn("Call signal failed",error);}
  }
  if(peerConnection){peerConnection.onicecandidate=null;peerConnection.ontrack=null;peerConnection.close();peerConnection=null;}
  localCallStream?.getTracks().forEach(track=>track.stop());localCallStream=null;
  remoteCallStream=null;queuedIceCandidates=[];pendingLocalIce=[];callSignalReadyForIce=false;pendingCallOffer=null;activeCallId=null;activeCallKind=null;
  $("localCallVideo").srcObject=null;$("remoteCallVideo").srcObject=null;$("remoteCallAudio").srcObject=null;
  $("callPanel").hidden=true;
  $("acceptCallButton").hidden=true;$("declineCallButton").hidden=true;$("endCallButton").hidden=true;
  $("audioCallButton").disabled=false;$("videoCallButton").disabled=false;
}
async function drainIceCandidates(){
  if(!peerConnection?.remoteDescription)return;
  const queued=queuedIceCandidates.splice(0);
  for(const candidate of queued){try{await peerConnection.addIceCandidate(candidate);}catch(error){console.warn("ICE candidate rejected",error);}}
}
async function createCallPeerConnection(){
  peerConnection=new RTCPeerConnection({iceServers:[
    {urls:"stun:stun.l.google.com:19302"},
    {urls:"stun:stun1.l.google.com:19302"}
  ]});
  localCallStream.getTracks().forEach(track=>peerConnection.addTrack(track,localCallStream));
  peerConnection.onicecandidate=event=>{
    if(!event.candidate||!activeCallId)return;
    const candidate=event.candidate.toJSON();
    if(!callSignalReadyForIce){pendingLocalIce.push(candidate);return;}
    sendCallSignal("call-ice",{candidate}).catch(error=>setStatus("Проблема с передачей сетевых данных звонка: "+error.message));
  };
  peerConnection.ontrack=event=>{
    if(!remoteCallStream)remoteCallStream=new MediaStream();
    if(!remoteCallStream.getTracks().some(track=>track.id===event.track.id))remoteCallStream.addTrack(event.track);
    $("remoteCallVideo").srcObject=remoteCallStream;
    $("remoteCallAudio").srcObject=remoteCallStream;
  };
  peerConnection.onconnectionstatechange=()=>{
    const stateName=peerConnection?.connectionState;
    if(stateName==="connected")$("callStatus").textContent=activeCallKind==="video"?"Видеозвонок · подключено":"Аудиозвонок · подключено";
    if(stateName==="failed")$("callStatus").textContent="Не удалось соединиться. Проверьте интернет или попробуйте ещё раз.";
  };
}
async function getCallMedia(kind){
  if(!navigator.mediaDevices?.getUserMedia)throw new Error("Браузер не поддерживает доступ к камере и микрофону.");
  return navigator.mediaDevices.getUserMedia({audio:true,video:kind==="video"?{facingMode:"user"}:false});
}
async function startCall(kind){
  if(!supabase||!currentUser||!state.spaceId){setStatus("Для звонка оба участника должны войти в общее пространство.");return;}
  if(!callChannelReady){setStatus("Подключаю канал звонка. Подожди пару секунд и нажми ещё раз.");return;}
  if(peerConnection||pendingCallOffer){setStatus("Сначала заверши текущий звонок.");return;}
  try{
    activeCallId=crypto.randomUUID();activeCallKind=kind;
    localCallStream=await getCallMedia(kind);
    $("localCallVideo").srcObject=localCallStream;
    setCallMediaLayout(kind);showCallPanel(kind==="video"?"Видеозвонок · вызываем…":"Аудиозвонок · вызываем…");
    $("endCallButton").hidden=false;$("audioCallButton").disabled=true;$("videoCallButton").disabled=true;
    await createCallPeerConnection();
    const offer=await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    await sendCallSignal("call-offer",{kind,description:peerConnection.localDescription.toJSON()});
    callSignalReadyForIce=true;
    for(const candidate of pendingLocalIce.splice(0))await sendCallSignal("call-ice",{candidate});
  }catch(error){await closeCall(false);setStatus("Не удалось начать звонок: "+error.message);}
}
async function acceptIncomingCall(){
  if(!pendingCallOffer)return;
  const offer=pendingCallOffer;
  try{
    activeCallId=offer.callId;activeCallKind=offer.kind;
    localCallStream=await getCallMedia(activeCallKind);
    $("localCallVideo").srcObject=localCallStream;setCallMediaLayout(activeCallKind);
    $("acceptCallButton").hidden=true;$("declineCallButton").hidden=true;$("endCallButton").hidden=false;
    $("callStatus").textContent=activeCallKind==="video"?"Подключаем видеозвонок…":"Подключаем аудиозвонок…";
    await createCallPeerConnection();
    await peerConnection.setRemoteDescription(offer.description);
    await drainIceCandidates();
    const answer=await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    await sendCallSignal("call-answer",{description:peerConnection.localDescription.toJSON()});
    callSignalReadyForIce=true;
    for(const candidate of pendingLocalIce.splice(0))await sendCallSignal("call-ice",{candidate});
  }catch(error){await closeCall(true,"call-reject");setStatus("Не удалось принять звонок: "+error.message);}
}
async function setupCallChannel(){
  if(!supabase||!currentUser||!state.spaceId)return;
  if(callChannel)await supabase.removeChannel(callChannel);
  callChannelReady=false;
  callChannel=supabase.channel("only-us-call-"+state.spaceId)
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"call_signals",filter:"space_id=eq."+state.spaceId},payload=>{
      callSignalQueue=callSignalQueue.then(()=>handleCallSignal(payload.new)).catch(error=>setStatus("Ошибка звонка: "+error.message));
    })
    .subscribe(status=>{
      callChannelReady=status==="SUBSCRIBED";
      if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")setStatus("Не удалось подключить канал звонка. Проверь подключение к Supabase Realtime.");
      if(status==="SUBSCRIBED"){
        supabase.from("call_signals").delete().eq("space_id",state.spaceId).lt("created_at",new Date(Date.now()-5*60*1000).toISOString()).then(()=>{});
      }
    });
}
$("audioCallButton").addEventListener("click",()=>startCall("audio"));
$("videoCallButton").addEventListener("click",()=>startCall("video"));
$("acceptCallButton").addEventListener("click",acceptIncomingCall);
$("declineCallButton").addEventListener("click",async()=>{await closeCall(true,"call-reject");setStatus("Входящий звонок отклонён.");});
$("endCallButton").addEventListener("click",async()=>{await closeCall(true);setStatus("Звонок завершён.");});

async function refreshAccount(){
  if(!configured || !supabase){
    setStatus("Supabase пока не подключён.");
    setAuthScreen(false);
    $("setupHint").textContent = "Подключение к серверу не настроено.";
    return;
  }
  const {data:{session}} = await supabase.auth.getSession();
  currentUser = session?.user || null;
  setAuthScreen(Boolean(currentUser));
  $("spacePanel").hidden = !currentUser;
  $("spaceHomeStatus").hidden = !currentUser;
  $("setupHint").textContent = currentUser ? "Аккаунт подключён. Создай пространство или введи код приглашения второго участника." : "Можно создать аккаунт по электронной почте. Если включено подтверждение почты, сначала подтверди адрес из письма.";
  if(!currentUser){
    if(realtimeChannel){ await supabase.removeChannel(realtimeChannel); realtimeChannel = null; }
    if(callChannel){ await supabase.removeChannel(callChannel); callChannel = null; callChannelReady=false; }
    await closeCall(false);
    $("spaceGate").hidden = true;
    $("appShell").classList.remove("space-onboarding");
    state.spaceId = null;
    state.messages = [];
    state.moments = [];
    state.profiles = [];
    persist(); renderMessages(); renderMoments(); renderNames();
    $("chatNotice").textContent = "Войди в аккаунт, чтобы открыть общее пространство и переписку.";
    setStatus("Подключение к Supabase установлено. Войди или создай аккаунт.");
    return;
  }
  $("signedInAs").textContent = "Вошли как: "+currentUser.email;
  $("gateOwnName").textContent = currentUser.user_metadata?.full_name || currentUser.email || "Твой аккаунт";
  $("gateOwnAvatar").textContent = (currentUser.user_metadata?.full_name || currentUser.email || "Я").trim().charAt(0).toUpperCase();
  const {data:membership,error} = await supabase.from("space_members").select("space_id").eq("user_id",currentUser.id).limit(1).maybeSingle();
  if(error) { setStatus("Аккаунт подключён, но не удалось проверить пространство: "+error.message); return; }
  state.spaceId = membership?.space_id || null; persist();
  // До подключения пространства показываем только экран создания/входа.
  $("spaceGate").hidden = Boolean(state.spaceId);
  $("appShell").classList.toggle("space-onboarding", !state.spaceId);
  if(state.spaceId){
    const {count:memberCount,error:memberCountError}=await supabase.from("space_members").select("user_id",{count:"exact",head:true}).eq("space_id",state.spaceId);
    const members=memberCountError?1:(memberCount||1);
    $("chatPartnerStatus").textContent=members>=2?"Приватный диалог · 2 участника":"Ты пока один здесь · ждём второго участника";
    const {data:spaceInfo,error:spaceInfoError}=await supabase.from("spaces").select("invite_code").eq("id",state.spaceId).single();
    if(spaceInfoError){setStatus("Пространство найдено, но не удалось получить код приглашения: "+spaceInfoError.message);}
    else {$("spaceInviteCodeValue").textContent=spaceInfo.invite_code||"Код недоступен";$("spaceInviteCodePanel").hidden=false;}
    $("spaceHomeEyebrow").textContent = "ONLY US · ПОДКЛЮЧЕНО";
    $("spaceHomeTitle").textContent = "Ты уже в нашем пространстве";
    $("spaceHomeDetail").textContent = "Код приглашения для второго участника: "+($("spaceInviteCodeValue").textContent||"загружается…");
    $("chatNotice").textContent = "Общее пространство подключено. Новые сообщения синхронизируются между участниками.";
    setStatus("Общее пространство подключено. Код приглашения доступен в блоке аккаунта.");
    $("createSpaceForm").hidden = true;
    $("joinSpaceForm").hidden = true;
    await loadRemoteData(); await loadProfiles();
    $("chatPartnerStatus").textContent=members>=2?"Приватный диалог · 2 участника":"Ты пока один здесь · ждём второго участника";
    subscribeRealtime(); await setupCallChannel();
  } else {
    $("spaceInviteCodePanel").hidden = true;
    state.messages = [];
    state.moments = [];
    state.profiles = [];
    persist(); renderMessages(); renderMoments(); renderNames();
    $("spaceHomeEyebrow").textContent = "ONLY US · АККАУНТ ПОДКЛЮЧЁН";
    $("spaceHomeTitle").textContent = "Пространство ещё не подключено";
    $("spaceHomeDetail").textContent = "Создай новое пространство или введи код приглашения, чтобы присоединиться.";
    $("chatNotice").textContent = "Создай пространство или введи код приглашения второго участника, чтобы начать общую переписку.";
    setStatus("Аккаунт готов. Создай пространство или введи код приглашения.");
    $("createSpaceForm").hidden = false;
    $("joinSpaceForm").hidden = false;
  }
}
$("googleSignInButton").addEventListener("click",async()=>{
  if(!supabase){setStatus("Подключение к серверу не настроено.");return;}
  const button=$("googleSignInButton");
  button.disabled=true;
  setStatus("Открываем безопасный вход через Google…");
  try{
    const {error}=await supabase.auth.signInWithOAuth({
      provider:"google",
      options:{
        redirectTo:window.location.origin+window.location.pathname,
        queryParams:{prompt:"select_account"}
      }
    });
    if(error){
      setStatus("Вход через Google пока не настроен в Supabase: "+error.message);
      button.disabled=false;
    }
  }catch(error){
    setStatus("Не удалось начать вход через Google: "+(error?.message||"ошибка подключения."));
    button.disabled=false;
  }
});

$("authForm").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!supabase) return;
  const email=$("authEmail").value.trim(),password=$("authPassword").value;
  setStatus("Проверяем данные для входа…");
  try{
    const {error}=await supabase.auth.signInWithPassword({email,password});
    if(error){setStatus("Не удалось войти: "+error.message);return;}
    await refreshAccount();
  }catch(error){setStatus("Ошибка входа: "+(error?.message||"не удалось связаться с сервером."));}
});
$("signUpButton").addEventListener("click",async()=>{
  if(!supabase) return;
  const email=$("authEmail").value.trim(),password=$("authPassword").value;
  if(!email || password.length<6){setStatus("Укажи почту и пароль не короче 6 символов.");return;}
  setStatus("Создаём аккаунт…");
  try{
    const {data,error}=await supabase.auth.signUp({
      email,password,
      options:{emailRedirectTo:window.location.origin+window.location.pathname}
    });
    if(error){setStatus("Не удалось создать аккаунт: "+error.message);return;}
    setStatus(data.session ? "Аккаунт создан. Теперь войди." : "Запрос обработан. Если адрес новый, проверь почту. Если аккаунт уже существует, используй вход.");
  }catch(error){setStatus("Ошибка регистрации: "+(error?.message||"не удалось связаться с сервером."));}
});

$("resendConfirmationButton").addEventListener("click",async()=>{
  if(!supabase)return;
  const email=$("authEmail").value.trim();
  if(!email){setStatus("Сначала укажи электронную почту.");$("authEmail").focus();return;}
  const button=$("resendConfirmationButton");
  button.disabled=true;
  setStatus("Запрашиваем новое письмо подтверждения…");
  try{
    const {error}=await supabase.auth.resend({
      type:"signup",
      email,
      options:{emailRedirectTo:window.location.origin+window.location.pathname}
    });
    if(error){
      const message=error.message||"не удалось отправить письмо.";
      setStatus(message.toLowerCase().includes("rate")||message.includes("429")
        ?"Сработал лимит отправки писем. Подожди немного и попробуй один раз позже."
        :"Не удалось отправить письмо: "+message);
      button.disabled=false;
      return;
    }
    setStatus("Запрос принят. Если аккаунт ещё не подтверждён, письмо отправлено. Проверь «Входящие», «Спам» и «Промоакции».");
    window.setTimeout(()=>{button.disabled=false;},60000);
  }catch(error){
    setStatus("Ошибка отправки письма: "+(error?.message||"не удалось связаться с сервером."));
    button.disabled=false;
  }
});
$("createSpaceForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const button=$("createSpaceForm").querySelector('button[type="submit"]');
  button.disabled=true;setStatus("Создаём ваше пространство…");
  try{
    const {data,error}=await supabase.rpc("create_our_space");
    if(error)throw error;
    state.spaceId=data;persist();await refreshAccount();
    setStatus("Пространство создано. Код приглашения показан в блоке аккаунта.");
  }catch(error){setStatus("Не удалось создать пространство: "+(error?.message||"ошибка подключения."));}
  finally{button.disabled=false;}
});
$("joinSpaceForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const code=$("inviteCode").value.trim().toUpperCase();
  if(!code){setStatus("Введи код приглашения.");return;}
  const {data,error}=await supabase.rpc("join_our_space",{p_invite_code:code});
  if(error){setStatus("Не удалось присоединиться: "+error.message);return;}
  state.spaceId=data;persist();await refreshAccount();
});
$("signOutButton").addEventListener("click",async()=>{
  if(realtimeChannel) await supabase.removeChannel(realtimeChannel);
  await closeCall(false);
  if(callChannel) await supabase.removeChannel(callChannel);
  callChannel=null;callChannelReady=false;
  await supabase.auth.signOut();state.spaceId=null;state.messages=[];state.moments=[];persist();
  renderMessages();renderMoments();await refreshAccount();
});
$("messages").addEventListener("click",async event=>{
  const button=event.target.closest(".reaction-button");
  if(!button) return;
  if(!supabase||!currentUser||!state.spaceId){setStatus("Реакции синхронизируются после входа в общее пространство.");return;}
  const messageId=button.dataset.messageId,emoji=button.dataset.emoji;
  if(!messageId||!["❤️","😂","🥺","🔥"].includes(emoji)) return;
  button.disabled=true;
  const existing=state.messages.find(message=>message.id===messageId)?.reactions||[];
  const already=existing.some(reaction=>reaction.emoji===emoji&&reaction.user_id===currentUser.id);
  let result;
  if(already){
    result=await supabase.from("message_reactions").delete()
      .eq("message_id",messageId).eq("user_id",currentUser.id).eq("emoji",emoji);
  } else {
    result=await supabase.from("message_reactions").insert({
      message_id:messageId,space_id:state.spaceId,user_id:currentUser.id,emoji
    });
  }
  if(result.error){setStatus("Не удалось поставить реакцию: "+result.error.message);button.disabled=false;return;}
  await loadRemoteData();
});
let recordingMode="audio",activeRecorder=null,recordingStream=null,recordingChunks=[],recordingTimer=null,recordingStarting=false,recordingFailure=null;
function stopRecordingStream(){
  recordingStream?.getTracks().forEach(track=>{try{track.stop();}catch(error){console.warn("Media track cleanup failed",error);}});
  recordingStream=null;
}
function resetRecordingControls(){
  recordingStarting=false;
  $("recordButton").disabled=Boolean(selectedAttachment);
  $("recordModeToggle").disabled=Boolean(selectedAttachment);
  $("recordButton").textContent="Записать";
}
$("recordModeToggle").addEventListener("click",()=>{
  if(recordingStarting||activeRecorder?.state==="recording"||selectedAttachment)return;
  recordingMode=recordingMode==="audio"?"video":"audio";
  $("recordModeToggle").textContent=recordingMode==="audio"?"🎙 Голосовое":"◉ Видеокружок";
});
$("recordButton").addEventListener("click",async()=>{
  if(recordingStarting)return;
  if(activeRecorder?.state==="recording"){
    try{activeRecorder.stop();}catch(error){setStatus("Не удалось остановить запись: "+error.message);}
    return;
  }
  if(selectedAttachment)return;
  if(!supabase||!currentUser||!state.spaceId){setStatus("Сначала войди в аккаунт и подключись к общему пространству.");return;}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){setStatus("Запись не поддерживается этим браузером. Обнови Chrome или Safari.");return;}
  const mode=recordingMode;
  recordingStarting=true;
  $("recordButton").disabled=true;
  $("recordModeToggle").disabled=true;
  $("recordPreview").hidden=false;
  $("recordPreview").textContent=mode==="video"?"Запрашиваю доступ к камере и микрофону…":"Запрашиваю доступ к микрофону…";
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:mode==="video"?{facingMode:"user",width:{ideal:480},height:{ideal:480}}:false});
    recordingStream=stream;
    const candidates=mode==="video"
      ?["video/webm;codecs=vp8,opus","video/webm","video/mp4"]
      :["audio/webm;codecs=opus","audio/webm","audio/mp4","audio/ogg;codecs=opus"];
    const mimeType=candidates.find(type=>MediaRecorder.isTypeSupported(type))||"";
    const recorder=new MediaRecorder(stream,mimeType?{mimeType}:undefined);
    activeRecorder=recorder;
    recordingChunks=[];
    recordingFailure=null;
    recorder.ondataavailable=event=>{if(event.data?.size)recordingChunks.push(event.data);};
    recorder.onerror=event=>{
      recordingFailure=event.error||new Error("Ошибка записи медиа.");
      clearTimeout(recordingTimer);
      try{if(recorder.state!=="inactive")recorder.stop();}catch(error){console.warn("Recorder stop after error failed",error);}
      setStatus("Во время записи произошла ошибка: "+recordingFailure.message);
    };
    recorder.onstop=()=>{
      clearTimeout(recordingTimer);
      const type=recorder.mimeType||recordingChunks[0]?.type||(mode==="video"?"video/webm":"audio/webm");
      const blob=new Blob(recordingChunks,{type});
      stopRecordingStream();
      if(activeRecorder===recorder)activeRecorder=null;
      resetRecordingControls();
      if(recordingFailure){recordingChunks=[];return;}
      if(!blob.size){setStatus("Запись пустая. Проверь разрешения и попробуй ещё раз.");return;}
      const ext=type.includes("mp4")?"mp4":type.includes("ogg")?"ogg":"webm";
      selectedAttachment=new File([blob],(mode==="video"?"videocircle-":"voice-")+Date.now()+"."+ext,{type,lastModified:Date.now()});
      renderAttachmentPreview(selectedAttachment,{recorded:true});
      $("recordPreview").hidden=false;
      $("recordPreview").textContent="Запись готова. Прослушай или просмотри её перед отправкой.";
    };
    recorder.start(250);
    recordingStarting=false;
    $("recordButton").disabled=false;
    $("recordButton").textContent="Остановить";
    $("recordPreview").textContent=mode==="video"?"● Идёт запись видеокружка · максимум 60 секунд":"● Идёт запись голосового · максимум 120 секунд";
    recordingTimer=setTimeout(()=>{if(activeRecorder===recorder&&recorder.state==="recording")recorder.stop();},mode==="video"?60000:120000);
  }catch(error){
    clearTimeout(recordingTimer);
    stopRecordingStream();
    activeRecorder=null;
    resetRecordingControls();
    $("recordPreview").hidden=true;
    setStatus("Не удалось включить камеру или микрофон: "+(error?.message||"доступ запрещён или устройство недоступно."));
  }
});
let selectedAttachment=null,attachmentPreviewUrl=null;
function clearAttachmentSelection(){
  if(attachmentPreviewUrl){URL.revokeObjectURL(attachmentPreviewUrl);attachmentPreviewUrl=null;}
  selectedAttachment=null;
  $("recordButton").disabled=false;
  $("recordModeToggle").disabled=false;
  $("attachmentInput").value="";
  $("attachmentPreview").replaceChildren();
  $("attachmentPreview").hidden=true;
}
function renderAttachmentPreview(file,{recorded=false}={}){
  const panel=$("attachmentPreview");
  if(attachmentPreviewUrl){URL.revokeObjectURL(attachmentPreviewUrl);attachmentPreviewUrl=null;}
  panel.replaceChildren();
  panel.hidden=false;
  $("recordButton").disabled=true;
  $("recordModeToggle").disabled=true;
  const title=document.createElement("p");
  title.className="attachment-preview-title";
  title.textContent=(recorded?(recordingMode==="video"?"Видеокружок готов":"Голосовое готово"):"Прикреплён файл")+" · "+file.name+" · "+(file.size/1024/1024).toFixed(1)+" МБ";
  panel.append(title);
  if(file.type.startsWith("audio/")||file.type.startsWith("video/")||file.type.startsWith("image/")){
    attachmentPreviewUrl=URL.createObjectURL(file);
    const media=document.createElement(file.type.startsWith("video/")?"video":file.type.startsWith("audio/")?"audio":"img");
    media.className="attachment-preview-media";
    media.src=attachmentPreviewUrl;
    if(media instanceof HTMLMediaElement){media.controls=true;media.playsInline=true;}
    if(media.tagName==="IMG")media.alt="Предпросмотр вложения";
    panel.append(media);
  }
  const actions=document.createElement("div");
  actions.className="attachment-preview-actions";
  if(recorded){
    const send=document.createElement("button");
    send.type="button";send.className="attachment-preview-send";send.textContent="Отправить";
    send.addEventListener("click",()=> $("messageForm").requestSubmit());
    actions.append(send);
    const retake=document.createElement("button");
    retake.type="button";retake.textContent="Перезаписать";
    retake.addEventListener("click",()=>{
      clearAttachmentSelection();
      $("recordPreview").hidden=true;
      $("recordButton").click();
    });
    actions.append(retake);
  }
  const cancel=document.createElement("button");
  cancel.type="button";cancel.textContent=recorded?"Удалить запись":"Убрать файл";
  cancel.addEventListener("click",clearAttachmentSelection);
  actions.append(cancel);
  panel.append(actions);
}
$("attachmentInput").addEventListener("change",()=>{
  const file=$("attachmentInput").files?.[0]||null;
  if(!file){clearAttachmentSelection();return;}
  if(file.size>50*1024*1024){
    setStatus("Файл слишком большой. Максимум 50 МБ.");
    clearAttachmentSelection();return;
  }
  const allowed=["image/jpeg","image/png","image/webp","image/gif","video/mp4","video/webm","audio/mpeg","audio/ogg","audio/webm","audio/mp4","audio/wav","audio/x-wav","audio/aac"];
  if(!allowed.includes(file.type)){
    setStatus("Этот формат пока не поддерживается.");
    clearAttachmentSelection();return;
  }
  selectedAttachment=file;
  renderAttachmentPreview(file);
});
$("messageForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const text=$("messageInput").value.trim();
  if(!text&&!selectedAttachment) return;
  if(selectedAttachment && (!supabase||!currentUser||!state.spaceId)){
    setStatus("Чтобы отправлять файлы, войди и подключись к общему пространству.");
    return;
  }
  if(supabase && currentUser && state.spaceId){
    let attachment_path=null,attachment_type=null;
    if(selectedAttachment){
      const file=selectedAttachment;
      attachment_type=file.type.startsWith("image/")?"image":file.type.startsWith("video/")?"video":"audio";
      const extension=(file.name.split(".").pop()||"bin").toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,8)||"bin";
      attachment_path=state.spaceId+"/"+currentUser.id+"/"+crypto.randomUUID()+"."+extension;
      const {error:uploadError}=await supabase.storage.from("only-us-media").upload(attachment_path,file,{contentType:file.type,upsert:false});
      if(uploadError){setStatus("Не удалось загрузить файл: "+uploadError.message);return;}
    }
    const {error}=await supabase.from("messages").insert({
      space_id:state.spaceId,user_id:currentUser.id,content:text||(selectedAttachment?.name||"Вложение"),
      attachment_path,attachment_type,attachment_name:selectedAttachment?.name||null,attachment_size:selectedAttachment?.size||null
    });
    if(error){
      if(attachment_path) await supabase.storage.from("only-us-media").remove([attachment_path]);
      setStatus("Сообщение не отправлено: "+error.message);return;
    }
    await loadRemoteData();
  } else {
    state.messages.push({text,time:new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})});
    persist();renderMessages();
  }
  $("messageInput").value="";
  clearAttachmentSelection();
  $("recordPreview").hidden=true;
});
let selectedMomentPhoto=null;
$("momentPhotoInput").addEventListener("change",()=>{
  const file=$("momentPhotoInput").files?.[0]||null;
  if(!file){selectedMomentPhoto=null;$("momentPhotoPreview").hidden=true;return;}
  if(!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)){setStatus("Выбери изображение JPG, PNG, WEBP или GIF.");$("momentPhotoInput").value="";return;}
  if(file.size>50*1024*1024){setStatus("Фото слишком большое. Максимум 50 МБ.");$("momentPhotoInput").value="";return;}
  selectedMomentPhoto=file;$("momentPhotoPreview").hidden=false;$("momentPhotoPreview").textContent="Прикреплено: "+file.name+" · "+(file.size/1024/1024).toFixed(1)+" МБ";
});
$("momentForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const title=$("momentTitle").value.trim(),note=$("momentNote").value.trim();
  if(!title&&!note&&!selectedMomentPhoto)return;
  if(selectedMomentPhoto&&(!supabase||!currentUser||!state.spaceId)){setStatus("Чтобы прикрепить фото к моменту, войди в общее пространство.");return;}
  if(supabase&&currentUser&&state.spaceId){
    let attachment_path=null;
    if(selectedMomentPhoto){
      const file=selectedMomentPhoto;
      const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,8)||"jpg";
      attachment_path=state.spaceId+"/"+currentUser.id+"/moments/"+crypto.randomUUID()+"."+ext;
      const {error:uploadError}=await supabase.storage.from("only-us-media").upload(attachment_path,file,{contentType:file.type,upsert:false});
      if(uploadError){setStatus("Не удалось загрузить фото: "+uploadError.message);return;}
    }
    const {error}=await supabase.from("moments").insert({space_id:state.spaceId,user_id:currentUser.id,title:title||"Без названия",note,attachment_path,attachment_name:selectedMomentPhoto?.name||null});
    if(error){if(attachment_path)await supabase.storage.from("only-us-media").remove([attachment_path]);setStatus("Момент не сохранён: "+error.message);return;}
    await loadRemoteData();
  }else{
    state.moments.unshift({title:title||"Без названия",note,date:new Date().toLocaleDateString("ru-RU")});
    persist();renderMoments();
  }
  $("momentTitle").value="";$("momentNote").value="";$("momentPhotoInput").value="";selectedMomentPhoto=null;$("momentPhotoPreview").hidden=true;
});
$("saveProfiles").addEventListener("click",async()=>{
  const display_name=$("nameOne").value.trim()||"Я";
  const status=$("statusOne").value.trim();
  if(supabase && currentUser && state.spaceId){
    const {data,error}=await supabase.from("space_profiles")
      .upsert({user_id:currentUser.id,space_id:state.spaceId,display_name,status},{onConflict:"user_id"})
      .select("user_id,display_name,status,updated_at").single();
    if(error){setStatus("Не удалось сохранить профиль: "+error.message);return;}
    state.profiles=state.profiles.filter(profile=>profile.user_id!==currentUser.id);
    state.profiles.push(data);
    renderNames();
    setStatus("Профиль сохранён и доступен второму участнику.");
  } else {
    state.names[0]=display_name;
    persist();
    $("avatarOne").textContent=display_name.charAt(0).toUpperCase()||"Я";
    $("profileHint").textContent="Имя сохранено на этом устройстве. Чтобы поделиться профилем, сначала подключи общее пространство.";
  }
  $("saveProfiles").textContent="Сохранено";
  setTimeout(()=>$("saveProfiles").textContent="Сохранить мой профиль",1400);
});
if("serviceWorker" in navigator && location.protocol.startsWith("http")){
  window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
}
renderMessages();renderMoments();renderNames();
if(supabase){
  // Defer work until after the auth event callback releases the internal auth lock.
  supabase.auth.onAuthStateChange(()=>{
    setTimeout(()=>refreshAccount().catch(error=>setStatus(error.message)),0);
  });
}
refreshAccount().catch(error=>setStatus("Ошибка подключения: "+error.message));


// Unified local customization engine. Every preference belongs to this device/account.
const CUSTOM_KEY="only-us-customization-v2";
const defaultCustomization={
  theme:"midnight",fontScale:100,density:"standard",bubbles:"rounded",motion:true,
  bg:"#000000",fg:"#ffffff",line:"#555555",mine:"#ffffff",theirs:"#242424",bubbleText:"#000000",
  fontFamily:"system",width:760,radius:16,buttonShape:"round",wallpaper:"plain",detailOpacity:68,showTopbar:true,showNav:true,visualEditor:false,elementStyles:{}
};
function readCustomization(){
  try{return {...defaultCustomization,...JSON.parse(localStorage.getItem(CUSTOM_KEY)||"{}")};}
  catch{return {...defaultCustomization};}
}
let customization=readCustomization();
function applyCustomization(){
  const shell=$("appShell"); if(!shell)return;
  const root=document.documentElement;
  shell.dataset.theme=customization.theme;
  shell.dataset.density=customization.density;
  shell.dataset.bubbles=customization.bubbles;
  shell.dataset.motion=customization.motion?"on":"off";
  shell.dataset.buttonShape=customization.buttonShape;
  shell.dataset.wallpaper=customization.wallpaper;
  shell.dataset.visualEditor=customization.visualEditor?"on":"off";
  shell.dataset.showTopbar=customization.showTopbar?"on":"off";
  shell.dataset.showNav=customization.showNav?"on":"off";
  shell.style.setProperty("--app-font-scale",String(customization.fontScale/100));
  shell.style.setProperty("--app-bg",customization.bg);
  shell.style.setProperty("--app-fg",customization.fg);
  shell.style.setProperty("--app-line",hexToRgba(customization.line,.45));
  shell.style.setProperty("--app-mine",customization.mine);
  shell.style.setProperty("--app-theirs",customization.theirs);
  shell.style.setProperty("--app-bubble-text",customization.bubbleText);
  shell.style.setProperty("--app-detail-opacity",String((customization.detailOpacity??68)/100));
  shell.style.setProperty("--app-width",customization.width+"px");
  shell.style.setProperty("--app-bubble-radius",customization.radius+"px");
  const fonts={system:'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',inter:'Inter,system-ui,sans-serif',serif:'Georgia,"Times New Roman",serif',mono:'ui-monospace,SFMono-Regular,Consolas,monospace'};
  shell.style.setProperty("--app-font-family",fonts[customization.fontFamily]||fonts.system);
  $("fontScale").value=String(customization.fontScale);
  $("fontScaleValue").textContent=customization.fontScale+"%";
  $("detailOpacitySetting").value=String(customization.detailOpacity??68);$("detailOpacityValue").textContent=(customization.detailOpacity??68)+"%";
  $("densitySetting").value=customization.density;
  $("bubbleSetting").value=customization.bubbles;
  $("motionSetting").checked=Boolean(customization.motion);
  $("customBg").value=customization.bg;$("customFg").value=customization.fg;
  $("customLine").value=customization.line;$("customMine").value=customization.mine;
  $("customTheirs").value=customization.theirs;$("customBubbleText").value=customization.bubbleText;
  $("fontFamilySetting").value=customization.fontFamily;
  $("widthSetting").value=String(customization.width);$("widthSettingValue").textContent=customization.width+" px";
  $("radiusSetting").value=String(customization.radius);$("radiusSettingValue").textContent=customization.radius+" px";
  $("buttonShapeSetting").value=customization.buttonShape;$("wallpaperSetting").value=customization.wallpaper;
  $("showTopbarSetting").checked=Boolean(customization.showTopbar);
  $("showNavSetting").checked=Boolean(customization.showNav);
  $("visualEditorSetting").checked=Boolean(customization.visualEditor);
  $("visualEditorPanel").hidden=!customization.visualEditor;
  const target=$("visualTarget").value;
  const saved=customization.elementStyles?.[target]||{padding:12,radius:12,opacity:100};
  $("editorPadding").value=String(saved.padding);$("editorPaddingValue").textContent=saved.padding+" px";
  $("editorRadius").value=String(saved.radius);$("editorRadiusValue").textContent=saved.radius+" px";
  $("editorOpacity").value=String(saved.opacity);$("editorOpacityValue").textContent=saved.opacity+"%";
  document.querySelectorAll("[data-custom-target]").forEach(element=>{const style=customization.elementStyles?.[element.dataset.customTarget];if(style){element.style.padding=style.padding+"px";element.style.borderRadius=style.radius+"px";element.style.opacity=String(style.opacity/100);}else{element.style.removeProperty("padding");element.style.removeProperty("border-radius");element.style.removeProperty("opacity");}});
  document.querySelectorAll(".theme-preset").forEach(button=>button.classList.toggle("active",button.dataset.theme===customization.theme));
}
function hexToRgba(hex,alpha){
  const value=String(hex||"#555555").replace("#","");
  const full=value.length===3?value.split("").map(x=>x+x).join(""):value;
  const n=parseInt(full,16);if(!Number.isFinite(n))return "rgba(128,128,128,"+alpha+")";
  return "rgba("+(n>>16)+","+((n>>8)&255)+","+(n&255)+","+alpha+")";
}
function saveCustomization(){localStorage.setItem(CUSTOM_KEY,JSON.stringify(customization));applyCustomization();}
function bindCustom(id,key,transform=value=>value,eventName="change"){
  $(id).addEventListener(eventName,event=>{customization[key]=transform(event.target.type==="checkbox"?event.target.checked:event.target.value);saveCustomization();});
}
document.querySelectorAll(".theme-preset").forEach(button=>button.addEventListener("click",()=>{
  customization.theme=button.dataset.theme;
  if(customization.theme==="midnight"){customization.bg="#000000";customization.fg="#ffffff";customization.mine="#ffffff";customization.theirs="#242424";customization.bubbleText="#000000";}
  if(customization.theme==="whiteout"){customization.bg="#ffffff";customization.fg="#000000";customization.mine="#000000";customization.theirs="#eeeeee";customization.bubbleText="#ffffff";}
  if(customization.theme==="contrast"){customization.bg="#000000";customization.fg="#ffffff";customization.mine="#ffffff";customization.theirs="#000000";customization.bubbleText="#000000";customization.line="#ffffff";}
  saveCustomization();
}));
bindCustom("fontScale","fontScale",Number,"input");
bindCustom("detailOpacitySetting","detailOpacity",Number,"input");
bindCustom("densitySetting","density");
bindCustom("bubbleSetting","bubbles");
bindCustom("motionSetting","motion",Boolean);
bindCustom("customBg","bg");bindCustom("customFg","fg");bindCustom("customLine","line");
bindCustom("customMine","mine");bindCustom("customTheirs","theirs");bindCustom("customBubbleText","bubbleText");
bindCustom("fontFamilySetting","fontFamily");
bindCustom("widthSetting","width",Number,"input");
bindCustom("radiusSetting","radius",Number,"input");
bindCustom("buttonShapeSetting","buttonShape");bindCustom("wallpaperSetting","wallpaper");
bindCustom("showTopbarSetting","showTopbar",Boolean);
bindCustom("showNavSetting","showNav",Boolean);
bindCustom("visualEditorSetting","visualEditor",Boolean);
$("visualEditorSetting").addEventListener("change",()=>{ $("visualEditorPanel").hidden=!$("visualEditorSetting").checked; });
$("visualTarget").addEventListener("change",()=>applyCustomization());
$("editorPadding").addEventListener("input",event=>$("editorPaddingValue").textContent=event.target.value+" px");
$("editorRadius").addEventListener("input",event=>$("editorRadiusValue").textContent=event.target.value+" px");
$("editorOpacity").addEventListener("input",event=>$("editorOpacityValue").textContent=event.target.value+"%");
$("applyElementStyle").addEventListener("click",()=>{const target=$("visualTarget").value;customization.elementStyles||={};customization.elementStyles[target]={padding:Number($("editorPadding").value),radius:Number($("editorRadius").value),opacity:Number($("editorOpacity").value)};saveCustomization();});
$("resetElementStyle").addEventListener("click",()=>{delete customization.elementStyles[$("visualTarget").value];saveCustomization();});
$("resetCustomization").addEventListener("click",()=>{customization={...defaultCustomization};saveCustomization();});
applyCustomization();


// Central settings navigation. Open/close the hub explicitly and preserve the previous screen.
let previousMainView="chat";
function openSettingsHub(){
  const active=document.querySelector(".view.active");
  if(active&&active.id!=="view-settings")previousMainView=active.id.replace("view-","");
  document.querySelectorAll(".view").forEach(view=>{view.classList.remove("active");view.setAttribute("aria-hidden","true");});
  const panel=$("view-settings");
  panel.hidden=false;
  panel.classList.add("active");
  panel.removeAttribute("aria-hidden");
  document.querySelectorAll(".nav-button").forEach(nav=>nav.classList.remove("active"));
  $("settingsShortcut").setAttribute("aria-expanded","true");
  window.scrollTo({top:0,behavior:"auto"});
}
function closeSettingsHub(){
  const panel=$("view-settings");
  panel.classList.remove("active");
  panel.setAttribute("aria-hidden","true");
  const target=document.getElementById("view-"+(previousMainView||"chat"));
  if(target){target.hidden=false;target.classList.add("active");target.removeAttribute("aria-hidden");}
  document.querySelectorAll(".nav-button").forEach(nav=>nav.classList.toggle("active",nav.dataset.view===(previousMainView||"chat")));
  $("settingsShortcut").setAttribute("aria-expanded","false");
  window.scrollTo({top:0,behavior:"auto"});
}
$("settingsShortcut").addEventListener("click",event=>{event.preventDefault();event.stopPropagation();openSettingsHub();});
$("settingsBack").addEventListener("click",closeSettingsHub);
document.querySelectorAll(".settings-category").forEach(button=>button.addEventListener("click",()=>{
  const target=button.dataset.settingsCategory;
  document.querySelectorAll(".settings-category").forEach(item=>item.classList.toggle("active",item===button));
  document.querySelectorAll(".settings-category-panel").forEach(panel=>{
    const active=panel.dataset.settingsPanel===target;
    panel.hidden=!active;panel.classList.toggle("active",active);
  });
  window.scrollTo({top:0,behavior:"auto"});
}));
