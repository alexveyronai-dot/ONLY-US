import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

type Kind = "audio" | "video";
type Signal = { id: string; sender_id: string; event: string; payload: Record<string, unknown> };
type Props = { spaceId: string; user: User };

export default function CallPanel({ spaceId, user }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [callStatus, setCallStatus] = useState("");
  const [incoming, setIncoming] = useState(false);
  const [kind, setKind] = useState<Kind>("audio");
  const [active, setActive] = useState(false);
  const [channelReady, setChannelReady] = useState(false);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const remoteRef = useRef<MediaStream | null>(null);
  const callIdRef = useRef<string | null>(null);
  const pendingOfferRef = useRef<Record<string, unknown> | null>(null);
  const queuedIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const readyIceRef = useRef(false);
  const queueRef = useRef(Promise.resolve());
  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const remoteAudio = useRef<HTMLAudioElement>(null);

  const sendSignal = useCallback(async (event: string, payload: Record<string, unknown> = {}) => {
    if (!callIdRef.current) throw new Error("Звонок уже завершён.");
    const { error } = await supabase.from("call_signals").insert({
      space_id: spaceId, sender_id: user.id, event,
      payload: { ...payload, callId: callIdRef.current }
    });
    if (error) throw error;
  }, [spaceId, user.id]);

  const closeCall = useCallback(async (notify = false, eventName = "call-hangup") => {
    if (notify && callIdRef.current) {
      try { await sendSignal(eventName); } catch { /* connection may already be gone */ }
    }
    peerRef.current?.close(); peerRef.current = null;
    localRef.current?.getTracks().forEach(track => track.stop()); localRef.current = null;
    remoteRef.current = null; queuedIceRef.current = []; pendingIceRef.current = []; readyIceRef.current = false;
    pendingOfferRef.current = null; callIdRef.current = null;
    if (localVideo.current) localVideo.current.srcObject = null;
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
    if (remoteAudio.current) remoteAudio.current.srcObject = null;
    setIncoming(false); setActive(false); setCallStatus("");
  }, [sendSignal]);

  const drainIce = useCallback(async () => {
    if (!peerRef.current?.remoteDescription) return;
    for (const candidate of queuedIceRef.current.splice(0)) {
      try { await peerRef.current.addIceCandidate(candidate); } catch (error) { console.warn("ICE candidate rejected", error); }
    }
  }, []);

  const makePeer = useCallback(async (callKind: Kind) => {
    const peer = new RTCPeerConnection({ iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" }
    ] });
    peerRef.current = peer;
    localRef.current?.getTracks().forEach(track => peer.addTrack(track, localRef.current!));
    peer.onicecandidate = event => {
      if (!event.candidate) return;
      const candidate = event.candidate.toJSON();
      if (!readyIceRef.current) pendingIceRef.current.push(candidate);
      else void sendSignal("call-ice", { candidate }).catch(error => setCallStatus("Проблема с ICE: " + error.message));
    };
    peer.ontrack = event => {
      if (!remoteRef.current) remoteRef.current = new MediaStream();
      if (!remoteRef.current.getTracks().some(track => track.id === event.track.id)) remoteRef.current.addTrack(event.track);
      if (remoteVideo.current) remoteVideo.current.srcObject = remoteRef.current;
      if (remoteAudio.current) remoteAudio.current.srcObject = remoteRef.current;
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") setCallStatus(callKind === "video" ? "Видеозвонок подключён" : "Аудиозвонок подключён");
      if (peer.connectionState === "failed") setCallStatus("Не удалось соединиться. Проверьте интернет и попробуйте ещё раз.");
    };
    return peer;
  }, [sendSignal]);

  const getMedia = async (callKind: Kind) => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Браузер не поддерживает доступ к камере и микрофону.");
    return navigator.mediaDevices.getUserMedia({ audio: true, video: callKind === "video" ? { facingMode: "user" } : false });
  };

  const startCall = async (callKind: Kind) => {
    if (!channelReady) { setCallStatus("Канал звонка подключается. Подожди пару секунд."); return; }
    if (peerRef.current || pendingOfferRef.current) { setCallStatus("Сначала заверши текущий звонок."); return; }
    try {
      callIdRef.current = crypto.randomUUID(); setKind(callKind); setActive(true); setExpanded(true);
      localRef.current = await getMedia(callKind);
      if (localVideo.current) localVideo.current.srcObject = localRef.current;
      const peer = await makePeer(callKind);
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await sendSignal("call-offer", { kind: callKind, description: peer.localDescription?.toJSON() });
      readyIceRef.current = true;
      for (const candidate of pendingIceRef.current.splice(0)) await sendSignal("call-ice", { candidate });
      setCallStatus(callKind === "video" ? "Вызываем по видео…" : "Вызываем…");
    } catch (error) {
      await closeCall(false);
      setCallStatus("Не удалось начать звонок: " + (error instanceof Error ? error.message : "ошибка"));
    }
  };

  const acceptCall = async () => {
    const offer = pendingOfferRef.current;
    if (!offer) return;
    try {
      const callKind = offer.kind as Kind;
      setKind(callKind); setIncoming(false); setActive(true);
      localRef.current = await getMedia(callKind);
      if (localVideo.current) localVideo.current.srcObject = localRef.current;
      const peer = await makePeer(callKind);
      await peer.setRemoteDescription(offer.description as RTCSessionDescriptionInit);
      await drainIce();
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await sendSignal("call-answer", { description: peer.localDescription?.toJSON() });
      readyIceRef.current = true;
      for (const candidate of pendingIceRef.current.splice(0)) await sendSignal("call-ice", { candidate });
      setCallStatus("Подключаем звонок…");
    } catch (error) {
      await closeCall(true, "call-reject");
      setCallStatus("Не удалось принять звонок: " + (error instanceof Error ? error.message : "ошибка"));
    }
  };

  useEffect(() => {
    let alive = true;
    const channel = supabase.channel("only-us-call-" + spaceId)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "call_signals", filter: "space_id=eq." + spaceId }, payload => {
        queueRef.current = queueRef.current.then(async () => {
          const row = payload.new as Signal;
          if (!alive || row.sender_id === user.id) return;
          const data = row.payload || {};
          if (data.callId !== callIdRef.current && row.event !== "call-offer") return;
          if (row.event === "call-offer") {
            if (peerRef.current || pendingOfferRef.current || !["audio", "video"].includes(String(data.kind))) return;
            callIdRef.current = String(data.callId);
            pendingOfferRef.current = data;
            setKind(data.kind as Kind); setIncoming(true); setExpanded(true);
            setCallStatus(data.kind === "video" ? "Входящий видеозвонок" : "Входящий аудиозвонок");
          } else if (row.event === "call-answer" && peerRef.current) {
            await peerRef.current.setRemoteDescription(data.description as RTCSessionDescriptionInit);
            await drainIce(); setCallStatus("Собеседник ответил. Соединяем…");
          } else if (row.event === "call-ice" && data.candidate) {
            if (peerRef.current?.remoteDescription) await peerRef.current.addIceCandidate(data.candidate as RTCIceCandidateInit);
            else queuedIceRef.current.push(data.candidate as RTCIceCandidateInit);
          } else if (row.event === "call-reject") {
            await closeCall(false); setCallStatus("Звонок отклонён.");
          } else if (row.event === "call-hangup") {
            await closeCall(false); setCallStatus("Собеседник завершил звонок.");
          }
          await supabase.from("call_signals").delete().eq("id", row.id);
        }).catch(error => setCallStatus("Ошибка звонка: " + error.message));
      })
      .subscribe(status => {
        if (!alive) return;
        const ready = status === "SUBSCRIBED";
        setChannelReady(ready);
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setCallStatus("Не удалось подключить канал звонка.");
        if (ready) void supabase.from("call_signals").delete().eq("space_id", spaceId).lt("created_at", new Date(Date.now() - 5 * 60 * 1000).toISOString());
      });
    return () => { alive = false; void supabase.removeChannel(channel); void closeCall(false); };
  }, [spaceId, user.id, closeCall, drainIce]);

  return <div className="call-tools">
    <button className="call-tools-toggle" type="button" onClick={() => setExpanded(value => !value)} aria-expanded={expanded}>Связь {incoming ? "· входящий" : ""}</button>
    {expanded && <div className="call-tools-panel">
      <div className="call-tools-actions">
        <button type="button" disabled={!channelReady || active || incoming} onClick={() => void startCall("audio")}>Аудиозвонок</button>
        <button type="button" disabled={!channelReady || active || incoming} onClick={() => void startCall("video")}>Видеозвонок</button>
        {incoming && <><button type="button" onClick={() => void acceptCall()}>Принять</button><button type="button" onClick={() => void closeCall(true, "call-reject")}>Отклонить</button></>}
        {active && <button type="button" onClick={() => void closeCall(true)}>Завершить</button>}
      </div>
      {(active || incoming) && <div className={"call-media " + (kind === "video" ? "video" : "audio")}>
        {kind === "video" && <><video ref={remoteVideo} autoPlay playsInline /><video ref={localVideo} autoPlay muted playsInline /></>}
        {kind === "audio" && <><audio ref={remoteAudio} autoPlay /><audio ref={localVideo as unknown as React.RefObject<HTMLAudioElement>} autoPlay muted /></>}
      </div>}
      {callStatus && <p role="status">{callStatus}</p>}
    </div>}
  </div>;
}
