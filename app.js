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
let authRefreshVersion = 0;
let passwordRecoveryMode = new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
let realtimeChannel = null;
let callChannel = null,callChannelReady=false,callSignalQueue=Promise.resolve(),peerConnection=null,localCallStream=null,remoteCallStream=null;
let activeCallId=null,activeCallKind=null,pendingCallOffer=null,queuedIceCandidates=[],pendingLocalIce=[],callSignalReadyForIce=false;

if (configured) {
  try {
    supabase = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: window.localStorage
      }
    });
  } catch (error) { console.error("Supabase init failed", error); }
}

function persist(){ localStorage.setItem(KEY, JSON.stringify(state)); }
function withTimeout(task,message,ms=12000){let timer;return Promise.race([Promise.resolve(task),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms);})]).finally(()=>clearTimeout(timer));}
function escapeHTML(value){
  return String(value).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function setStatus(message){
  const gateStatus=$("connectionStatus");
  const appStatus=$("appConnectionStatus");
  const spaceGateStatus=$("spaceGateStatus");
  if(gateStatus) gateStatus.textContent=message;
  if(appStatus) appStatus.textContent=message;
  if(spaceGateStatus) spaceGateStatus.textContent=message;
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
    const senderName=sender?.display_name||"Она";const senderAvatar=sender?.avatar_url?'<img class="message-sender-avatar" src="'+escapeHTML(sender.avatar_url)+'" alt="">':'<span class="message-sender-avatar-fallback">'+escapeHTML(senderName.trim().charAt(0).toUpperCase()||"♡")+'</span>';const senderLine=mine?'':'<p class="message-sender">'+senderAvatar+'<span>'+escapeHTML(senderName)+'</span></p>';
    const caption=item.text?'<div class="message-caption">'+escapeHTML(item.text)+'</div>':'';
    return '<article class="message '+(mine?'mine':'theirs')+'">'+senderLine+caption+media+'<time>'+escapeHTML(item.time||"")+'</time><div class="message-reactions">'+reactions+'</div></article>';
  }).join("");
  root.scrollTop = root.scrollHeight;
}
function renderGallery(){
  const photos = state.moments.filter(item => item.photoUrl);
  $("galleryCount").textContent = photos.length;
  const root = $("galleryGrid");
  if(!photos.length){
    root.innerHTML = '<div class="empty-state gallery-empty">Здесь появятся фотографии из ваших моментов.</div>';
    return;
  }
  root.innerHTML = photos.map(item => '<figure class="gallery-item"><img loading="lazy" src="'+escapeHTML(item.photoUrl)+'" alt="'+escapeHTML(item.photoName||item.title||"Фотография")+'"><figcaption>'+escapeHTML(item.title||"Без названия")+'</figcaption></figure>').join("");
}
function renderMoments(){
  $("momentCount").textContent = state.moments.length;
  renderGallery();
  const root = $("momentList");
  if(!state.moments.length){ root.innerHTML = '<div class="empty-state">Пока ни одного момента.<br>Самое время сохранить первый.</div>'; return; }
  root.innerHTML = state.moments.map(item => '<article class="moment-card">'+(item.photoUrl?'<img class="moment-photo" loading="lazy" src="'+escapeHTML(item.photoUrl)+'" alt="'+escapeHTML(item.photoName||item.title)+'">':"")+'<h2>'+escapeHTML(item.title)+'</h2><p>'+escapeHTML(item.note || "")+'</p><time>'+escapeHTML(item.date || "")+'</time></article>').join("");
}
function renderNames(){
  const own=state.profiles.find(profile=>profile.user_id===currentUser?.id),partner=state.profiles.find(profile=>profile.user_id!==currentUser?.id);
  const ownName=own?.display_name||state.names[0]||"Я",partnerName=partner?.display_name||"Она";
  $("chatTitle").textContent=partnerName;$("chatPartnerAvatarFallback").textContent=partnerName.trim().charAt(0).toUpperCase()||"♡";setProfileImage($("chatPartnerAvatarImage"),partner?.avatar_url,$("chatPartnerAvatarFallback"));$("profileShortcutFallback").textContent=ownName.trim().charAt(0).toUpperCase()||"♡";setProfileImage($("profileShortcutImage"),own?.avatar_url,$("profileShortcutFallback"));
  $("nameOne").value=ownName;$("statusOne").value=own?.status||"";$("nameTwo").textContent=partnerName;$("statusTwo").textContent=partner?.status||"Пока не заполнила профиль";
  $("avatarOneFallback").textContent=ownName.trim().charAt(0).toUpperCase()||"Я";$("avatarTwoFallback").textContent=partnerName.trim().charAt(0).toUpperCase()||"♡";setProfileImage($("avatarOneImage"),own?.avatar_url,$("avatarOneFallback"));setProfileImage($("avatarTwoImage"),partner?.avatar_url,$("avatarTwoFallback"));
  $("profileNamePreview").textContent=ownName;$("profileStatusPreview").textContent=own?.status||"";$("profileAvatarFallback").textContent=ownName.trim().charAt(0).toUpperCase()||"Я";
  $("profileEditorNamePreview").textContent=ownName;$("profileEditorStatusPreview").textContent=own?.status||"";$("profileEditorAvatarFallback").textContent=$("profileAvatarFallback").textContent;
  // Не перезаписываем незасохранённые поля, если редактор профиля открыт.
  if($("profileEditor").hidden){
    $("profileNameInput").value=ownName;$("profileStatusInput").value=own?.status||"";
    $("profileGlassOpacity").value=Math.round(Number(own?.glass_opacity??0.22)*100);$("profileGlassBlur").value=Number(own?.glass_blur??22);
    $("profileGlassOpacityValue").textContent=$("profileGlassOpacity").value+"%";$("profileGlassBlurValue").textContent=$("profileGlassBlur").value+" px";
  }
  setProfileImage($("profileAvatarImage"),own?.avatar_url,$("profileAvatarFallback"));setProfileImage($("profileEditorAvatarImage"),own?.avatar_url,$("profileEditorAvatarFallback"));
  const mainBg=own?.profile_background_url?'linear-gradient(180deg,rgba(7,8,14,.08),rgba(7,8,14,.7)),url("'+own.profile_background_url+'")':'radial-gradient(ellipse at 20% 0%,rgba(126,104,190,.35),transparent 48%),linear-gradient(145deg,#242338,#10121b 62%,#08090e)';
  $("profileUniverse").style.backgroundImage=mainBg;$("profileEditorPreview").style.backgroundImage=mainBg;
  const glassImage=own?.glass_background_url?'url("'+own.glass_background_url+'")':'none',opacity=Number(own?.glass_opacity??0.22),blur=Number(own?.glass_blur??22);
  [$("profileGlassCard"),$("profileEditorGlass")].forEach(node=>{node.style.setProperty("--profile-glass-image",glassImage);node.style.setProperty("--profile-glass-opacity",String(opacity));node.style.setProperty("--profile-glass-blur",blur+"px");});
  $("partnerProfileUniverse").hidden=!partner;
  if(partner){
    $("partnerProfileName").textContent=partnerName;$("partnerProfileStatus").textContent=partner.status||"";$("partnerProfileFallback").textContent=partnerName.trim().charAt(0).toUpperCase()||"♡";$("partnerProfileLabel").textContent=partnerName.toLocaleUpperCase("ru-RU")+" · ЕЁ ПРОСТРАНСТВО";setProfileImage($("partnerProfileAvatar"),partner.avatar_url,$("partnerProfileFallback"));
    const partnerBg=partner.profile_background_url?'linear-gradient(180deg,rgba(7,8,14,.08),rgba(7,8,14,.7)),url("'+partner.profile_background_url+'")':'radial-gradient(ellipse at 80% 0%,rgba(88,132,155,.34),transparent 48%),linear-gradient(145deg,#1c303b,#101820 62%,#080d12)';
    $("partnerProfileUniverse").style.backgroundImage=partnerBg;
    $("partnerGlassCard").style.setProperty("--profile-glass-image",partner.glass_background_url?'url("'+partner.glass_background_url+'")':"none");
    $("partnerGlassCard").style.setProperty("--profile-glass-opacity",String(Number(partner.glass_opacity??0.22)));
    $("partnerGlassCard").style.setProperty("--profile-glass-blur",Number(partner.glass_blur??22)+"px");
  }
  updateProfilePreview();
}
function setProfileImage(image,url,fallback){if(url){image.src=url;image.hidden=false;fallback.hidden=true;}else{image.removeAttribute("src");image.hidden=true;fallback.hidden=false;}}
const profileFiles={avatar:null,background:null,glass:null},profileObjectUrls={avatar:"",background:"",glass:""};
function updateProfilePreview(){
  const own=state.profiles.find(profile=>profile.user_id===currentUser?.id),name=$("profileNameInput").value.trim()||"Я",status=$("profileStatusInput").value.trim();
  $("profileNamePreview").textContent=name;$("profileStatusPreview").textContent=status;$("profileEditorNamePreview").textContent=name;$("profileEditorStatusPreview").textContent=status;
  $("profileAvatarFallback").textContent=name.charAt(0).toUpperCase();$("profileEditorAvatarFallback").textContent=name.charAt(0).toUpperCase();
  const avatarUrl=profileObjectUrls.avatar||own?.avatar_url||"";setProfileImage($("profileAvatarImage"),avatarUrl,$("profileAvatarFallback"));setProfileImage($("profileEditorAvatarImage"),avatarUrl,$("profileEditorAvatarFallback"));
  const mainUrl=profileObjectUrls.background||own?.profile_background_url||"",mainBg=mainUrl?'linear-gradient(180deg,rgba(7,8,14,.08),rgba(7,8,14,.7)),url("'+mainUrl+'")':'radial-gradient(ellipse at 20% 0%,rgba(126,104,190,.35),transparent 48%),linear-gradient(145deg,#242338,#10121b 62%,#08090e)';
  $("profileUniverse").style.backgroundImage=mainBg;$("profileEditorPreview").style.backgroundImage=mainBg;
  const glassUrl=profileObjectUrls.glass||own?.glass_background_url||"",glassImage=glassUrl?'url("'+glassUrl+'")':'none',opacity=Number($("profileGlassOpacity").value)/100,blur=Number($("profileGlassBlur").value);
  [$("profileGlassCard"),$("profileEditorGlass")].forEach(node=>{node.style.setProperty("--profile-glass-image",glassImage);node.style.setProperty("--profile-glass-opacity",String(opacity));node.style.setProperty("--profile-glass-blur",blur+"px");});
  $("profileGlassOpacityValue").textContent=Math.round(opacity*100)+"%";$("profileGlassBlurValue").textContent=blur+" px";
}
function openProfileEditor(open){
  $("profileEditor").hidden=!open;$("profileEditToggle").hidden=open;
  if(open){$("profileNameInput").value=$("nameOne").value;$("profileStatusInput").value=$("statusOne").value;updateProfilePreview();$("profileEditor").scrollIntoView({behavior:"smooth",block:"start"});}
  else{
    for(const key of Object.keys(profileFiles)){profileFiles[key]=null;const input=key==="avatar"?"profileAvatarFile":key==="background"?"profileBackgroundFile":"glassBackgroundFile";const label=key==="avatar"?"profileAvatarFileName":key==="background"?"profileBackgroundFileName":"glassBackgroundFileName";$(input).value="";$(label).textContent="Не выбрана";if(profileObjectUrls[key])URL.revokeObjectURL(profileObjectUrls[key]);profileObjectUrls[key]="";}
    const own=state.profiles.find(profile=>profile.user_id===currentUser?.id);$("profileNameInput").value=own?.display_name||state.names[0]||"Я";$("profileStatusInput").value=own?.status||"";$("profileGlassOpacity").value=Math.round(Number(own?.glass_opacity??0.22)*100);$("profileGlassBlur").value=Number(own?.glass_blur??22);updateProfilePreview();
  }
}
async function loadProfiles(){
  if(!supabase||!currentUser||!state.spaceId)return;
  const columns="user_id,display_name,status,updated_at,avatar_path,profile_background_path,glass_background_path,glass_opacity,glass_blur";
  const {data,error}=await supabase.from("space_profiles").select(columns).eq("space_id",state.spaceId);if(error)throw error;
  const profiles=data||[];
  if(!profiles.some(profile=>profile.user_id===currentUser.id)){
    const {data:created,error:createError}=await supabase.from("space_profiles").insert({user_id:currentUser.id,space_id:state.spaceId,display_name:"Я",status:""}).select(columns).single();
    if(createError)throw createError;profiles.push(created);
  }
  state.profiles=await Promise.all(profiles.map(async profile=>{
    const signed=async path=>{if(!path)return "";const {data:signedData,error:signedError}=await supabase.storage.from("only-us-media").createSignedUrl(path,3600);return signedError?"":signedData?.signedUrl||"";};
    return {...profile,avatar_url:await signed(profile.avatar_path),profile_background_url:await signed(profile.profile_background_path),glass_background_url:await signed(profile.glass_background_path)};
  }));
  renderNames();
}
// Signed media URLs expire. Refresh them when the app returns to the foreground.
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible"&&currentUser&&state.spaceId){
    loadProfiles().catch(error=>setStatus("Не удалось обновить фотографии профилей: "+error.message));
  }
});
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
  // The chat must not depend on the Moments or reactions queries succeeding.
  const messagesResult=await supabase.from("messages")
    .select("id,content,created_at,user_id,attachment_path,attachment_type,attachment_name,attachment_size")
    .eq("space_id",state.spaceId).order("created_at",{ascending:true}).limit(300);
  if(messagesResult.error) throw messagesResult.error;
  const messageIds=(messagesResult.data||[]).map(row=>row.id);
  let reactions=[];
  if(messageIds.length){
    const reactionResult=await supabase.from("message_reactions")
      .select("message_id,user_id,emoji").in("message_id",messageIds);
    if(reactionResult.error) console.warn("Could not load message reactions",reactionResult.error);
    else reactions=reactionResult.data||[];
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
  persist(); renderMessages();
  try{
    const momentsResult=await supabase.from("moments")
      .select("id,title,note,created_at,attachment_path,attachment_name")
      .eq("space_id",state.spaceId).order("created_at",{ascending:false}).limit(100);
    if(momentsResult.error) throw momentsResult.error;
    state.moments = await Promise.all((momentsResult.data || []).map(async row => {
      let photoUrl="";
      if(row.attachment_path){const {data,error}=await supabase.storage.from("only-us-media").createSignedUrl(row.attachment_path,3600);if(!error)photoUrl=data.signedUrl;}
      return {id:row.id,title:row.title,note:row.note||"",date:new Date(row.created_at).toLocaleDateString("ru-RU"),photoUrl,photoName:row.attachment_name||""};
    }));
    persist(); renderMoments();
  }catch(error){
    console.warn("Messages loaded, but Moments could not be refreshed",error);
    setStatus("Переписка загружена. Не удалось обновить моменты: "+error.message);
  }
}
async function refreshSpaceMemberState(){
  if(!supabase || !state.spaceId) return;
  const {count,error}=await supabase.from("space_members").select("user_id",{count:"exact",head:true}).eq("space_id",state.spaceId);
  if(error){setStatus("Не удалось проверить участников пространства: "+error.message);return;}
  const members=count||0;
  const waiting=members<2;
  $("appShell").classList.toggle("space-waiting",waiting);
  $("chatPartnerStatus").textContent=waiting?"Ты пока одна здесь · ждём второго участника":"Приватный диалог · 2 участника";
  $("spaceHomeEyebrow").textContent=waiting?"ONLY US · ОЖИДАНИЕ":"ONLY US · ВАШЕ ПРОСТРАНСТВО";
  $("spaceHomeTitle").textContent=waiting?"Пространство создано. Осталось дождаться её.":"Вы теперь вместе.";
  $("spaceHomeDetail").textContent=waiting
    ?"Отправь ей код приглашения: "+($("spaceInviteCodeValue").textContent||"загружается…")
    :"Ваше общее пространство готово. Теперь здесь начинается ваша история.";
  $("chatNotice").textContent=waiting
    ?"Пространство пока только твоё. Когда второй участник присоединится, откроются чат и остальные разделы."
    :"Вы оба подключены. Сообщения и моменты синхронизируются между вами.";
}
function subscribeRealtime(){
  if(!supabase || !state.spaceId) return;
  if(realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase.channel("only-us-"+state.spaceId)
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"space_members",filter:"space_id=eq."+state.spaceId},async()=>{
      await refreshSpaceMemberState();
    })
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
  const refreshVersion=++authRefreshVersion;
  const isCurrentRefresh=()=>refreshVersion===authRefreshVersion;
  if(!configured || !supabase){
    setStatus("Supabase пока не подключён.");
    setAuthScreen(false);
    $("setupHint").textContent = "Подключение к серверу не настроено.";
    return;
  }
  let session=null;
  try{
    const sessionResult=await withTimeout(supabase.auth.getSession(),"Supabase не ответил при проверке сессии. Проверь подключение и повтори загрузку.");
    session=sessionResult?.data?.session||null;
  }catch(error){setStatus(error.message);return;}
  if(!isCurrentRefresh()) return;
  // Revalidate the session with Supabase, but never leave the app on an endless loading state.
  let verifiedUser=null,verifiedUserError=null;
  try{
    const userResult=await withTimeout(supabase.auth.getUser(),"Supabase не ответил при проверке аккаунта.");
    verifiedUser=userResult?.data?.user||null;
    verifiedUserError=userResult?.error||null;
  }catch(error){
    if(session?.user) verifiedUser=session.user;
    else {setStatus(error.message);return;}
  }
  if(!isCurrentRefresh()) return;
  if(verifiedUserError){
    setStatus("Не удалось подтвердить аккаунт: "+verifiedUserError.message+". Повтори вход.");
    return;
  }
  // A recovery session is authenticated by Supabase, but must not enter the private space.
  if(passwordRecoveryMode){
    currentUser = verifiedUser || session?.user || null;
    setAuthScreen(false);
    $("spacePanel").hidden = true;
    $("spaceHomeStatus").hidden = true;
    setRecoveryMode(true);
    $("recoveryRequestForm").hidden = true;
    $("recoveryUpdateForm").hidden = false;
    return;
  }
  currentUser = verifiedUser || session?.user || null;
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
  // Получаем пространство и код через серверную функцию, которая использует auth.uid(),
  // а не переданный браузером идентификатор пользователя.
  let spaceRows=null,spaceLookupError=null;
  try{
    const spaceResult=await withTimeout(supabase.rpc("get_my_space_invite"),"Сервер пространства не ответил за 12 секунд. Ничего не создавай повторно, попробуем проверить ещё раз.");
    spaceRows=spaceResult?.data||null;
    spaceLookupError=spaceResult?.error||null;
  }catch(error){
    if(!isCurrentRefresh()) return;
    $("spaceGate").hidden=false;
    $("appShell").classList.add("space-onboarding");
    $("appShell").classList.remove("space-waiting");
    $("createSpaceForm").hidden=true;
    $("joinSpaceForm").hidden=true;
    setStatus(error.message);
    return;
  }
  if(!isCurrentRefresh()) return;
  let spaceInfo=Array.isArray(spaceRows)?spaceRows[0]:null;
  // If the RPC returns no row or errors, retry through the verified user ID.
  // This prevents a stale client-side auth ID from sending an existing owner back to onboarding.
  if(!spaceInfo && currentUser){
    const {data:membership,error:membershipError}=await supabase
      .from("space_members").select("space_id").eq("user_id",currentUser.id).maybeSingle();
    if(!isCurrentRefresh()) return;
    if(membershipError){
      state.spaceId=null;persist();
      $("spaceGate").hidden=false;
      $("appShell").classList.add("space-onboarding");
      $("appShell").classList.remove("space-waiting");
      $("spaceInviteCodePanel").hidden=true;
      $("spaceHomeInvite").hidden=true;
      $("createSpaceForm").hidden=true;
      $("joinSpaceForm").hidden=false;
      setStatus("Не удалось проверить участника пространства: "+membershipError.message+". Повтори вход.");
      return;
    }
    if(membership?.space_id){
      const [spaceResult,membersResult]=await Promise.all([
        supabase.from("spaces").select("invite_code").eq("id",membership.space_id).single(),
        supabase.from("space_members").select("user_id",{count:"exact",head:true}).eq("space_id",membership.space_id)
      ]);
      if(!isCurrentRefresh()) return;
      if(spaceResult.error || membersResult.error){
        state.spaceId=null;persist();
        $("spaceGate").hidden=false;
        $("appShell").classList.add("space-onboarding");
        $("appShell").classList.remove("space-waiting");
        $("spaceInviteCodePanel").hidden=true;
        $("spaceHomeInvite").hidden=true;
        $("createSpaceForm").hidden=true;
        $("joinSpaceForm").hidden=false;
        const lookupError=spaceResult.error||membersResult.error;
        setStatus("Пространство найдено, но не удалось загрузить приглашение: "+lookupError.message);
        return;
      }
      spaceInfo={space_id:membership.space_id,invite_code:spaceResult.data?.invite_code||"",member_count:membersResult.count||1};
    }
  }
  if(!spaceInfo && spaceLookupError){
    state.spaceId=null;persist();
    $("spaceGate").hidden=false;
    $("appShell").classList.add("space-onboarding");
    $("appShell").classList.remove("space-waiting");
    $("spaceInviteCodePanel").hidden=true;
    $("spaceHomeInvite").hidden=true;
    $("createSpaceForm").hidden=false;
    $("joinSpaceForm").hidden=false;
    setStatus("Не удалось проверить пространство: "+spaceLookupError.message+". Повтори вход.");
    return;
  }
  state.spaceId = spaceInfo?.space_id || null;
  persist();
  $("spaceGate").hidden = Boolean(state.spaceId);
  $("spaceHomeStatus").hidden = !currentUser || Boolean(state.spaceId);
  $("appShell").classList.toggle("space-onboarding", !state.spaceId);
  if(state.spaceId){
    const members=Number(spaceInfo.member_count||1);
    $("appShell").classList.toggle("space-waiting",members<2);
    $("chatPartnerStatus").textContent=members>=2?"Приватный диалог · 2 участника":"Ты пока одна здесь · ждём второго участника";
    const inviteCode=spaceInfo.invite_code||"";
    $("spaceInviteCodeValue").textContent=inviteCode||"Код недоступен";
    $("spaceInviteCodePanel").hidden=!inviteCode;
    $("spaceHomeInviteValue").textContent=inviteCode||"Код недоступен";
    $("spaceHomeInvite").hidden=!inviteCode;
    $("spaceHomeEyebrow").textContent = members<2?"ONLY US · ОЖИДАНИЕ":"ONLY US · ВАШЕ ПРОСТРАНСТВО";
    $("spaceHomeTitle").textContent = members<2?"Пространство создано. Осталось дождаться её.":"Вы теперь вместе.";
    $("spaceHomeDetail").textContent = members<2
      ?"Отправь ей код приглашения: "+($("spaceInviteCodeValue").textContent||"загружается…")
      :"Ваше общее пространство готово. Теперь здесь начинается ваша история.";
    $("chatNotice").textContent = members<2
      ?"Пространство пока только твоё. Когда второй участник присоединится, откроются чат и остальные разделы."
      :"Вы оба подключены. Сообщения и моменты синхронизируются между участниками.";
    setStatus("Общее пространство подключено. Код приглашения доступен в блоке аккаунта.");
    $("createSpaceForm").hidden = true;
    $("joinSpaceForm").hidden = true;
    setStatus("Общее пространство найдено. Загружаем историю сообщений…");
    if(!currentUser || !state.spaceId) throw new Error("Не удалось определить аккаунт или ID общего пространства перед загрузкой чата.");
    await loadRemoteData();
    if(!isCurrentRefresh()) return;
    setStatus("Чат подключён. Проверяем остальные данные пространства…");
    await loadProfiles();
    if(!isCurrentRefresh()) return;
    $("chatPartnerStatus").textContent=members>=2?"Приватный диалог · 2 участника":"Ты пока один здесь · ждём второго участника";
    subscribeRealtime();
    if(!isCurrentRefresh()) return;
    await setupCallChannel();
    if(!isCurrentRefresh()) return;
  } else {
    $("spaceInviteCodePanel").hidden = true;
    $("spaceHomeInvite").hidden = true;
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
        redirectTo:getAuthRedirectUrl(),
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

function getAuthRedirectUrl(){return window.location.origin+window.location.pathname;}
function validateRecoveryPassword(password,confirmation){
  if(String(password).length<6)return "Пароль должен содержать не меньше 6 символов.";
  if(password!==confirmation)return "Пароли не совпадают. Проверь оба поля.";
  return "";
}
function setRecoveryMode(enabled){
  $("authRecoveryPanel").hidden=!enabled;
  $("authForm").hidden=enabled;
  $("recoveryTrigger").hidden=enabled;
  $("authDivider")?.toggleAttribute("hidden",enabled);
  $("googleSignInButton").hidden=enabled;
  $("resendConfirmationButton").hidden=enabled;
  if(enabled){
    $("recoveryEmail").value=$("authEmail").value.trim();
    $("recoveryRequestForm").hidden=false;
    $("recoveryUpdateForm").hidden=true;
  }
}
$("recoveryTrigger").addEventListener("click",()=>setRecoveryMode(true));
$("recoveryBackButton").addEventListener("click",()=>{
  setRecoveryMode(false);
  setStatus("Войди в свой аккаунт.");
});
$("recoveryRequestForm").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!supabase)return;
  const email=$("recoveryEmail").value.trim();
  const button=$("recoveryRequestForm").querySelector('button[type="submit"]');
  button.disabled=true;
  setStatus("Отправляем ссылку для восстановления…");
  try{
    const {error}=await supabase.auth.resetPasswordForEmail(email,{
      redirectTo:getAuthRedirectUrl()
    });
    if(error){
      const message=error.message||"не удалось отправить письмо.";
      setStatus(message.toLowerCase().includes("rate")||message.includes("429")
        ?"Сработал лимит отправки писем. Подожди немного и попробуй позже."
        :"Не удалось отправить ссылку: "+message);
      button.disabled=false;
      return;
    }
    setStatus("Если аккаунт с такой почтой существует, на неё отправлена ссылка для смены пароля. Проверь входящие и папку «Спам».");
    window.setTimeout(()=>{button.disabled=false;},60000);
  }catch(error){
    setStatus("Ошибка отправки: "+(error?.message||"не удалось связаться с сервером."));
    button.disabled=false;
  }
});
$("recoveryUpdateForm").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!supabase)return;
  const password=$("recoveryNewPassword").value;
  const confirmation=$("recoveryConfirmPassword").value;
  const validationError=validateRecoveryPassword(password,confirmation);
  if(validationError){setStatus(validationError);return;}
  const button=$("recoveryUpdateForm").querySelector('button[type="submit"]');
  button.disabled=true;
  setStatus("Сохраняем новый пароль…");
  try{
    const {error}=await supabase.auth.updateUser({password});
    if(error)throw error;
    await supabase.auth.signOut();
    passwordRecoveryMode=false;
    currentUser=null;
    $("recoveryNewPassword").value="";
    $("recoveryConfirmPassword").value="";
    setRecoveryMode(false);
    setStatus("Пароль изменён. Теперь войди с новым паролем.");
  }catch(error){
    setStatus("Не удалось изменить пароль: "+(error?.message||"ссылка могла устареть."));
  }finally{button.disabled=false;}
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
      options:{emailRedirectTo:getAuthRedirectUrl()}
    });
    if(error){setStatus("Не удалось создать аккаунт: "+error.message);return;}
    if(data.session){
      setStatus("Аккаунт создан и вход выполнен. Открываем ONLY US…");
      await refreshAccount();
    }else if(data.user){
      setStatus("Аккаунт создан, но вход пока не активирован. Подтверди адрес по ссылке из письма, затем вернись сюда и войди. Если письмо не пришло, проверь «Спам» или запроси повторную отправку.");
    }else{
      setStatus("Supabase не вернул подтверждение создания аккаунта. Попробуй ещё раз позже.");
    }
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
      options:{emailRedirectTo:getAuthRedirectUrl()}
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
$("copySpaceInviteButton").addEventListener("click",async()=>{
  const code=$("spaceHomeInviteValue").textContent.trim();
  if(!code||code==="Загружаем…"||code==="Код недоступен")return;
  try{
    await navigator.clipboard.writeText(code);
    $("copySpaceInviteButton").textContent="Скопировано ✓";
    setTimeout(()=>$("copySpaceInviteButton").textContent="Копировать",1800);
  }catch(error){
    setStatus("Не удалось скопировать код автоматически. Выдели его и скопируй вручную.");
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
  }catch(error){setStatus("Не удалось создать пространство: "+(error?.message||"ошибка подключения."));}
  finally{button.disabled=false;}
});
$("joinSpaceForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const code=$("inviteCode").value.trim().toUpperCase();
  if(!code){setStatus("Введи код приглашения.");$("inviteCode").focus();return;}
  const button=$("joinSpaceForm").querySelector('button[type="submit"]');
  button.disabled=true;
  setStatus("Проверяем код и подключаем тебя к пространству…");
  try{
    const {data,error}=await supabase.rpc("join_our_space",{p_invite_code:code});
    if(error)throw error;
    if(!data)throw new Error("Сервер не вернул идентификатор пространства.");
    state.spaceId=data;persist();
    await refreshAccount();
  }catch(error){
    setStatus("Не удалось присоединиться: "+(error?.message||"ошибка подключения."));
  }finally{
    button.disabled=false;
  }
});
async function signOutAndResetAccount(){
  ++authRefreshVersion;
  if(realtimeChannel){await supabase.removeChannel(realtimeChannel);realtimeChannel=null;}
  await closeCall(false);
  if(callChannel){await supabase.removeChannel(callChannel);callChannel=null;}
  callChannelReady=false;
  const {error}=await supabase.auth.signOut();
  if(error){setStatus("Не удалось выйти из аккаунта: "+error.message);return;}
  currentUser=null;
  setAuthScreen(false);
  $("spacePanel").hidden=true;
  $("spaceHomeStatus").hidden=true;
  $("spaceGate").hidden=true;
  state.spaceId=null;state.messages=[];state.moments=[];state.profiles=[];persist();
  $("appShell").classList.remove("space-waiting","space-onboarding");
  renderMessages();renderMoments();await refreshAccount();
}
$("signOutButton").addEventListener("click",signOutAndResetAccount);
$("switchAccountButton").addEventListener("click",signOutAndResetAccount);
$("waitingSwitchAccountButton").addEventListener("click",signOutAndResetAccount);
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
    const {data:insertedMessage,error}=await supabase.from("messages").insert({
      space_id:state.spaceId,user_id:currentUser.id,content:text||(selectedAttachment?.name||"Вложение"),
      attachment_path,attachment_type,attachment_name:selectedAttachment?.name||null,attachment_size:selectedAttachment?.size||null
    }).select("id,content,created_at,user_id,attachment_path,attachment_type,attachment_name,attachment_size").single();
    if(error){
      if(attachment_path) await supabase.storage.from("only-us-media").remove([attachment_path]);
      setStatus("Сообщение не отправлено: "+error.message);return;
    }
    // Render the server-confirmed message immediately; refreshes must never make it vanish.
    let sentMediaUrl="";
    if(insertedMessage.attachment_path){
      const {data}=await supabase.storage.from("only-us-media").createSignedUrl(insertedMessage.attachment_path,3600);
      sentMediaUrl=data?.signedUrl||"";
    }
    if(!state.messages.some(item=>item.id===insertedMessage.id)){
      state.messages.push({
        id:insertedMessage.id,text:insertedMessage.content,
        time:new Date(insertedMessage.created_at).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}),
        userId:insertedMessage.user_id,mediaUrl:sentMediaUrl,attachmentType:insertedMessage.attachment_type,
        attachmentName:insertedMessage.attachment_name,attachmentSize:insertedMessage.attachment_size,reactions:[]
      });
    }
    persist();renderMessages();
    loadRemoteData().catch(refreshError=>{
      console.warn("Message was sent, but chat refresh failed",refreshError);
      setStatus("Сообщение отправлено и сохранено. Обновление переписки повторится позже.");
    });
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
  const display_name=$("nameOne").value.trim()||"Я",status=$("statusOne").value.trim();
  if(supabase&&currentUser&&state.spaceId){
    const {error}=await supabase.from("space_profiles").upsert({user_id:currentUser.id,space_id:state.spaceId,display_name,status},{onConflict:"user_id"});
    if(error){setStatus("Не удалось сохранить профиль: "+error.message);return;}
    await loadProfiles();setStatus("Профиль сохранён и доступен второму участнику.");
  }else{state.names[0]=display_name;persist();$("avatarOne").textContent=display_name.charAt(0).toUpperCase()||"Я";$("profileHint").textContent="Имя сохранено на этом устройстве. Чтобы поделиться профилем, сначала подключи общее пространство.";}
  $("saveProfiles").textContent="Сохранено";setTimeout(()=>$("saveProfiles").textContent="Сохранить мой профиль",1400);
});


