import React, { useEffect, useRef, useState, useCallback } from 'react'

const DEFAULT_VIDEO_ID = 'gkCKTuR-ECI'
const DEFAULT_LIST_ID = 'RDgkCKTuR-ECI'

function formatTime(sec) {
  if (!sec || Number.isNaN(sec)) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function thumbUrl(id) {
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null
}

// IST clock, formatted like "3:54 pm"
function useISTClock() {
  const [now, setNow] = useState('')
  useEffect(() => {
    const tick = () => {
      const parts = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(new Date())
      setNow(parts.replace(/\s?(AM|PM)/i, (m) => m.trim().toLowerCase()))
    }
    tick()
    const id = setInterval(tick, 15000)
    return () => clearInterval(id)
  }, [])
  return now
}

// gently drifting "online" count so it feels alive
function useOnlineCount() {
  const [count, setCount] = useState(() => 28 + Math.floor(Math.random() * 40))
  useEffect(() => {
    const id = setInterval(() => {
      setCount((c) => {
        const delta = Math.floor(Math.random() * 5) - 2
        return Math.max(12, Math.min(120, c + delta))
      })
    }, 6000)
    return () => clearInterval(id)
  }, [])
  return count
}

const STORAGE_KEY = 'fursatfm_custom_playlist'

function loadSavedPlaylist() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function savePlaylist(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {}
}

function clearSavedPlaylist() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {}
}

// Parses a YouTube video/playlist URL (or bare ID) into { videoId, listId }
function parseYouTubeInput(raw) {
  if (!raw) return null
  const trimmed = raw.trim()
  try {
    const url = new URL(trimmed)
    const host = url.hostname.replace('www.', '')
    let videoId = null
    let listId = url.searchParams.get('list')

    if (host === 'youtu.be') {
      videoId = url.pathname.slice(1).split('/')[0] || null
    } else if (host.includes('youtube.com')) {
      if (url.pathname === '/watch') {
        videoId = url.searchParams.get('v')
      } else if (url.pathname.startsWith('/shorts/')) {
        videoId = url.pathname.split('/')[2] || null
      } else if (url.pathname.startsWith('/embed/')) {
        videoId = url.pathname.split('/')[2] || null
      }
      // /playlist?list=... — listId already captured above, videoId stays null
    } else {
      return null
    }

    if (!videoId && !listId) return null
    return { videoId, listId }
  } catch {
    // not a URL — maybe a bare playlist/video ID was pasted
    if (/^[\w-]{18,}$/.test(trimmed)) return { videoId: null, listId: trimmed }
    if (/^[\w-]{11}$/.test(trimmed)) return { videoId: trimmed, listId: null }
    return null
  }
}

