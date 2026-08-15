import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react'

const DEFAULT_VIDEO_ID = 'gkCKTuR-ECI'
const DEFAULT_LIST_ID = 'RDgkCKTuR-ECI'
const STORAGE_KEY = 'fursatfm_custom_playlist'
const LIKED_KEY = 'fursatfm_liked'

function formatTime(sec) {
  if (!sec || Number.isNaN(sec)) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function thumbUrl(id) {
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null
}

// deterministic pseudo-random bar heights per track, so the "waveform"
// changes with the song but doesn't reshuffle on every re-render
function hashSeed(str) {
  let h = 0
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0
  }
  return h || 1
}

function useWaveformBars(seed, count) {
  return useMemo(() => {
    let h = hashSeed(seed || 'fursat')
    const bars = []
    for (let i = 0; i < count; i++) {
      h = (h * 1103515245 + 12345) >>> 0
      const t = (h % 1000) / 1000
      bars.push(0.22 + t * 0.78)
    }
    return bars
  }, [seed, count])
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
      }).formatToParts(new Date())
      const hour = parts.find((p) => p.type === 'hour')?.value
      const minute = parts.find((p) => p.type === 'minute')?.value
      const dayPeriod = parts.find((p) => p.type === 'dayPeriod')?.value?.toLowerCase() || ''
      if (hour && minute) {
        setNow(`${hour}:${minute} ${dayPeriod}`.trim())
      }
    }
    tick()
    const id = setInterval(tick, 1000)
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

// Swipe-to-change-track gesture. Works with mouse + touch via Pointer Events.
// Ignores swipes that start on interactive elements (buttons/inputs) so the
// existing controls and seek bar keep working exactly as before.
function useSwipeNav({ onNext, onPrev, disabled }) {
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const startRef = useRef({ x: 0, y: 0 })
  const activeRef = useRef(false)
  const lockedAxisRef = useRef(null) // 'x' | 'y' | null

  const onPointerDown = (e) => {
    if (disabled) return
    if (e.target.closest && e.target.closest('button, input, a')) return
    startRef.current = { x: e.clientX, y: e.clientY }
    activeRef.current = true
    lockedAxisRef.current = null
    setDragging(true)
  }

  const onPointerMove = (e) => {
    if (!activeRef.current) return
    const dx = e.clientX - startRef.current.x
    const dy = e.clientY - startRef.current.y

    if (!lockedAxisRef.current) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
      lockedAxisRef.current = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      if (lockedAxisRef.current === 'x' && e.pointerId != null && e.target.setPointerCapture) {
        try {
          e.target.setPointerCapture(e.pointerId)
        } catch {}
      }
    }
    if (lockedAxisRef.current !== 'x') return
    if (e.cancelable) e.preventDefault()
    setDragX(dx)
  }

  const finish = () => {
    if (!activeRef.current) return
    activeRef.current = false
    setDragging(false)
    const threshold = 70
    if (lockedAxisRef.current === 'x') {
      if (dragX <= -threshold) {
        onPrev && onPrev()
      } else if (dragX >= threshold) {
        onNext && onNext()
      }
    }
    lockedAxisRef.current = null
    setDragX(0)
  }

  const onPointerUp = () => finish()
  const onPointerCancel = () => finish()

  return {
    dragX,
    dragging,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
  }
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

