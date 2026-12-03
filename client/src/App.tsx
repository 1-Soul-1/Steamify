import React, { useEffect, useState, useRef } from 'react'
import { login, me, register, startTestStream, stopTestStream, getStreams, type User } from './api'
import { Chat } from './Chat'
import { Stream } from './Stream'
import './App.css'

type Mode = "login" | "register"

function App() {
  const [mode, setMode] = useState<Mode>("login")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("token"))
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)

  const [currentRoom, setCurrentRoom] = useState<string | null>(null)
  const [rooms, setRooms] = useState<string[]>([])
  const [newRoomName, setNewRoomName] = useState("")
  const [hasCamera, setHasCamera] = useState<boolean | null>(null)
  const [isLive, setIsLive] = useState(false)
  const [isBroadcaster, setIsBroadcaster] = useState(false)
  const [viewerCount, setViewerCount] = useState(0) // Счетчик зрителей

  const videoWs = useRef<WebSocket | null>(null)
  const mediaRecorder = useRef<MediaRecorder | null>(null)

  // Определяем, мобильное ли устройство
  const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)

  useEffect(() => {
    if (!token) { setUser(null); return }
    me().then(setUser).catch(() => { localStorage.removeItem('token'); setToken(null) })
  }, [token])

  useEffect(() => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setHasCamera(false); return;
    }
    navigator.mediaDevices.getUserMedia({ video: true })
      .then((stream) => { setHasCamera(true); stream.getTracks().forEach(t => t.stop()); })
      .catch(() => setHasCamera(false));
  }, [])

  useEffect(() => {
    if (token && user && !currentRoom) {
      const fetchRooms = () => getStreams().then(setRooms).catch(console.error);
      fetchRooms();
      const interval = setInterval(fetchRooms, 3000);
      return () => clearInterval(interval);
    }
  }, [token, user, currentRoom]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(""); setNotice(""); setBusy(true)
    try {
      if (mode === "register") { await register(email, password); setNotice("Аккаунт создан.") }
      const { access_token } = await login(email, password)
      localStorage.setItem("token", access_token); setToken(access_token)
    } catch (err) { setError(err instanceof Error ? err.message : "Ошибка") } finally { setBusy(false) }
  }

  const log_out = () => {
    if (isLive) handleStopStream()
    localStorage.removeItem("token"); setToken(null); setUser(null); setPassword(""); setCurrentRoom(null)
  }

  const handleStartStream = async () => {
    if (!currentRoom) return;
    try { await startTestStream(currentRoom); setTimeout(() => setIsLive(true), 2000) } catch (e) { setError("Ошибка") }
  }

  // Запуск трансляции (камера или экран)
  const startVideoBroadcast = async (source: 'camera' | 'screen') => {
    if (!currentRoom) return;
    try {
      let stream: MediaStream;
      
      if (source === 'screen') {
        if (!navigator.mediaDevices.getDisplayMedia) {
          alert("Ваш браузер не поддерживает трансляцию экрана."); return;
        }
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: {max: 30 }},
          audio: true,
          selfBrowserSurface: "exclude"
        } as DisplayMediaStreamOptions);
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      }
      
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      videoWs.current = new WebSocket(`${protocol}//${window.location.host}/go/ws-video?room=${encodeURIComponent(currentRoom)}`);
      
      videoWs.current.onopen = () => {
        setIsLive(true);
        setIsBroadcaster(true);
        const options = { mimeType: 'video/webm; codecs=vp8,opus' };
        const recorder = new MediaRecorder(stream, options);
        mediaRecorder.current = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0 && videoWs.current?.readyState === WebSocket.OPEN) {
            videoWs.current.send(e.data);
          }
        };
        
        recorder.start(250);

        // Если пользователь нажал "Остановить" в системном окне
        stream.getVideoTracks()[0].onended = () => {
          handleStopStream();
        };
      };
    } catch (err) {
      console.error("Ошибка запуска:", err);
      alert("Не удалось начать трансляцию.");
    }
  }

  const handleStopStream = async () => {
    if (!currentRoom) return;
    if (mediaRecorder.current && mediaRecorder.current.state !== 'inactive') mediaRecorder.current.stop();
    if (videoWs.current) { videoWs.current.close(); videoWs.current = null; }
    await stopTestStream(currentRoom);
    setIsLive(false);
    setIsBroadcaster(false);
  }

  if (token && !user) return <div>Проверяем токен...</div>

  // --- ЛОББИ ---
  if (token && user && !currentRoom) return (
    <div style={{ padding: '40px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px', minHeight: '100vh', background: 'var(--bg)' }}>
      <h1>Streamify</h1>
      <p style={{ color: 'var(--text)' }}>Пользователь: {user.email} <button onClick={log_out} className="secondary" style={{ width: 'auto', padding: '2px 10px', marginLeft: '10px', fontSize: '12px' }}>Выйти</button></p>
      
      <div className="card" style={{ width: '100%', maxWidth: '400px' }}>
        <h3>Создать трансляцию</h3>
        <input type="text" value={newRoomName} onChange={e => setNewRoomName(e.target.value)} placeholder="Название комнаты..." />
        <button onClick={() => { if(newRoomName.trim()) setCurrentRoom(newRoomName.trim()) }}>Создать</button>
      </div>

      <div className="card" style={{ width: '100%', maxWidth: '400px' }}>
        <h3>Активные трансляции</h3>
        {rooms.length === 0 ? <p style={{ textAlign: 'center', fontSize: '14px', color: 'var(--text)' }}>Пока нет активных стримов</p> : (
          <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {rooms.map(r => (
              <li key={r} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                <span>{r}</span>
                <button onClick={() => { setCurrentRoom(r); setIsLive(true); }} style={{ width: 'auto', padding: '5px 15px', background: 'var(--accent)' }}>Смотреть</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )

  // --- ИНТЕРФЕЙС ТРАНСЛЯЦИИ ---
  if (token && user && currentRoom) return (
    <div className="app-layout">
      <div className="sidebar">
        <div className="card" style={{ textAlign: 'center', padding: '20px' }}>
          <button onClick={() => { setCurrentRoom(null); setIsLive(false); setIsBroadcaster(false); handleStopStream(); }} className="secondary" style={{ marginBottom: '15px' }}>← Назад в лобби</button>
          <h2>Комната: {currentRoom}</h2>
          <p style={{ fontSize: '14px', color: 'var(--accent)', margin: '5px 0 15px 0' }}>Зрителей онлайн: {viewerCount}</p>
          
          {hasCamera === false && (
            <div className="error" style={{ marginBottom: '15px', background: 'var(--border)', color: 'var(--text-h)', fontSize: '13px' }}>
              ⚠️ Камера не найдена.
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {!isLive ? (
              <>
                <button onClick={handleStartStream} style={{ background: '#22c55e', color: '#fff' }}>🟢 Тестовый стрим</button>
                {/* Если телефон — предлагаем камеру, если ПК — экран */}
                {isMobile ? (
                   <button onClick={() => startVideoBroadcast('camera')} style={{ background: '#3b82f6', color: '#fff' }}>📷 Транслировать камеру</button>
                ) : (
                   <button onClick={() => startVideoBroadcast('screen')} style={{ background: '#3b82f6', color: '#fff' }}>🖥️ Транслировать экран</button>
                )}
              </>
            ) : (
              <button onClick={handleStopStream} style={{ background: '#ef4444', color: '#fff' }}>🔴 Закончить стрим</button>
            )}
          </div>
        </div>
        
        {/* Передаем счетчик зрителей в чат */}
        <Chat token={token} room={currentRoom} onCountUpdate={setViewerCount} />
      </div>
      
      <div className="main-content">
        {isBroadcaster ? (
          <div style={{ color: 'var(--text)', textAlign: 'center', padding: '20px' }}>
            <span style={{ fontSize: '48px', display: 'block', marginBottom: '10px' }}>📡</span>
            <h3>Вы ведете трансляцию</h3>
            <p style={{ fontSize: '14px', opacity: 0.8 }}>Предпросмотр скрыт, чтобы экран не дублировался</p>
          </div>
        ) : (
          <Stream room={currentRoom} isLive={isLive} />
        )}
      </div>
    </div>
  )

  // --- АВТОРИЗАЦИЯ ---
  return (
    <>
      <form onSubmit={submit}>
        <h1>Streamify</h1>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button type='button' className={mode === "login" ? "active" : ""} onClick={() => { setMode('login'); setError(""); setNotice(""); }}>Вход</button>
          <button type='button' className={mode === "register" ? "active" : ""} onClick={() => { setMode('register'); setError(""); setNotice(""); }}>Регистрация</button>
        </div>
        <label>Email</label>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder='Введите email' />
        <label>Пароль</label>
        <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder='Введите пароль' />
        <button className='submit' disabled={busy}>{busy ? "Подождите..." : mode === "login" ? "Войти" : "Создать аккаунт"}</button>
        {error && <div className="error">{error}</div>}
        {notice && !error && <div style={{ color: 'var(--accent)', textAlign: 'center' }}>{notice}</div>}
      </form>
    </>
  )
}

export default App