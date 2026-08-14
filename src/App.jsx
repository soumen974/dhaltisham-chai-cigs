import React, { useEffect, useRef, useState, useCallback } from 'react'

const DEFAULT_VIDEO_ID = 'gkCKTuR-ECI'
const DEFAULT_LIST_ID = 'RDgkCKTuR-ECI'
const STORAGE_KEY = 'fursatfm_custom_playlist'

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
// Common playlist prefixes (PL/RD/UU/LL/FL/OL...) can be shorter than 18 chars
// (e.g. "RD" + 11-char video id = 13 chars), so we can't gate on length alone.
const PLAYLIST_PREFIX = /^(PL|RD|UU|LL|FL|OL)/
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
    if (/^[\w-]{11}$/.test(trimmed) && !PLAYLIST_PREFIX.test(trimmed)) {
      return { videoId: trimmed, listId: null }
    }
    if (/^[\w-]{10,}$/.test(trimmed)) {
      return { videoId: null, listId: trimmed }
    }
    return null
  }
}

export default function App() {
  const playerRef = useRef(null)
  const savedPlaylistRef = useRef(loadSavedPlaylist())
  const intervalRef = useRef(null)
  const refreshTimeoutRef = useRef(null)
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

  useEffect(() => {
    if (title && title !== 'छेड़ो एक धुन…') {
      document.title = `dhaltishaam — ${title}`
    } else {
      document.title = 'dhaltishaam'
    }
  }, [title])

  const syncFromPlayer = useCallback(() => {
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
  }, [])

  const startPolling = useCallback(() => {
    clearInterval(intervalRef.current)
    intervalRef.current = setInterval(syncFromPlayer, 500)
  }, [syncFromPlayer])

  useEffect(() => {
    let cancelled = false

    const createPlayer = () => {
      if (cancelled || playerRef.current) return // guard: StrictMode runs this effect twice in dev

      const saved = savedPlaylistRef.current
      let initVideoId
      let initListId
      if (saved?.videoId) {
        initVideoId = saved.videoId
        initListId = saved.listId || undefined
      } else if (saved?.listId) {
        initListId = saved.listId
      } else {
        initVideoId = DEFAULT_VIDEO_ID
        initListId = DEFAULT_LIST_ID
      }

      playerRef.current = new window.YT.Player('yt-player', {
        height: '1',
        width: '1',
        videoId: initVideoId,
        playerVars: {
          playsinline: 1,
          controls: 0,
          ...(initListId ? { listType: 'playlist', list: initListId } : {}),
        },
        events: {
          onReady: (e) => {
            setReady(true)
            e.target.setVolume(volume)
            syncFromPlayer()
          },
          onStateChange: (e) => {
            syncFromPlayer()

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
      clearTimeout(refreshTimeoutRef.current)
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

  // Forces the UI to reflect the newly-loaded track immediately instead of
  // waiting for the next onStateChange event (this was the "needs a second
  // click" bug — loadPlaylist/loadVideoById don't always fire a state change
  // right away, so the pill kept showing the old track until you interacted
  // with it again).
  const primePlayback = (p) => {
    clearTimeout(refreshTimeoutRef.current)
    setCurrentTime(0)
    setDuration(0)
    p.playVideo()
    setIsPlaying(true)
    startPolling()
    // give the iframe a beat to actually swap videos, then force a sync
    refreshTimeoutRef.current = setTimeout(syncFromPlayer, 400)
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
    primePlayback(p)
    savePlaylist({ videoId: parsed.videoId, listId: parsed.listId, raw: playlistInput })
    setUsingDefault(false)
    setShowPlaylistBox(false)
  }

  const loadDefaultPlaylist = () => {
    const p = playerRef.current
    if (!p) return
    p.loadPlaylist({ list: DEFAULT_LIST_ID, listType: 'playlist', index: 0 })
    primePlayback(p)
    clearSavedPlaylist()
    setUsingDefault(true)
    setPlaylistInput('')
    setPlaylistError('')
    setShowPlaylistBox(false)
  }

  const progress = duration ? (currentTime / duration) * 100 : 0

  return (
    <div className="fixed inset-0 h-full h-[100dvh] w-full overflow-hidden text-cream grain select-none">
      {/* hidden YouTube player */}
      <div id="yt-player" className="fixed -bottom-10 -left-10 opacity-0 pointer-events-none" />

      {/* background — mobile viewport gets the portrait image, sm+ gets the default landscape one */}
      <img
        src="/bg-mobile.jpg"
        alt=""
        className="sm:hidden absolute inset-0 w-full h-full object-cover object-center z-0"
        loading="eager"
        fetchpriority="high"
      />
      <img
        src="/bg-desktop.jpg"
        alt=""
        className="hidden sm:block absolute inset-0 w-full h-full object-cover object-center z-0"
        loading="eager"
        fetchpriority="high"
      />
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/50 to-transparent pointer-events-none z-0" />
      <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/55 via-black/10 to-transparent pointer-events-none z-0" />

      {/* ===== TOP STATUS BAR ===== */}
      <div className="fixed inset-x-0 top-0 z-50 flex items-start justify-between px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))]">
        <span className="text-sm sm:text-base font-medium text-white/90 tabular-nums drop-shadow">
          {clock}
        </span>

        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-sm sm:text-base text-white/90 drop-shadow">
              <span className="w-1.5 h-1.5 rounded-full bg-lime-400 animate-pulse" />
              {online} online
            </span>

            <button
              onClick={() => setShowPlaylistBox((v) => !v)}
              aria-label="playlist settings"
              type="button"
              className="w-8 h-8 sm:w-9 sm:h-9 grid place-items-center rounded-full bg-black/35 border border-white/15 text-white/85 hover:text-white hover:bg-black/50 transition backdrop-blur-sm touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
                <path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zm14.59-4.41L15 14.17V8.83l2.59 2.58L19 10l-4-4-4 4 1.41 1.41L15 8.83v5.34l-2.59-2.58L11 13l4 4 4-4z" />
              </svg>
            </button>
          </div>

          {showPlaylistBox && (
            <div className="w-64 max-w-[80vw] rounded-xl bg-white/20 border border-white/35 backdrop-blur-xl shadow-2xl p-3 text-white">
              <p className="text-[11px] text-white/80 mb-2 leading-snug">
                अपना YouTube playlist/video link डालें
              </p>
              <input
                type="text"
                value={playlistInput}
                onChange={(e) => setPlaylistInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadCustomPlaylist()}
                placeholder="https://youtube.com/playlist?list=…"
                className="w-full rounded-lg bg-black/30 border border-white/25 text-xs text-white placeholder-white/50 px-2.5 py-2 outline-none focus:border-amber"
              />
              {playlistError && (
                <p className="text-[11px] text-amber font-medium mt-1.5">{playlistError}</p>
              )}
              <div className="flex items-center gap-2 mt-2.5">
                <button
                  onClick={loadCustomPlaylist}
                  type="button"
                  className="flex-1 rounded-lg bg-white text-[#241016] text-xs font-semibold py-1.5 hover:bg-white/90 transition shadow"
                >
                  Load
                </button>
                <button
                  onClick={loadDefaultPlaylist}
                  type="button"
                  className="flex-1 rounded-lg bg-black/30 text-white text-xs font-medium py-1.5 hover:bg-black/40 transition"
                >
                  Use default
                </button>
              </div>
              {!usingDefault && (
                <p className="text-[10px] text-white/70 mt-2">
                  Custom playlist चल रही है
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ===== FLOATING BOTTOM PLAYER ===== */}
      <div className="fixed inset-x-0 bottom-28 md:bottom-20 z-50 flex justify-center px-3 sm:px-6 pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center gap-3 sm:gap-4 md:gap-4.5 w-full max-w-[calc(100vw-1.5rem)] sm:max-w-xl md:max-w-2xl rounded-full bg-black/0 backdrop-blur-md  border-white/35 shadow-xl shadow-black/40 pl-3.5 pr-4 sm:pl-4 sm:pr-6 py-2.5 sm:py-3.5">
          {/* rotating thumbnail */}
          <div className="relative shrink-0 w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24">
            <div className="absolute inset-0 rounded-full bg-black/40 shadow-inner" />
            {thumbUrl(videoId) && (
              <img
                key={videoId}
                src={thumbUrl(videoId)}
                alt=""
                className="w-full h-full rounded-full object-cover  border-white/40 shadow"
                style={{
                  animation: 'spin 7s linear infinite',
                  animationPlayState: isPlaying ? 'running' : 'paused',
                }}
              />
            )}
            <div className="absolute inset-0 m-auto w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#241016] border border-white/40" />
          </div>

          {/* title + progress */}
          <div className="flex-1 min-w-0">
            <p className="truncate text-sm sm:text-base md:text-lg font-semibold text-white leading-tight drop-shadow-sm">
              {title}
            </p>
            <p className="truncate text-[11px] sm:text-xs md:text-sm text-white/80 leading-tight mb-2 sm:mb-1.5">
              {author}
            </p>
            <input
              type="range"
              min={0}
              max={duration || 0}
              value={currentTime}
              onChange={seek}
              className="w-full block"
              style={{
                background: `linear-gradient(to right, #ffffff ${progress}%, rgba(255,255,255,0.3) ${progress}%)`,
              }}
            />
            <div className="flex items-center gap-1.5 pt-2.5 sm:pt-3 text-[10px] sm:text-xs md:text-sm text-white/80 font-medium tabular-nums leading-none">
              <span>{formatTime(currentTime)}</span>
              <span className="text-white/50">/</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* controls */}
          <div className="flex items-center gap-1 sm:gap-1.5 md:gap-2 shrink-0">
            <button
              onClick={prev}
              type="button"
              aria-label="previous"
              className="w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 grid place-items-center rounded-full text-white/90 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                <path d="M6 6h2v12H6zM20 6L10 12l10 6z" />
              </svg>
            </button>

            <button
              onClick={togglePlay}
              type="button"
              disabled={!ready}
              aria-label={isPlaying ? 'pause' : 'play'}
              className="w-11 h-11 sm:w-12 sm:h-12 md:w-14 md:h-14 grid place-items-center rounded-full bg-white text-[#241016] hover:bg-white/95 hover:scale-105 active:scale-95 transition shadow-lg disabled:opacity-50 touch-manipulation cursor-pointer shrink-0"
            >
              {isPlaying ? (
                <svg viewBox="0 0 24 24" width="16" height="16" fill="#241016">
                  <rect x="6" y="5" width="4" height="18" rx="1" />
                  <rect x="14" y="5" width="4" height="18" rx="1" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="20" height="25" fill="#241016" className="ml-0.5">
                  <path d="M7 5l13 7-13 7z" />
                </svg>
              )}
            </button>

            <button
              onClick={next}
              type="button"
              aria-label="next"
              className="w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 grid place-items-center rounded-full text-white/90 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                <path d="M16 6h2v12h-2zM4 6l10 6-10 6z" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}