function loadLikedSongs() {
  try {
    const raw = localStorage.getItem(LIKED_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    // backward compatibility: an earlier version stored plain id strings
    return parsed.map((item) =>
      typeof item === 'string' ? { id: item, title: item, author: '' } : item
    )
  } catch {
    return []
  }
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
  const [showLikedList, setShowLikedList] = useState(false)
  const [playlistInput, setPlaylistInput] = useState(savedPlaylistRef.current?.raw || '')
  const [playlistError, setPlaylistError] = useState('')

  const [likedSongs, setLikedSongs] = useState(loadLikedSongs)
  const liked = likedSongs.some((s) => s.id === videoId)

  // when true, next/prev (buttons + swipe) navigate within the liked-songs
  // list instead of the currently loaded YouTube playlist
  const [likedMode, setLikedMode] = useState(false)
  const [likedIndex, setLikedIndex] = useState(-1)

  const clock = useISTClock()
  const online = useOnlineCount()

  const desktopBars = useWaveformBars(videoId, 44)
  const mobileBars = useWaveformBars(videoId, 26)
  const progress = duration ? (currentTime / duration) * 100 : 0

  // staggered duration/delay per bar so they don't all bounce in lockstep
  const barAnim = useMemo(
    () =>
      desktopBars.map((_, i) => ({
        duration: 0.55 + ((i * 37) % 70) / 100, // ~0.55s – 1.25s
        delay: -(((i * 53) % 100) / 100), // negative = starts mid-cycle, already staggered
      })),
    [desktopBars]
  )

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

  // plays a liked song by its index in the liked list, wrapping around
  const playLikedIndex = (idx) => {
    const p = playerRef.current
    if (!p || !likedSongs.length) return
    const wrapped = ((idx % likedSongs.length) + likedSongs.length) % likedSongs.length
    const song = likedSongs[wrapped]
    if (!song) return
    p.loadVideoById(song.id)
    primePlayback(p)
    setLikedIndex(wrapped)
  }

  const next = () => {
    if (likedMode && likedSongs.length) {
      playLikedIndex(likedIndex + 1)
    } else {
      playerRef.current && playerRef.current.nextVideo()
    }
  }
  const prev = () => {
    if (likedMode && likedSongs.length) {
      playLikedIndex(likedIndex - 1)
    } else {
      playerRef.current && playerRef.current.previousVideo()
    }
  }

  // swipe-to-skip: right swipe -> next track, left swipe -> previous track
  const mobileSwipe = useSwipeNav({ onNext: next, onPrev: prev, disabled: !ready })
  const desktopSwipe = useSwipeNav({ onNext: next, onPrev: prev, disabled: !ready })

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

  const toggleLike = () => {
    setLikedSongs((prev) => {
      const exists = prev.some((s) => s.id === videoId)
      const next = exists
        ? prev.filter((s) => s.id !== videoId)
        : [...prev, { id: videoId, title, author }]
      try {
        localStorage.setItem(LIKED_KEY, JSON.stringify(next))
      } catch {}
      return next
    })
  }

  const unlikeSong = (id) => {
    setLikedSongs((prev) => {
      const next = prev.filter((s) => s.id !== id)
      try {
        localStorage.setItem(LIKED_KEY, JSON.stringify(next))
      } catch {}
      return next
    })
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

  const shufflePlay = () => {
    const p = playerRef.current
    if (!p) return

    if (likedMode) {
      if (likedSongs.length < 2) return
      const candidates = likedSongs.map((_, i) => i).filter((i) => i !== likedIndex)
      const idx = candidates[Math.floor(Math.random() * candidates.length)]
      playLikedIndex(idx)
      return
    }

    if (!p.getPlaylist) return
    const list = p.getPlaylist()
    if (!list || list.length < 2) return
    const current = p.getPlaylistIndex ? p.getPlaylistIndex() : -1
    const candidates = list.map((_, i) => i).filter((i) => i !== current)
    const idx = candidates[Math.floor(Math.random() * candidates.length)]
    p.playVideoAt(idx)
    primePlayback(p)
    setLikedMode(false)
  }

  const playLikedSong = (song) => {
    const p = playerRef.current
    if (!p) return
    const idx = likedSongs.findIndex((s) => s.id === song.id)
    p.loadVideoById(song.id)
    primePlayback(p)
    setLikedMode(true)
    setLikedIndex(idx)
    setShowLikedList(false)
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
    setLikedMode(false)
    setShowPlaylistBox(false)
  }

  const loadDefaultPlaylist = () => {
    const p = playerRef.current
    if (!p) return
    p.loadPlaylist({ list: DEFAULT_LIST_ID, listType: 'playlist', index: 0 })
    primePlayback(p)
    clearSavedPlaylist()
    setUsingDefault(true)
    setLikedMode(false)
    setPlaylistInput('')
    setPlaylistError('')
    setShowPlaylistBox(false)
  }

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

         <span className="flex items-center gap-1.5 text-sm sm:text-base text-white/90 drop-shadow">
              <span className="w-1.5 h-1.5 rounded-full bg-lime-400 animate-pulse" />
              {online} online
            </span>

        <div className="flex relative flex-col items-end gap-2">
          <div className="flex items-center gap-3">
           

            <button
              onClick={() => {
                setShowLikedList((v) => !v)
                setShowPlaylistBox(false)
              }}
              aria-label="liked songs"
              type="button"
              className="relative w-8 h-8 sm:w-9 sm:h-9 grid place-items-center rounded-full bg-black/35 border border-white/15 text-white/85 hover:text-white hover:bg-black/50 transition backdrop-blur-sm touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill={likedSongs.length ? '#fb7185' : 'none'} stroke={likedSongs.length ? '#fb7185' : 'currentColor'} strokeWidth="2">
                <path d="M12 21s-6.7-4.35-9.3-8.2C1 10 1.6 6.6 4.6 5.1 7 3.9 9.6 4.7 12 7.3 14.4 4.7 17 3.9 19.4 5.1c3 1.5 3.6 4.9 1.9 7.7C18.7 16.65 12 21 12 21z" />
              </svg>
              {likedSongs.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 grid place-items-center rounded-full bg-amber text-[9px] font-bold text-[#241016] leading-none">
                  {likedSongs.length}
                </span>
              )}
            </button>

            <button
              onClick={() => {
                setShowPlaylistBox((v) => !v)
                setShowLikedList(false)
              }}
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
            <div className="w-64 max-w-[80vw] absolute top-10 right-2 rounded-xl bg-gradient-to-br from-black/55 via-[#2a140f]/55 to-[#5c2a12]/45 backdrop-blur-2xl border border-white/10 p-3 text-white">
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

          {showLikedList && (
            <div className="w-72 max-w-[85vw] absolute top-10 right-2 rounded-xl bg-gradient-to-br from-black/55 via-[#2a140f]/55 to-[#5c2a12]/45 backdrop-blur-2xl border border-white/10 p-3 text-white">
              <p className="text-[11px] text-white/80 mb-2 leading-snug font-medium">
                पसंदीदा गाने
              </p>
              {likedSongs.length === 0 ? (
                <p className="text-[11px] text-white/60 leading-snug py-2">
                  अभी कोई गाना पसंद नहीं किया — दिल ♥ दबाएं किसी गाने पर।
                </p>
              ) : (
                <div className="max-h-64 overflow-y-auto -mr-1 pr-1 space-y-1.5">
                  {likedSongs.map((song) => (
                    <div
                      key={song.id}
                      className={`flex items-center gap-2 rounded-lg p-1.5 transition ${
                        song.id === videoId ? 'bg-white/20' : 'hover:bg-white/10'
                      }`}
                    >
                      <button
                        onClick={() => playLikedSong(song)}
                        type="button"
                        className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <img
                          src={thumbUrl(song.id)}
                          alt=""
                          className="w-9 h-9 rounded-md object-cover shrink-0 bg-black/30"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-medium text-white">
                            {song.title || song.id}
                          </span>
                          {song.author && (
                            <span className="block truncate text-[10px] text-white/60">
                              {song.author}
                            </span>
                          )}
                        </span>
                      </button>
                      <button
                        onClick={() => unlikeSong(song.id)}
                        type="button"
                        aria-label="remove from liked"
                        className="shrink-0 w-6 h-6 grid place-items-center rounded-full text-white/50 hover:text-white hover:bg-white/10 transition cursor-pointer"
                      >
                        <svg viewBox="0 0 24 24" width="11" height="11" fill="#fb7185" stroke="#fb7185" strokeWidth="2">
                          <path d="M12 21s-6.7-4.35-9.3-8.2C1 10 1.6 6.6 4.6 5.1 7 3.9 9.6 4.7 12 7.3 14.4 4.7 17 3.9 19.4 5.1c3 1.5 3.6 4.9 1.9 7.7C18.7 16.65 12 21 12 21z" />
                        </svg>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ===== FLOATING BOTTOM PLAYER ===== */}
      <div className="fixed inset-x-0 bottom-20 md:bottom-20 z-50 flex justify-center px-3 sm:px-6 pb-[env(safe-area-inset-bottom)]">

        {/* ---- MOBILE: compact glass card ---- */}
        <div
          className="sm:hidden w-full max-w-sm rounded-[24px] bg-gradient-to-br from-black/55 via-[#2a140f]/55 to-[#5c2a12]/45 backdrop-blur-md border border-white/10 px-4 pt-3.5 pb-3.5 cursor-grab active:cursor-grabbing"
          style={{
            transform: `translateX(${mobileSwipe.dragX}px)`,
            transition: mobileSwipe.dragging ? 'none' : 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
            touchAction: 'pan-y',
          }}
          {...mobileSwipe.handlers}
        >
          <div className="flex items-start gap-3">
            <div className="relative shrink-0 w-16 h-16 rounded-2xl overflow-hidden bg-red-100 shadow-lg">
              {thumbUrl(videoId) && (
                <img key={videoId} src={thumbUrl(videoId)}alt="" className="w-full h-full object-cover" />
              )}
            </div>

            <div className="flex-1 min-w-0 pt-0.5">
              <p className="truncate text-[16px] font-semibold text-white leading-tight drop-shadow-sm">
                {title}
              </p>
              <p className="truncate text-[12.5px] text-white/60 leading-tight mt-1">{author}</p>
            </div>

            <button
              onClick={() => setShowPlaylistBox((v) => !v)}
              aria-label="more options"
              type="button"
              className="shrink-0 -mt-1 -mr-1 w-7 h-7 grid place-items-center rounded-full text-white/60 hover:text-white hover:bg-white/10 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
                <circle cx="12" cy="5" r="1.7" />
                <circle cx="12" cy="12" r="1.7" />
                <circle cx="12" cy="19" r="1.7" />
              </svg>
            </button>
          </div>

           {/* waveform + seek */}
          <style>{`
            @keyframes fursat-bar-bounce {
              0%, 100% { transform: scaleY(0.35); }
              50% { transform: scaleY(1); }
            }
          `}</style>
          <div className="relative flex-1 min-w-0 h-6 mt-2">
            <div className="absolute inset-0 flex items-end gap-[3px]">
              {desktopBars.map((h, i) => (
                <span
                  key={i}
                  className="flex-1 rounded-full transition-colors origin-bottom"
                  style={{
                    height: `${Math.round(h * 100)}%`,
                    background:
                      (i / desktopBars.length) * 100 <= progress
                        ? 'rgba(255,255,255,0.95)'
                        : 'rgba(255,255,255,0.25)',
                    animation: isPlaying
                      ? `fursat-bar-bounce ${barAnim[i].duration}s ease-in-out ${barAnim[i].delay}s infinite`
                      : 'none',
                  }}
                />
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={duration || 0}
              value={currentTime}
              onChange={seek}
              aria-label="seek"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          {/* seek line with flanking timestamps */}
          <div className="flex items-center gap-2.5 mt-2.5">
            <span className="text-[11px] text-white/55 font-medium tabular-nums shrink-0">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 0}
              value={currentTime}
              onChange={seek}
              aria-label="seek"
              className="flex-1 touch-manipulation"
              style={{
                background: `linear-gradient(to right, #ffffff ${progress}%, rgba(255,255,255,0.25) ${progress}%)`,
              }}
            />
            <span className="text-[11px] text-white/55 font-medium tabular-nums shrink-0">
              {formatTime(duration)}
            </span>
          </div>

          {/* controls */}
          <div className="flex items-center justify-between mt-3.5">
            <button
              onClick={shufflePlay}
              type="button"
              aria-label="shuffle"
              className="w-8 h-8 grid place-items-center rounded-full text-white/55 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h3.5c2 0 3.2 1 4.3 2.5L15 15c1 1.5 2.3 2.5 4.3 2.5H21" />
                <path d="M18 4l3 2.5L18 9" />
                <path d="M3 17.5h3.5c2 0 3.2-1 4.3-2.5" />
                <path d="M18 15l3 2.5L18 20" />
              </svg>
            </button>

            <button
              onClick={prev}
              type="button"
              aria-label="previous"
              className="w-9 h-9 grid place-items-center rounded-full text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
                <path d="M6 6h2v12H6zM20 6L10 12l10 6z" />
              </svg>
            </button>

            <button
              onClick={togglePlay}
              type="button"
              disabled={!ready}
              aria-label={isPlaying ? 'pause' : 'play'}
              className="w-14 relative h-14 grid place-items-center rounded-full bg-white text-black hover:brightness-105 active:scale-95 transition shadow-lg shadow-black/40 disabled:opacity-50 touch-manipulation cursor-pointer shrink-0"
            >
              {isPlaying ? (
                <svg className='absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2'  viewBox="0 0 24 24" width="19" height="19" fill="#000">
                  <rect x="6" y="5" width="4" height="18" rx="1" />
                  <rect x="14" y="5" width="4" height="18" rx="1" />
                </svg>
              ) : (
                <svg className='absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 ' viewBox="0 0 24 24" width="23" height="27" fill="#000">
                  <path d="M7 5l13 7-13 7z" />
                </svg>
              )}
            </button>

            <button
              onClick={next}
              type="button"
              aria-label="next"
              className="w-9 relative h-9 grid place-items-center rounded-full text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
                <path d="M16 6h2v12h-2zM4 6l10 6-10 6z" />
              </svg>
            </button>

            <button
              onClick={toggleLike}
              type="button"
              aria-label={liked ? 'unlike' : 'like'}
              className="w-8 h-8 grid place-items-center rounded-full text-white/85 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill={liked ? '#fb7185' : 'none'} stroke={liked ? '#fb7185' : 'currentColor'} strokeWidth="2">
                <path d="M12 21s-6.7-4.35-9.3-8.2C1 10 1.6 6.6 4.6 5.1 7 3.9 9.6 4.7 12 7.3 14.4 4.7 17 3.9 19.4 5.1c3 1.5 3.6 4.9 1.9 7.7C18.7 16.65 12 21 12 21z" />
              </svg>
            </button>

            <button
              onClick={() => setShowPlaylistBox((v) => !v)}
              type="button"
              aria-label="playlist settings"
              className="w-8 h-8 grid hidden place-items-center rounded-full text-white/55 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                <path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zm14.59-4.41L15 14.17V8.83l2.59 2.58L19 10l-4-4-4 4 1.41 1.41L15 8.83v5.34l-2.59-2.58L11 13l4 4 4-4z" />
              </svg>
            </button>
          </div>
        </div>

        {/* ---- DESKTOP / TABLET: wide glass pill with waveform ---- */}
        <div
          className="hidden sm:flex items-center gap-4 md:gap-5 w-full max-w-2xl md:max-w-3xl rounded-full bg-gradient-to-br from-black/55 via-[#2a140f]/55 to-[#5c2a12]/45 backdrop-blur-md border border-white/10 pl-3 pr-4 md:pl-3.5 md:pr-5 py-2.5 md:py-3 cursor-grab active:cursor-grabbing"
          style={{
            transform: `translateX(${desktopSwipe.dragX}px)`,
            transition: desktopSwipe.dragging ? 'none' : 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
            touchAction: 'pan-y',
          }}
          {...desktopSwipe.handlers}
        >
          {/* thumbnail */}
          <div className="relative shrink-0 w-[52px] h-[52px] md:w-[60px] md:h-[60px] rounded-full overflow-hidden bg-black shadow-lg">
            {thumbUrl(videoId) && (
              <img key={videoId} src={thumbUrl(videoId)}  style={{
                  animation: 'spin 7s linear infinite',
                  animationPlayState: isPlaying ? 'running' : 'paused',
                }}  alt="" className="w-full h-full object-cover border border-black" />
            )}
            
          <div className="absolute inset-0 m-auto w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-black backdrop-blur-2xl border border-black" />

          </div>

          {/* title / artist / time */}
          <div className="min-w-0 w-36 md:w-44 shrink-0">
            <p className="truncate text-sm md:text-[15px] font-semibold text-white leading-tight drop-shadow-sm">
              {title}
            </p>
            <p className="truncate text-[11px] md:text-xs text-white/60 leading-tight mt-1">{author}</p>
            <div className="flex items-center gap-1.5 mt-1.5 text-[10px] md:text-[11px] text-white/50 font-medium tabular-nums">
              <span>{formatTime(currentTime)}</span>
              <span className="text-white/30">/</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* waveform + seek */}
          <style>{`
            @keyframes fursat-bar-bounce {
              0%, 100% { transform: scaleY(0.35); }
              50% { transform: scaleY(1); }
            }
          `}</style>
          <div className="relative flex-1 min-w-0 h-6 mt-2">
            <div className="absolute inset-0 flex items-end gap-[3px]">
              {desktopBars.map((h, i) => (
                <span
                  key={i}
                  className="flex-1 rounded-full transition-colors  origin-bottom"
                  style={{
                    height: `${Math.round(h * 100)}%`,
                    background:
                      (i / desktopBars.length) * 100 <= progress
                        ? 'rgba(255,255,255,0.95)'
                        : 'rgba(255,255,255,0.25)',
                    animation: isPlaying
                      ? `fursat-bar-bounce ${barAnim[i].duration}s ease-in-out ${barAnim[i].delay}s infinite`
                      : 'none',
                  }}
                />
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={duration || 0}
              value={currentTime}
              onChange={seek}
              aria-label="seek"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
            
          </div>

          

          {/* controls */}
          <div className="flex items-center gap-1 md:gap-1.5 shrink-0">
            <button
              onClick={shufflePlay}
              type="button"
              aria-label="shuffle"
              className="w-7 h-7 md:w-8 md:h-8 grid place-items-center rounded-full text-white/70 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h3.5c2 0 3.2 1 4.3 2.5L15 15c1 1.5 2.3 2.5 4.3 2.5H21" />
                <path d="M18 4l3 2.5L18 9" />
                <path d="M3 17.5h3.5c2 0 3.2-1 4.3-2.5" />
                <path d="M18 15l3 2.5L18 20" />
              </svg>
            </button>

            <button
              onClick={prev}
              type="button"
              aria-label="previous"
              className="w-8 h-8 md:w-9 md:h-9 grid place-items-center rounded-full text-white/90 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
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
              className="w-10 h-10 md:w-11 md:h-11 grid relative justify-items  place-items-center rounded-full bg-white text-[#241016] hover:bg-white/95 hover:scale-105 active:scale-95 transition shadow-lg disabled:opacity-50 touch-manipulation cursor-pointer shrink-0"
            >
              {isPlaying ? (
                <svg className='absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2' viewBox="0 0 24 24" width="15" height="15" fill="#241016">
                  <rect x="6" y="5" width="4" height="18" rx="1" />
                  <rect x="14" y="5" width="4" height="18" rx="1" />
                </svg>
              ) : (
                <svg className='absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 ' viewBox="0 0 24 24" width="19" height="23" fill="#241016">
                  <path d="M7 5l13 7-13 7z" />
                </svg>
              )}
            </button>

            <button
              onClick={next}
              type="button"
              aria-label="next"
              className="w-8 h-8 md:w-9 md:h-9 grid place-items-center rounded-full text-white/90 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                <path d="M16 6h2v12h-2zM4 6l10 6-10 6z" />
              </svg>
            </button>

            <button
              onClick={toggleLike}
              type="button"
              aria-label={liked ? 'unlike' : 'like'}
              className="w-7 h-7 md:w-8 md:h-8 grid place-items-center rounded-full text-white/70 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill={liked ? '#fb7185' : 'none'} stroke={liked ? '#fb7185' : 'currentColor'} strokeWidth="2">
                <path d="M12 21s-6.7-4.35-9.3-8.2C1 10 1.6 6.6 4.6 5.1 7 3.9 9.6 4.7 12 7.3 14.4 4.7 17 3.9 19.4 5.1c3 1.5 3.6 4.9 1.9 7.7C18.7 16.65 12 21 12 21z" />
              </svg>
            </button>

            <button
              onClick={() => setShowPlaylistBox((v) => !v)}
              type="button"
              aria-label="playlist settings"
              className="w-7 h-7 md:w-8 md:h-8 grid place-items-center rounded-full text-white/70 hover:text-white hover:bg-white/10 active:scale-95 transition touch-manipulation cursor-pointer"
            >
              <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor">
                <path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zm14.59-4.41L15 14.17V8.83l2.59 2.58L19 10l-4-4-4 4 1.41 1.41L15 8.83v5.34l-2.59-2.58L11 13l4 4 4-4z" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}