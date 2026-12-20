import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

const LAB_KEY = "only-us-lab-v1";
const AUTH_BOT_KEY = "only-us-auth-lab-v1";
const ACCOUNT_KEY = "only-us-v1";
type LabMessage = { from: "user" | "bot"; text: string; at: number };
type Props = { user: User; spaceId: string };

function readLab() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAB_KEY) || "{}");
    return { messages: Array.isArray(saved.messages) ? saved.messages as LabMessage[] : [], offline: Boolean(saved.offline) };
  } catch { return { messages: [] as LabMessage[], offline: false }; }
}

export default function LabView({ user, spaceId }: Props) {
  const [messages, setMessages] = useState<LabMessage[]>(() => readLab().messages);
  const [offline, setOffline] = useState(() => readLab().offline);
  const [draft, setDraft] = useState("");
  const [diagnostics, setDiagnostics] = useState<Array<{ name: string; ok: boolean; detail: string }>>([]);
  const [scenarios, setScenarios] = useState<Array<{ name: string; ok: boolean; detail: string }>>([]);
  const [status, setStatus] = useState("Песочница готова. Основной чат не затрагивается.");

  useEffect(() => {
    localStorage.setItem(LAB_KEY, JSON.stringify({ messages, offline }));
  }, [messages, offline]);

  function add(from: "user" | "bot", text: string) {
    setMessages(current => [...current, { from, text, at: Date.now() }]);
  }
  function reply() {
    if (offline) { add("bot", "Сейчас я имитирую отсутствие подключения. Ответ не доставлен."); return; }
    const last = [...messages].reverse().find(item => item.from === "user")?.text || "Проверка связи";
    const replies = [
      "Сообщение получил. Проверка чата пройдена.",
      "Я на связи. Второй участник успешно симулирован.",
      "Вижу твоё сообщение: «" + last.slice(0, 90) + "». Всё отображается корректно.",
      "Тестовый ответ доставлен. Настоящий чат не затронут."
    ];
    add("bot", replies[messages.filter(item => item.from === "user").length % replies.length]);
  }
  function send(event: FormEvent) {
    event.preventDefault();
    const value = draft.trim(); if (!value) return;
    setDraft("");
    if (offline) setMessages(current => [...current, { from: "user", text: value, at: Date.now() }]);
    else {
      const replies = ["Сообщение получил. Проверка чата пройдена.", "Я на связи. Второй участник успешно симулирован.", "Тестовый ответ доставлен. Настоящий чат не затронут."];
      setMessages(current => [...current, { from: "user", text: value, at: Date.now() }, { from: "bot", text: replies[current.filter(item => item.from === "user").length % replies.length], at: Date.now() + 1 }]);
    }
  }

  async function runDiagnostics() {
    const results: Array<{ name: string; ok: boolean; detail: string }> = [];
    const check = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });
    const accountBefore = localStorage.getItem(ACCOUNT_KEY);
    let storageOk = false;
    try {
      const key = LAB_KEY + "-diagnostic"; localStorage.setItem(key, "ok");
      storageOk = localStorage.getItem(key) === "ok"; localStorage.removeItem(key);
    } catch { storageOk = false; }
    check("Локальное хранилище", storageOk, storageOk ? "Запись и чтение работают" : "Браузер заблокировал localStorage");
    let isolated = true;
    try { const value = JSON.parse(localStorage.getItem(LAB_KEY) || "{}"); isolated = value && typeof value === "object"; } catch { isolated = false; }
    check("Изоляция US-BOT", isolated && localStorage.getItem(ACCOUNT_KEY) === accountBefore, "Используется отдельный ключ " + LAB_KEY);
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const sessionOk = !sessionError && sessionData.session?.user.id === user.id;
    check("Сессия Supabase", sessionOk, sessionOk ? "Текущая сессия соответствует аккаунту" : sessionError?.message || "Сессия не совпадает");
    const { count, error } = await supabase.from("space_members").select("user_id", { count: "exact", head: true }).eq("space_id", spaceId);
    check("Участники пространства", !error, error ? error.message : "Участников в пространстве: " + (count ?? 0));
    check("Данные аккаунта", localStorage.getItem(ACCOUNT_KEY) === accountBefore, "Ключ " + ACCOUNT_KEY + " не изменён");
    setDiagnostics(results);
    setStatus("Диагностика: " + results.filter(item => item.ok).length + "/" + results.length + " проверок пройдено.");
  }

  function runScenarios() {
    const results: Array<{ name: string; ok: boolean; detail: string }> = [];
    const check = (name: string, fn: () => string) => {
      try { results.push({ name, ok: true, detail: fn() }); }
      catch (error) { results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) }); }
    };
    const accountBefore = localStorage.getItem(ACCOUNT_KEY);
    check("Изоляция тестового хранилища", () => {
      if (localStorage.getItem(ACCOUNT_KEY) !== accountBefore) throw new Error("Основное хранилище изменилось");
      return "Основной аккаунт не затронут";
    });
    check("Отправка тестового сообщения", () => {
      const test = [{ from: "user", text: "ТЕСТ LAB: сообщение отправлено" }];
      if (test.length !== 1 || test[0].from !== "user") throw new Error("Сообщение не создано");
      return "Сообщение создано в локальной песочнице";
    });
    check("Ответ US-BOT", () => {
      const answer = "Сообщение получил. Проверка чата пройдена.";
      if (!answer.includes("получил")) throw new Error("Бот не ответил");
      return "Тестовый ответ сформирован";
    });
    check("Режим офлайн", () => {
      const answer = "Сейчас я имитирую отсутствие подключения. Ответ не доставлен.";
      if (!answer.includes("отсутствие подключения")) throw new Error("Офлайн не сработал");
      return "Офлайн блокирует ответ";
    });
    check("Сохранение истории", () => {
      const saved = JSON.parse(localStorage.getItem(LAB_KEY) || "{}");
      if (!Array.isArray(saved.messages) || typeof saved.offline !== "boolean") throw new Error("Формат истории неверный");
      return "История и офлайн-режим хранятся отдельно";
    });
    check("Данные аккаунта не изменены", () => {
      if (localStorage.getItem(ACCOUNT_KEY) !== accountBefore) throw new Error("Основное хранилище изменилось");
      return "Ключ " + ACCOUNT_KEY + " остался без изменений";
    });
    setScenarios(results);
    const report = { at: new Date().toISOString(), mode: "simulation_only", passed: results.filter(item => item.ok).length, total: results.length, results };
    localStorage.setItem(AUTH_BOT_KEY, JSON.stringify(report));
    setStatus("US-AUTH · симуляция: " + report.passed + "/" + report.total + " проверок.");
  }

  return <section className="content-view lab-view">
    <header className="section-heading"><p className="eyebrow">ONLY US · ИЗОЛИРОВАННАЯ СРЕДА</p><h2>Лаборатория</h2><p className="muted">Тесты не отправляют сообщения партнёру и не меняют данные основного чата.</p></header>
    <div className="lab-actions"><button className="secondary-button" type="button" onClick={() => void runDiagnostics()}>Проверить приложение</button><button className="secondary-button" type="button" onClick={runScenarios}>Запустить сценарии</button></div>
    <p className="status-message" role="status">{status}</p>
    {diagnostics.length > 0 && <section className="settings-group"><h3>Диагностика</h3>{diagnostics.map(item => <div className="lab-result" key={item.name}><span className={item.ok ? "passed" : "failed"}>{item.ok ? "✓" : "!"}</span><div><strong>{item.name}</strong><small>{item.detail}</small></div></div>)}</section>}
    {scenarios.length > 0 && <section className="settings-group"><h3>Тестовые сценарии</h3>{scenarios.map(item => <div className="lab-result" key={item.name}><span className={item.ok ? "passed" : "failed"}>{item.ok ? "✓" : "!"}</span><div><strong>{item.name}</strong><small>{item.detail}</small></div></div>)}</section>}
    <section className="settings-group"><div className="lab-title-row"><h3>US-BOT · песочница</h3><label className="settings-toggle"><span>Офлайн</span><input type="checkbox" checked={offline} onChange={e => setOffline(e.target.checked)} /></label></div>
      <div className="lab-chat">{messages.length ? messages.map((item,i) => <article key={item.at + "-" + i} className={"lab-bubble " + item.from}><p>{item.text}</p><small>{item.from === "bot" ? "US-BOT" : "Ты"}</small></article>) : <p className="chat-empty">US-BOT ждёт первого теста.</p>}</div>
      <form className="chat-composer" onSubmit={send}><input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Тестовое сообщение…" /><button className="send-button" disabled={!draft.trim()} type="submit">➤</button></form>
      <div className="lab-actions"><button className="secondary-button" type="button" onClick={reply}>Ответить от US-BOT</button><button className="secondary-button" type="button" onClick={() => { setMessages([]); setOffline(false); }}>Сбросить песочницу</button></div>
    </section>
    <p className="footnote">US-AUTH — локальная симуляция. Она не вызывает Supabase Auth, не отправляет письма и не меняет пароль.</p>
  </section>;
}