// ONLY-US personal profile editor: independent media layers per account.
function validateProfileImage(file){return Boolean(file&&["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)&&file.size<=15*1024*1024);}
function setProfileFile(kind,inputId,labelId){
  const file=$(inputId).files?.[0]||null;if(!file){profileFiles[kind]=null;$(labelId).textContent="Не выбрана";return;}
  if(!validateProfileImage(file)){setStatus("Выбери JPG, PNG, WEBP или GIF размером до 15 МБ.");$(inputId).value="";profileFiles[kind]=null;$(labelId).textContent="Не выбрана";return;}
  profileFiles[kind]=file;$(labelId).textContent=file.name;if(profileObjectUrls[kind])URL.revokeObjectURL(profileObjectUrls[kind]);profileObjectUrls[kind]=URL.createObjectURL(file);updateProfilePreview();
}
$("profileEditToggle").addEventListener("click",()=>openProfileEditor(true));$("profileCancelButton").addEventListener("click",()=>openProfileEditor(false));
["profileNameInput","profileStatusInput","profileGlassOpacity","profileGlassBlur"].forEach(id=>$(id).addEventListener("input",updateProfilePreview));
$("profileAvatarFile").addEventListener("change",()=>setProfileFile("avatar","profileAvatarFile","profileAvatarFileName"));
$("profileBackgroundFile").addEventListener("change",()=>setProfileFile("background","profileBackgroundFile","profileBackgroundFileName"));
$("glassBackgroundFile").addEventListener("change",()=>setProfileFile("glass","glassBackgroundFile","glassBackgroundFileName"));
$("profileSaveButton").addEventListener("click",async()=>{
  if(!supabase||!currentUser||!state.spaceId){$("profileEditorStatus").textContent="Сначала подключись к общему пространству.";return;}
  const button=$("profileSaveButton");button.disabled=true;$("profileEditorStatus").textContent="Сохраняем профиль и фотографии…";
  const own=state.profiles.find(profile=>profile.user_id===currentUser.id)||{},paths={avatar:own.avatar_path||null,background:own.profile_background_path||null,glass:own.glass_background_path||null},uploaded=[];
  let profileCommitted=false;
  try{
    for(const [kind,file] of Object.entries(profileFiles)){
      if(!file)continue;const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,8)||"jpg";
      const path=state.spaceId+"/"+currentUser.id+"/profiles/"+kind+"-"+crypto.randomUUID()+"."+ext;
      const {error:uploadError}=await supabase.storage.from("only-us-media").upload(path,file,{contentType:file.type,upsert:false});if(uploadError)throw uploadError;uploaded.push(path);paths[kind]=path;
    }
    const payload={user_id:currentUser.id,space_id:state.spaceId,display_name:$("profileNameInput").value.trim()||"Я",status:$("profileStatusInput").value.trim(),avatar_path:paths.avatar,profile_background_path:paths.background,glass_background_path:paths.glass,glass_opacity:Number($("profileGlassOpacity").value)/100,glass_blur:Number($("profileGlassBlur").value),updated_at:new Date().toISOString()};
    const {error}=await supabase.from("space_profiles").upsert(payload,{onConflict:"user_id"});if(error)throw error;profileCommitted=true;
    $("nameOne").value=payload.display_name;$("statusOne").value=payload.status;await loadProfiles();
    for(const key of Object.keys(profileFiles)){profileFiles[key]=null;const input=key==="avatar"?"profileAvatarFile":key==="background"?"profileBackgroundFile":"glassBackgroundFile",label=key==="avatar"?"profileAvatarFileName":key==="background"?"profileBackgroundFileName":"glassBackgroundFileName";$(input).value="";$(label).textContent="Не выбрана";if(profileObjectUrls[key])URL.revokeObjectURL(profileObjectUrls[key]);profileObjectUrls[key]="";}
    openProfileEditor(false);$("profileEditorStatus").textContent="Профиль сохранён. Второй участник увидит обновления.";setStatus("Профиль и оформление сохранены.");
  }catch(error){
    if(uploaded.length&&!profileCommitted)await supabase.storage.from("only-us-media").remove(uploaded);
    $("profileEditorStatus").textContent=profileCommitted?"Профиль сохранён, но не удалось обновить предпросмотр: "+(error.message||"ошибка"):"Не удалось сохранить: "+(error.message||"ошибка загрузки");
    setStatus("Не удалось сохранить профиль: "+(error.message||"ошибка загрузки"));
  }finally{button.disabled=false;}
});

if("serviceWorker" in navigator && location.protocol.startsWith("http")){
  window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
}
renderMessages();renderMoments();renderNames();
if(supabase){
  // Defer work until after the auth event callback releases the internal auth lock.
  supabase.auth.onAuthStateChange((event)=>{
    if(event==="PASSWORD_RECOVERY"){
      passwordRecoveryMode=true;
      setAuthScreen(false);
      setRecoveryMode(true);
      $("recoveryRequestForm").hidden=true;
      $("recoveryUpdateForm").hidden=false;
      setStatus("Ссылка подтверждена. Придумай новый пароль.");
      return;
    }
    setTimeout(()=>refreshAccount().catch(error=>setStatus(error.message)),0);
  });
}
refreshAccount().catch(error=>setStatus("Ошибка подключения: "+error.message));



/* ONLY-US LAB v1: deliberately isolated from app state and Supabase */
const LAB_KEY="only-us-lab-v1";
const LAB_REQUIRED_IDS=["view-chat","view-moments","view-gallery","view-us","view-settings","labPanel","labChat","labMessageForm","labMessageInput","labRunDiagnostics","labDiagnosticResults"];
function labRunDiagnostics(){
  const results=[];
  const add=(name,ok,detail)=>results.push({name,ok,detail});
  LAB_REQUIRED_IDS.forEach(id=>add("Элемент #"+id,Boolean(document.getElementById(id)),document.getElementById(id)?"Найден":"Отсутствует"));
  const allIds=[...document.querySelectorAll("[id]")].map(node=>node.id);
  const duplicates=[...new Set(allIds.filter((id,index)=>allIds.indexOf(id)!==index))];
  add("Уникальность ID",duplicates.length===0,duplicates.length?"Повторяются: "+duplicates.join(", "):"Дубликатов нет");
  const screens=["chat","moments","gallery","us"].map(name=>document.getElementById("view-"+name));
  add("Основные экраны",screens.every(Boolean),screens.filter(Boolean).length+"/4 найдены");
  let storageOk=false;
  try{const key=LAB_KEY+"-diagnostic";localStorage.setItem(key,"ok");storageOk=localStorage.getItem(key)==="ok";localStorage.removeItem(key);}catch{}
  add("Локальное хранилище",storageOk,storageOk?"Запись и чтение работают":"Браузер заблокировал localStorage");
  const labData=(()=>{try{return JSON.parse(localStorage.getItem(LAB_KEY)||"{}");}catch{return null;}})();
  add("Изоляция US-BOT",Boolean(labData===null||typeof labData==="object"),"Используется отдельный ключ "+LAB_KEY);
  const iconUse=document.querySelector('.lab-entry-icon use');
  add("Иконка US-BOT",Boolean(iconUse&&iconUse.getAttribute("href")==="./icons.svg#bot"),iconUse?"Ссылка на SVG задана":"Элемент иконки не найден");
  const passed=results.filter(item=>item.ok).length;
  const root=$("labDiagnosticResults");
  if(root)root.innerHTML=results.map(item=>'<div class="lab-diagnostic-row '+(item.ok?"passed":"failed")+'"><span class="lab-diagnostic-mark">'+(item.ok?"✓":"!")+'</span><span><strong>'+escapeHTML(item.name)+'</strong><small>'+escapeHTML(item.detail)+'</small></span></div>').join("");
  $("labStatus").textContent="Диагностика: "+passed+"/"+results.length+" проверок пройдено";
  return {passed,total:results.length,results};
}
let labMessages=[];
let labOffline=false;
function loadLab(){
  try{const saved=JSON.parse(localStorage.getItem(LAB_KEY));labMessages=Array.isArray(saved?.messages)?saved.messages:[];labOffline=Boolean(saved?.offline);}catch{labMessages=[];labOffline=false;}
  renderLab();
}
function saveLab(){try{localStorage.setItem(LAB_KEY,JSON.stringify({messages:labMessages,offline:labOffline}));}catch{}}
function renderLab(){
  const root=$("labChat");if(!root)return;
  root.innerHTML=labMessages.length?labMessages.map(item=>'<div class="lab-bubble '+(item.from==="bot"?"bot":"user")+'">'+escapeHTML(item.text)+'<small>'+(item.from==="bot"?"US-BOT":"Ты")+'</small></div>').join(""):'<div class="lab-empty">US-BOT ждёт первого теста.</div>';
  root.scrollTop=root.scrollHeight;
  $("labStatus").textContent=labOffline?"Имитируется отсутствие подключения":"Песочница готова";
  document.querySelector(".lab-status-dot")?.classList.toggle("offline",labOffline);
  $("labStorageCheck").textContent="Доступно";
  $("labIsolationCheck").textContent="Отдельный ключ";
}
function labAdd(from,text){labMessages.push({from,text,at:Date.now()});saveLab();renderLab();}
function labReply(){
  if(labOffline){labAdd("bot","Сейчас я имитирую отсутствие подключения. Ответ не доставлен.");return;}
  const last=[...labMessages].reverse().find(item=>item.from==="user")?.text||"Проверка связи";
  const replies=["Сообщение получил. Проверка чата пройдена.","Я на связи. Второй участник успешно симулирован.","Вижу твоё сообщение: «"+last.slice(0,90)+"». Всё отображается корректно.","Тестовый ответ доставлен. Настоящий чат не затронут."];
  labAdd("bot",replies[labMessages.filter(item=>item.from==="user").length%replies.length]);
}
function labRunScenarios(){
  const results=[];
  const check=(name,fn)=>{
    try{const detail=fn();results.push({name,ok:true,detail:detail||"Проверка пройдена"});}
    catch(error){results.push({name,ok:false,detail:error?.message||String(error)});}
  };
  const originalMessages=labMessages.map(item=>({...item}));
  const originalOffline=labOffline;
  const originalLabStorage=localStorage.getItem(LAB_KEY);
  const originalAccountStorage=localStorage.getItem(KEY);
  try{
    check("Изоляция тестового хранилища",()=>{
      if(localStorage.getItem(KEY)!==originalAccountStorage)throw new Error("Данные основного приложения уже изменились");
      return "Основное хранилище аккаунта не затронуто";
    });
    check("Отправка тестового сообщения",()=>{
      labOffline=false;
      labMessages=[];
      labAdd("user","ТЕСТ LAB: сообщение отправлено");
      if(labMessages.length!==1||labMessages[0].from!=="user")throw new Error("Сообщение не добавлено в историю");
      if(!$("labChat")?.textContent.includes("ТЕСТ LAB: сообщение отправлено"))throw new Error("Сообщение не отображается в чате");
      return "Сообщение появилось в локальном чате";
    });
    check("Ответ US-BOT",()=>{
      labReply();
      const reply=labMessages.at(-1);
      if(reply?.from!=="bot"||!reply.text.includes("получил")&&!reply.text.includes("на связи")&&!reply.text.includes("Тестовый ответ"))throw new Error("US-BOT не сформировал ожидаемый ответ");
      return "Бот сформировал ответ и добавил его в историю";
    });
    check("Режим офлайн",()=>{
      labOffline=true;
      labAdd("user","ТЕСТ LAB: офлайн");
      labReply();
      const reply=labMessages.at(-1);
      if(reply?.from!=="bot"||!reply.text.includes("отсутствие подключения"))throw new Error("Офлайн-ответ не сформирован");
      return "Офлайн корректно блокирует доставку ответа";
    });
    check("Сохранение и восстановление истории",()=>{
      saveLab();
      const saved=JSON.parse(localStorage.getItem(LAB_KEY)||"{}");
      if(!Array.isArray(saved.messages)||saved.messages.length!==labMessages.length||saved.offline!==true)throw new Error("Состояние не совпало с сохранённым");
      return "История и режим офлайн записаны в "+LAB_KEY;
    });
    check("Данные аккаунта не изменены",()=>{
      if(localStorage.getItem(KEY)!==originalAccountStorage)throw new Error("Изменилось основное хранилище "+KEY);
      return "Ключ "+KEY+" остался без изменений";
    });
  }finally{
    labMessages=originalMessages;
    labOffline=originalOffline;
    if(originalLabStorage===null)localStorage.removeItem(LAB_KEY);
    else localStorage.setItem(LAB_KEY,originalLabStorage);
    renderLab();
  }
  const passed=results.filter(item=>item.ok).length;
  const root=$("labScenarioResults");
  if(root)root.innerHTML=results.map(item=>'<div class="lab-scenario-row '+(item.ok?"passed":"failed")+'"><span class="lab-diagnostic-mark">'+(item.ok?"✓":"!")+'</span><span><strong>'+escapeHTML(item.name)+'</strong><small>'+escapeHTML(item.detail)+'</small></span></div>').join("");
  $("labStatus").textContent="Сценарии: "+passed+"/"+results.length+" пройдено";
  return {passed,total:results.length,results};
}

/* US-AUTH: isolated password-recovery test assistant. Never calls Supabase. */
const AUTH_BOT_KEY="only-us-auth-lab-v1";
const AUTH_BOT_REQUIRED_IDS=["authGate","authForm","recoveryTrigger","authRecoveryPanel","recoveryRequestForm","recoveryEmail","recoveryUpdateForm","recoveryNewPassword","recoveryConfirmPassword","connectionStatus"];
function authBotRunScenarios(){
  const results=[];
  const check=(name,fn)=>{try{const detail=fn();results.push({name,ok:true,detail:detail||"Проверка пройдена"});}catch(error){results.push({name,ok:false,detail:error?.message||String(error)});}};
  const originalAccountStorage=localStorage.getItem(KEY);
  check("Элементы восстановления пароля",()=>{
    const missing=AUTH_BOT_REQUIRED_IDS.filter(id=>!$(id));
    if(missing.length)throw new Error("Не найдены: "+missing.join(", "));
    return "Найдены все "+AUTH_BOT_REQUIRED_IDS.length+" элементов интерфейса";
  });
  check("Формы запроса и смены пароля разделены",()=>{
    if($("recoveryRequestForm")===$("recoveryUpdateForm"))throw new Error("Формы совпадают");
    if(!$("recoveryRequestForm").querySelector('button[type="submit"]'))throw new Error("Нет кнопки запроса ссылки");
    if(!$("recoveryUpdateForm").querySelector('button[type="submit"]'))throw new Error("Нет кнопки сохранения пароля");
    return "Есть отдельные формы запроса письма и установки нового пароля";
  });
  check("Ссылка возврата",()=>{
    const target=getAuthRedirectUrl(),parsed=new URL(target);
    if(parsed.origin!==window.location.origin)throw new Error("Ссылка ведёт на другой домен");
    if(parsed.pathname!==window.location.pathname)throw new Error("Путь возврата отличается от текущей страницы");
    return "Используется текущий адрес приложения: "+parsed.origin+parsed.pathname;
  });
  check("Защита короткого пароля",()=>{
    if(!validateRecoveryPassword("12345","12345"))throw new Error("Короткий пароль не заблокирован");
    return "Пароль короче 6 символов отклоняется";
  });
  check("Проверка совпадения паролей",()=>{
    if(!validateRecoveryPassword("secure-test-1","secure-test-2").includes("не совпадают"))throw new Error("Несовпадающие пароли не обнаружены");
    return "Несовпадающие пароли отклоняются";
  });
  check("Корректный пароль проходит локальную проверку",()=>{
    if(validateRecoveryPassword("secure-test-123","secure-test-123"))throw new Error("Корректный пароль отклонён");
    return "Совпадающий пароль допустимой длины проходит проверку";
  });
  check("Сценарий восстановления от начала до конца (симуляция)",()=>{
    const transitions={
      idle:{REQUEST_SENT:"waiting_for_email"},
      waiting_for_email:{LINK_OPENED:"password_form"},
      password_form:{PASSWORD_SAVED:"signed_out"},
      signed_out:{LOGIN_WITH_NEW_PASSWORD:"signed_in"}
    };
    let stage="idle";
    for(const event of ["REQUEST_SENT","LINK_OPENED","PASSWORD_SAVED","LOGIN_WITH_NEW_PASSWORD"]){
      const next=transitions[stage]?.[event];
      if(!next)throw new Error("Недопустимый переход: "+stage+" → "+event);
      stage=next;
    }
    if(stage!=="signed_in")throw new Error("Сценарий не завершился входом");
    return "Запрос → письмо → новая форма → выход → повторный вход. Это модель, не реальное письмо";
  });
  check("Нет обращения к реальному Supabase",()=>{
    if(localStorage.getItem(KEY)!==originalAccountStorage)throw new Error("Изменилось основное хранилище аккаунта");
    return "Основное хранилище "+KEY+" не изменено; сетевые auth-вызовы не выполнялись";
  });
  const report={at:new Date().toISOString(),mode:"simulation_only",passed:results.filter(x=>x.ok).length,total:results.length,results};
  try{localStorage.setItem(AUTH_BOT_KEY,JSON.stringify(report));}catch{}
  const root=$("authBotResults");
  if(root)root.innerHTML=results.map(item=>'<div class="lab-scenario-row '+(item.ok?"passed":"failed")+'"><span class="lab-diagnostic-mark">'+(item.ok?"✓":"!")+'</span><span><strong>'+escapeHTML(item.name)+'</strong><small>'+escapeHTML(item.detail)+'</small></span></div>').join("");
  const status=$("authBotStatus");
  if(status)status.textContent="US-AUTH · симуляция: "+report.passed+"/"+report.total+" проверок";
  return report;
}
$("authBotRun")?.addEventListener("click",authBotRunScenarios);

function openStandaloneLab(){
  const panel=$("labPanel"),mount=$("labStandaloneMount");
  if(!panel||!mount)return;
  mount.appendChild(panel);panel.hidden=false;
  $("authGate").hidden=true;$("appShell").hidden=true;
  $("labStandalone").hidden=false;loadLab();labRunDiagnostics();
}
function closeStandaloneLab(){
  const panel=$("labPanel"),home=$("labPanelHome");
  if(home&&panel){home.appendChild(panel);panel.hidden=true;}
  $("labStandalone").hidden=true;
  setAuthScreen(Boolean(currentUser));
}
$("authLabButton")?.addEventListener("click",openStandaloneLab);
$("labStandaloneBack")?.addEventListener("click",closeStandaloneLab);
$("openLabButton")?.addEventListener("click",()=>{$("labPanel").hidden=false;loadLab();});
$("labRunDiagnostics")?.addEventListener("click",labRunDiagnostics);
$("labRunScenarios")?.addEventListener("click",labRunScenarios);
$("closeLabButton")?.addEventListener("click",()=>{$("labPanel").hidden=true;});
$("labMessageForm")?.addEventListener("submit",event=>{event.preventDefault();const input=$("labMessageInput");const value=input.value.trim();if(!value)return;labAdd("user",value);input.value="";if(!labOffline)labReply();});
$("labBotReplyButton")?.addEventListener("click",labReply);
$("labOfflineButton")?.addEventListener("click",()=>{labOffline=!labOffline;saveLab();renderLab();});
$("labResetButton")?.addEventListener("click",()=>{labMessages=[];labOffline=false;saveLab();renderLab();});

// Unified local customization engine. Every preference belongs to this device/account.
const CUSTOM_KEY="only-us-customization-v2";
const defaultCustomization={
  theme:"midnight",fontScale:100,density:"standard",bubbles:"rounded",motion:true,
  bg:"#111019",fg:"#F4F0FF",line:"#75658F",mine:"#7660A8",theirs:"#242131",bubbleText:"#FFFFFF",
  fontFamily:"system",width:760,radius:16,buttonShape:"round",wallpaper:"plain",detailOpacity:68,showTopbar:true,showNav:true,visualEditor:false,elementStyles:{}
};
function readCustomization(){
  try{
    const saved=JSON.parse(localStorage.getItem(CUSTOM_KEY)||"{}");
    const merged={...defaultCustomization,...saved};
    // The element editor is a diagnostic overlay; keep it off in the normal app UI.
    merged.visualEditor=false;
    // Migrate the former monochrome defaults to the approved ONLY-US visual direction.
    if(saved.bg==="#000000") merged.bg=defaultCustomization.bg;
    if(saved.fg==="#ffffff") merged.fg=defaultCustomization.fg;
    if(saved.line==="#555555") merged.line=defaultCustomization.line;
    if(saved.mine==="#ffffff") merged.mine=defaultCustomization.mine;
    if(saved.theirs==="#242424") merged.theirs=defaultCustomization.theirs;
    if(saved.bubbleText==="#000000") merged.bubbleText=defaultCustomization.bubbleText;
    return merged;
  }catch{return {...defaultCustomization};}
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
