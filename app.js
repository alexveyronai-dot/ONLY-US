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
let callChannel = null,callChannelReady=false,peerConnection=null,localCallStream=null,remoteCallStream=null;
let activeCallId=null,activeCallKind=null,pendingCallOffer=null,queuedIceCandidates=[],pendingLocalIce=[],callSignalReadyForIce=false;

if (configured) {
  try { supabase = createClient(config.url, config.anonKey); }
  catch (error) { console.error("Supabase init failed", error); }
}

function persist(){ localStorage.setItem(KEY, JSON.stringify(state)); }
function escapeHTML(value){
  return String(value).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function setStatus(message){ $("connectionStatus").textContent = message; }
function renderMessages(){
  const root = $("messages");
  if(!state.messages.length){
    root.innerHTML = '<div class="empty-state">Здесь будут ваши сообщения.<br>Пока можно оставить первое.</div>';
    return;
  }
  const emojis=["❤️","😂","🥺","🔥"];
  root.innerHTML = state.messages.map(item => {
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
      const mine=users.some(reaction=>reaction.emoji===emoji&&reaction.user_id===currentUser?.id);
      return '<button class="reaction-button'+(mine?' selected':'')+'" type="button" data-message-id="'+escapeHTML(item.id||"")+'" data-emoji="'+emoji+'" aria-label="Реакция '+emoji+'">'+emoji+(count?' <span>'+count+'</span>':'')+'</button>';
    }).join("");
    return '<article class="message"><div class="message-caption">'+escapeHTML(item.text||"")+'</div>'+media+'<time>'+escapeHTML(item.time||"")+'</time><div class="message-reactions">'+reactions+'</div></article>';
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
  document.querySelectorAll(".view").forEach(view => view.classList.toggle("active", view.id === "view-"+target));
  document.querySelectorAll(".nav-button").forEach(nav => nav.classList.toggle("active", nav.dataset.view === target));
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
  finally{
    // A signal is ephemeral. The receiving member removes it after handling.
    await supabase.from("call_signals").delete().eq("id",row.id);
  }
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
      handleCallSignal(payload.new).catch(error=>setStatus("Ошибка звонка: "+error.message));
    })
    .subscribe(status=>{
      callChannelReady=status==="SUBSCRIBED";
      if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")setStatus("Не удалось подключить канал звонка. Проверь подключение к Supabase Realtime.");
      if(status==="SUBSCRIBED"){
        supabase.from("call_signals").delete().eq("space_id",state.spaceId).lt("created_at",new Date(Date.now()-5*60*1000).toISOString()).then(()=>{});
      }
    });
}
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
    if(event.candidate&&activeCallId)sendCallSignal("call-ice",{candidate:event.candidate.toJSON()}).catch(error=>setStatus("Проблема с передачей сетевых данных звонка: "+error.message));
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
  }catch(error){await closeCall(true,"call-reject");setStatus("Не удалось принять звонок: "+error.message);}
}
async function setupCallChannel(){
  if(!supabase||!currentUser||!state.spaceId)return;
  if(callChannel)await supabase.removeChannel(callChannel);
  callChannelReady=false;
  callChannel=supabase.channel("only-us-call:"+state.spaceId,{config:{private:true,broadcast:{self:false,ack:true}}})
    .on("broadcast",{event:"call-offer"},({payload})=>{
      if(!payload||payload.from===currentUser?.id||!payload.callId||!["audio","video"].includes(payload.kind)||peerConnection||pendingCallOffer)return;
      pendingCallOffer=payload;activeCallId=payload.callId;activeCallKind=payload.kind;
      setCallMediaLayout(payload.kind);
      showCallPanel(payload.kind==="video"?"Входящий видеозвонок":"Входящий аудиозвонок");
      $("acceptCallButton").hidden=false;$("declineCallButton").hidden=false;$("endCallButton").hidden=true;
      $("audioCallButton").disabled=true;$("videoCallButton").disabled=true;
    })
    .on("broadcast",{event:"call-answer"},async({payload})=>{
      if(!payload||payload.from===currentUser?.id||payload.callId!==activeCallId||!peerConnection)return;
      try{await peerConnection.setRemoteDescription(payload.description);await drainIceCandidates();$("callStatus").textContent="Собеседник ответил. Соединяем…";}
      catch(error){setStatus("Ошибка ответа на звонок: "+error.message);}
    })
    .on("broadcast",{event:"call-ice"},async({payload})=>{
      if(!payload||payload.from===currentUser?.id||payload.callId!==activeCallId||!payload.candidate)return;
      if(peerConnection?.remoteDescription){try{await peerConnection.addIceCandidate(payload.candidate);}catch(error){console.warn("ICE candidate rejected",error);}}
      else queuedIceCandidates.push(payload.candidate);
    })
    .on("broadcast",{event:"call-reject"},({payload})=>{
      if(payload?.from!==currentUser?.id&&payload?.callId===activeCallId){closeCall(false);setStatus("Звонок отклонён.");}
    })
    .on("broadcast",{event:"call-hangup"},({payload})=>{
      if(payload?.from!==currentUser?.id&&payload?.callId===activeCallId){closeCall(false);setStatus("Собеседник завершил звонок.");}
    })
    .subscribe(status=>{
      callChannelReady=status==="SUBSCRIBED";
      if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")setStatus("Не удалось подключить канал звонка. Проверь настройки Realtime.");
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
    $("authForm").hidden = true;
    $("setupHint").textContent = "Нужно создать проект Supabase и добавить его URL и публичный anon key в config.js. До этого приложение работает локально.";
    return;
  }
  const {data:{session}} = await supabase.auth.getSession();
  currentUser = session?.user || null;
  $("authForm").hidden = Boolean(currentUser);
  $("spacePanel").hidden = !currentUser;
  $("setupHint").textContent = currentUser ? "Аккаунт подключён. Создай пространство или введи код приглашения второго участника." : "Можно создать аккаунт по электронной почте. Если включено подтверждение почты, сначала подтверди адрес из письма.";
  if(!currentUser){
    if(realtimeChannel){ await supabase.removeChannel(realtimeChannel); realtimeChannel = null; }
    if(callChannel){ await supabase.removeChannel(callChannel); callChannel = null; callChannelReady=false; }
    await closeCall(false);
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
  const {data:membership,error} = await supabase.from("space_members").select("space_id").eq("user_id",currentUser.id).limit(1).maybeSingle();
  if(error) { setStatus("Аккаунт подключён, но не удалось проверить пространство: "+error.message); return; }
  state.spaceId = membership?.space_id || null; persist();
  if(state.spaceId){
    $("chatNotice").textContent = "Общее пространство подключено. Новые сообщения синхронизируются между участниками.";
    setStatus("Общее пространство подключено. Сообщения и моменты синхронизируются.");
    $("createSpaceForm").hidden = true;
    $("joinSpaceForm").hidden = true;
    await loadRemoteData(); await loadProfiles(); subscribeRealtime(); await setupCallChannel();
  } else {
    state.messages = [];
    state.moments = [];
    state.profiles = [];
    persist(); renderMessages(); renderMoments(); renderNames();
    $("chatNotice").textContent = "Создай пространство или введи код приглашения второго участника, чтобы начать общую переписку.";
    setStatus("Аккаунт готов. Создай пространство или введи код приглашения.");
    $("createSpaceForm").hidden = false;
    $("joinSpaceForm").hidden = false;
  }
}
$("authForm").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!supabase) return;
  const email=$("authEmail").value.trim(),password=$("authPassword").value;
  const {error}=await supabase.auth.signInWithPassword({email,password});
  if(error){setStatus("Не удалось войти: "+error.message);return;}
  await refreshAccount();
});
$("signUpButton").addEventListener("click",async()=>{
  if(!supabase) return;
  const email=$("authEmail").value.trim(),password=$("authPassword").value;
  if(!email || password.length<6){setStatus("Укажи почту и пароль не короче 6 символов.");return;}
  const {data,error}=await supabase.auth.signUp({
    email,password,
    options:{emailRedirectTo:window.location.origin+window.location.pathname}
  });
  if(error){setStatus("Не удалось создать аккаунт: "+error.message);return;}
  setStatus(data.session ? "Аккаунт создан. Теперь войди." : "Аккаунт создан. Проверь почту и подтверди адрес, затем войди.");
});
$("createSpaceForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const {data,error}=await supabase.rpc("create_our_space");
  if(error){setStatus("Не удалось создать пространство: "+error.message);return;}
  state.spaceId=data;persist();await refreshAccount();
  const {data:space}=await supabase.from("spaces").select("invite_code").eq("id",data).single();
  if(space?.invite_code){setStatus("Пространство создано. Код для второго участника: "+space.invite_code);}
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
let recordingMode="audio",activeRecorder=null,recordingStream=null,recordingChunks=[],recordingTimer=null;
$("recordModeToggle").addEventListener("click",()=>{
  if(activeRecorder?.state==="recording")return;
  recordingMode=recordingMode==="audio"?"video":"audio";
  $("recordModeToggle").textContent=recordingMode==="audio"?"🎙 Голосовое":"◉ Видеокружок";
});
$("recordButton").addEventListener("click",async()=>{
  if(activeRecorder?.state==="recording"){activeRecorder.stop();return;}
  if(!supabase||!currentUser||!state.spaceId){setStatus("Сначала войди в аккаунт и подключись к общему пространству.");return;}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){setStatus("Запись не поддерживается этим браузером. Обнови Chrome или Safari.");return;}
  try{
    recordingStream=await navigator.mediaDevices.getUserMedia({audio:true,video:recordingMode==="video"?{facingMode:"user",width:{ideal:480},height:{ideal:480}}:false});
    const candidates=recordingMode==="video"
      ?["video/webm;codecs=vp8,opus","video/webm","video/mp4"]
      :["audio/webm;codecs=opus","audio/webm","audio/mp4","audio/ogg;codecs=opus"];
    const mimeType=candidates.find(type=>MediaRecorder.isTypeSupported(type))||"";
    activeRecorder=new MediaRecorder(recordingStream,mimeType?{mimeType}:undefined);
    recordingChunks=[];
    activeRecorder.ondataavailable=event=>{if(event.data?.size)recordingChunks.push(event.data);};
    activeRecorder.onstop=async()=>{
      clearTimeout(recordingTimer);
      const type=activeRecorder.mimeType||recordingChunks[0]?.type||(recordingMode==="video"?"video/webm":"audio/webm");
      const ext=type.includes("mp4")?"mp4":type.includes("ogg")?"ogg":"webm";
      const blob=new Blob(recordingChunks,{type});
      recordingStream?.getTracks().forEach(track=>track.stop());recordingStream=null;
      activeRecorder=null;
      if(!blob.size){setStatus("Запись пустая. Попробуй ещё раз.");$("recordButton").textContent="Записать";return;}
      selectedAttachment=new File([blob],(recordingMode==="video"?"videocircle-":"voice-")+Date.now()+"."+ext,{type,lastModified:Date.now()});
      $("attachmentPreview").hidden=false;
      $("attachmentPreview").textContent=(recordingMode==="video"?"Видеокружок":"Голосовое")+" готово · "+(blob.size/1024/1024).toFixed(1)+" МБ · отправляю…";
      $("messageForm").requestSubmit();
      $("recordButton").textContent="Записать";
    };
    activeRecorder.start(250);
    $("recordButton").textContent="Остановить";
    $("recordPreview").hidden=false;
    $("recordPreview").textContent=recordingMode==="video"?"● Идёт запись видеокружка · максимум 60 секунд":"● Идёт запись голосового · максимум 120 секунд";
    recordingTimer=setTimeout(()=>{if(activeRecorder?.state==="recording")activeRecorder.stop();},recordingMode==="video"?60000:120000);
  }catch(error){
    recordingStream?.getTracks().forEach(track=>track.stop());recordingStream=null;
    setStatus("Не удалось включить камеру или микрофон: "+error.message);
  }
});
let selectedAttachment=null;
$("attachmentInput").addEventListener("change",()=>{
  const file=$("attachmentInput").files?.[0]||null;
  if(!file){selectedAttachment=null;$("attachmentPreview").hidden=true;return;}
  if(file.size>50*1024*1024){
    setStatus("Файл слишком большой. Максимум 50 МБ.");
    $("attachmentInput").value="";selectedAttachment=null;$("attachmentPreview").hidden=true;return;
  }
  const allowed=["image/jpeg","image/png","image/webp","image/gif","video/mp4","video/webm","audio/mpeg","audio/ogg","audio/webm","audio/mp4","audio/wav","audio/x-wav","audio/aac"];
  if(!allowed.includes(file.type)){
    setStatus("Этот формат пока не поддерживается.");
    $("attachmentInput").value="";selectedAttachment=null;$("attachmentPreview").hidden=true;return;
  }
  selectedAttachment=file;
  $("attachmentPreview").hidden=false;
  $("attachmentPreview").textContent="Прикреплено: "+file.name+" · "+(file.size/1024/1024).toFixed(1)+" МБ";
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
  $("attachmentInput").value="";
  selectedAttachment=null;
  $("attachmentPreview").hidden=true;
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