export default function App() {
  const playerRef = useRef(null)
  const savedPlaylistRef = useRef(loadSavedPlaylist())
  const intervalRef = useRef(null)
  const [ready, setReady] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [title, setTitle] = useState('छेड़ो एक धुन…')
  const [author, setAuthor] = useState('फुर्सत रेडियो')
  const [videoId, setVideoId] = useState(DEFAULT_VIDEO_ID)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(70)
  const [muted, setMuted] = useState(false)

  const [usingDefault, setUsingDefault] = useState(!savedPlaylistRef.current)
  const [showPlaylistBox, setShowPlaylistBox] = useState(false)
  const [playlistInput, setPlaylistInput] = useState(savedPlaylistRef.current?.raw || '')
  const [playlistError, setPlaylistError] = useState('')

  const clock = useISTClock()
  const online = useOnlineCount()

  const startPolling = useCallback(() => {
    clearInterval(intervalRef.current)
    intervalRef.current = setInterval(() => {
      const p = playerRef.current
      if (!p || !p.getCurrentTime) return
      setCurrentTime(p.getCurrentTime())
      setDuration(p.getDuration())
      const data = p.getVideoData ? p.getVideoData() : null
      if (data && data.title) {
        setTitle(data.title)
        setAuthor(data.author || 'फुर्सत रेडियो')
      }
      if (data && data.video_id) {
        setVideoId(data.video_id)
      }
    }, 500)
  }, [])

  useEffect(() => {
  let cancelled = false

  const createPlayer = () => {
    if (cancelled || playerRef.current) return // guard: StrictMode runs this effect twice in dev
    const saved = savedPlaylistRef.current
    playerRef.current = new window.YT.Player('yt-player', {

  height: '1',
  width: '1',
  videoId: saved?.videoId || (saved?.listId ? undefined : DEFAULT_VIDEO_ID),
  playerVars: saved?.listId
    ? { listType: 'playlist', list: saved.listId, playsinline: 1, controls: 0 }
    : { listType: 'playlist', list: DEFAULT_LIST_ID, playsinline: 1, controls: 0 },
        events: {
          onReady: (e) => {
            setReady(true)
            e.target.setVolume(volume)
            const data = e.target.getVideoData ? e.target.getVideoData() : null
            if (data && data.title) {
              setTitle(data.title)
              setAuthor(data.author || 'फुर्सत रेडियो')
            }
            if (data && data.video_id) setVideoId(data.video_id)
          },
          onStateChange: (e) => {
            const data = e.target.getVideoData ? e.target.getVideoData() : null
            if (data && data.title) {
              setTitle(data.title)
              setAuthor(data.author || 'फुर्सत रेडियो')
            }
            if (data && data.video_id) setVideoId(data.video_id)

            if (e.data === window.YT.PlayerState.PLAYING) {
              setIsPlaying(true)
              startPolling()
            } else if (
              e.data === window.YT.PlayerState.PAUSED ||
              e.data === window.YT.PlayerState.ENDED
            ) {
              setIsPlaying(false)
            }
          },
       },
      })
  }

  if (window.YT && window.YT.Player) {
    createPlayer()
  } else {
    const tag = document.createElement('script')
    tag.src = 'https://www.youtube.com/iframe_api'
    document.body.appendChild(tag)
    window.onYouTubeIframeAPIReady = createPlayer
  }

  return () => {
    cancelled = true
    clearInterval(intervalRef.current)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [])

  const togglePlay = () => {
    const p = playerRef.current
    if (!p) return
    if (isPlaying) {
      p.pauseVideo()
    } else {
      p.playVideo()
    }
  }

  const next = () => playerRef.current && playerRef.current.nextVideo()
  const prev = () => playerRef.current && playerRef.current.previousVideo()

  const seek = (e) => {
    const val = Number(e.target.value)
    setCurrentTime(val)
    playerRef.current && playerRef.current.seekTo(val, true)
  }

  const changeVolume = (e) => {
    const val = Number(e.target.value)
    setVolume(val)
    setMuted(val === 0)
    playerRef.current && playerRef.current.setVolume(val)
  }

  const toggleMute = () => {
    const p = playerRef.current
    if (!p) return
    if (muted) {
      p.unMute()
      p.setVolume(volume || 50)
      setMuted(false)
      if (!volume) setVolume(50)
    } else {
      p.mute()
      setMuted(true)
    }
  }

  const loadCustomPlaylist = () => {
    const p = playerRef.current
    if (!p) return
    const parsed = parseYouTubeInput(playlistInput)
    if (!parsed) {
      setPlaylistError('सही YouTube playlist या video link डालें')
      return
    }
    setPlaylistError('')
    if (parsed.listId) {
      p.loadPlaylist({ list: parsed.listId, listType: 'playlist', index: 0 })
    } else if (parsed.videoId) {
      p.loadVideoById(parsed.videoId)
    }
    savePlaylist({ videoId: parsed.videoId, listId: parsed.listId, raw: playlistInput })
    setUsingDefault(false)
    setShowPlaylistBox(false)
  }

  const loadDefaultPlaylist = () => {
    const p = playerRef.current
    if (!p) return
    p.loadPlaylist({ list: DEFAULT_LIST_ID, listType: 'playlist', index: 0 })
    clearSavedPlaylist()
    setUsingDefault(true)
    setPlaylistInput('')
    setPlaylistError('')
    setShowPlaylistBox(false)
  }

  const progress = duration ? (currentTime / duration) * 100 : 0

  return (
    <div className="relative h-screen w-full overflow-hidden text-cream grain">
      {/* hidden YouTube player */}
      <div id="yt-player" className="fixed -bottom-10 -left-10 opacity-0 pointer-events-none" />

      {/* background — mobile viewport gets the portrait image, sm+ gets the default landscape one */}
      <img
        src="/bg-mobile.jpg"
        alt=""
        className="sm:hidden absolute inset-0 w-full h-full object-cover object-center"
        loading="eager"
        fetchpriority="high"
      />
      <img
        src="/bg-desktop.jpg"
        alt=""
        className="hidden sm:block absolute inset-0 w-full h-full object-cover object-center"
        loading="eager"
        fetchpriority="high"
      />
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/50 to-transparent pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/55 via-black/10 to-transparent pointer-events-none" />

      {/* ===== TOP STATUS BAR ===== */}
      <div className="absolute inset-x-0 top-0 z-30 flex items-start justify-between px-4 sm:px-6 pt-4 sm:pt-5">
        <span className="text-sm font-medium text-white/90 tabular-nums drop-shadow">
          {clock}
        </span>

        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-sm text-white/90 drop-shadow">
              <span className="w-1.5 h-1.5 rounded-full bg-lime-400 animate-pulse" />
              {online} online
            </span>

            <button
              onClick={() => setShowPlaylistBox((v) => !v)}
              aria-label="playlist settings"
              className="w-8 h-8 grid place-items-center rounded-full bg-black/35 border border-white/15 text-white/85 hover:text-white hover:bg-black/50 transition backdrop-blur-sm"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
                <path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zm14.59-4.41L15 14.17V8.83l2.59 2.58L19 10l-4-4-4 4 1.41 1.41L15 8.83v5.34l-2.59-2.58L11 13l4 4 4-4z" />
              </svg>
            </button>
          </div>

          {showPlaylistBox && (
            <div className="w-64 max-w-[80vw] rounded-xl bg-[#1c1014]/90 border border-white/15 backdrop-blur-md shadow-xl p-3">
              <p className="text-[11px] text-white/60 mb-2 leading-snug">
                अपना YouTube playlist/video link डालें
              </p>
              <input
                type="text"
                value={playlistInput}
                onChange={(e) => setPlaylistInput(e.target.value)}
                placeholder="https://youtube.com/playlist?list=…"
                className="w-full rounded-lg bg-black/40 border border-white/15 text-xs text-white placeholder-white/35 px-2.5 py-2 outline-none focus:border-amber/70"
              />
              {playlistError && (
                <p className="text-[11px] text-ember mt-1.5">{playlistError}</p>
              )}
              <div className="flex items-center gap-2 mt-2.5">
                <button
                  onClick={loadCustomPlaylist}
                  className="flex-1 rounded-lg bg-amber text-[#241016] text-xs font-semibold py-1.5 hover:brightness-105 transition"
                >
                  Load
                </button>
                <button
                  onClick={loadDefaultPlaylist}
                  className="flex-1 rounded-lg bg-white/10 text-white text-xs font-medium py-1.5 hover:bg-white/15 transition"
                >
                  Use default
                </button>
              </div>
              {!usingDefault && (
                <p className="text-[10px] text-white/40 mt-2">
                  Custom playlist चल रही है
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ===== FLOATING BOTTOM PLAYER ===== */}
      <div className="absolute inset-x-0 bottom-6 sm:bottom-9 z-30 flex justify-center px-4">
        <div className="flex items-center gap-4 sm:gap-5 w-full max-w-md rounded-full bg-[#241016]/75 backdrop-blur-md border border-white/10 shadow-2xl pl-3 pr-5 py-3">
          {/* rotating thumbnail */}
          <div className="relative shrink-0 w-14 h-14">
            <div className="absolute inset-0 rounded-full bg-black/60 shadow-inner" />
            {thumbUrl(videoId) && (
              <img
                key={videoId}
                src={thumbUrl(videoId)}
                alt=""
                className="w-14 h-14 rounded-full object-cover border-2 border-white/10"
                style={{
                  animation: 'spin 7s linear infinite',
                  animationPlayState: isPlaying ? 'running' : 'paused',
                }}
              />
            )}
            <div className="absolute inset-0 m-auto w-2.5 h-2.5 rounded-full bg-[#241016] border border-white/20" />
          </div>

          {/* title + progress */}
          <div className="flex-1 min-w-0">
            <p className="truncate text-[15px] font-semibold text-white leading-tight">
              {title}
            </p>
            <p className="truncate text-xs text-white/50 leading-tight mb-1.5">
              {author}
            </p>
            <input
              type="range"
              min={0}
              max={duration || 0}
              value={currentTime}
              onChange={seek}
              className="w-full"
              style={{
                background: `linear-gradient(to right, #f2a154 ${progress}%, rgba(255,255,255,0.25) ${progress}%)`,
              }}
            />
          </div>

          {/* controls */}
          <div className="flex flex-col items-center gap-1 shrink-0">
            <div className="flex items-center gap-1">
              <button
                onClick={prev}
                aria-label="previous"
                className="w-7 h-7 grid place-items-center rounded-full text-white/70 hover:text-white transition"
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                  <path d="M6 6h2v12H6zM20 6L10 12l10 6z" />
                </svg>
              </button>

              <button
                onClick={togglePlay}
                disabled={!ready}
                aria-label={isPlaying ? 'pause' : 'play'}
                className="w-10 h-10 grid place-items-center rounded-full bg-white hover:scale-105 active:scale-95 transition shadow-md disabled:opacity-50"
              >
                {isPlaying ? (
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="#241016">
                    <rect x="6" y="5" width="4" height="14" rx="1" />
                    <rect x="14" y="5" width="4" height="14" rx="1" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="#241016">
                    <path d="M7 5l13 7-13 7z" />
                  </svg>
                )}
              </button>

              <button
                onClick={next}
                aria-label="next"
                className="w-7 h-7 grid place-items-center rounded-full text-white/70 hover:text-white transition"
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                  <path d="M16 6h2v12h-2zM4 6l10 6-10 6z" />
                </svg>
              </button>
            </div>
            <span className="text-[10px] text-white/45 tabular-nums">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
