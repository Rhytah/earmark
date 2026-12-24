import { useCallback, useEffect, useRef, useState } from 'react'
import { CloudOff, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useToast } from '../context/toastContext'
import { flushQueue, pendingCount } from '../lib/offlineQueue'

/**
 * Sends entries saved while offline as soon as the connection is back, and shows a
 * small banner while anything is waiting or the device is offline.
 */
export default function OfflineSync() {
  const toast = useToast()
  const [online, setOnline] = useState(() => navigator.onLine !== false)
  const [waiting, setWaiting] = useState(() => pendingCount())
  const [syncing, setSyncing] = useState(false)
  const busy = useRef(false)

  const sync = useCallback(async () => {
    if (busy.current || !pendingCount() || navigator.onLine === false) return
    busy.current = true
    setSyncing(true)
    try {
      const { sent, rejected } = await flushQueue((table, row) => supabase.from(table).insert([row]))
      if (sent) {
        window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
        window.dispatchEvent(new CustomEvent('earmark:income-changed'))
        toast(`Synced ${sent} ${sent === 1 ? 'entry' : 'entries'} saved while offline`)
      }
      for (const r of rejected) {
        toast({
          tone: 'error',
          message: `Couldn't save "${r.row.description || r.row.category || r.row.source}" from offline: ${r.message}`,
          duration: 10000,
        })
      }
    } finally {
      busy.current = false
      setSyncing(false)
      setWaiting(pendingCount())
    }
  }, [toast])

  useEffect(() => {
    const onOnline = () => {
      setOnline(true)
      void sync()
    }
    const onOffline = () => setOnline(false)
    const onQueue = () => setWaiting(pendingCount())
    const onVisible = () => document.visibilityState === 'visible' && void sync()
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    window.addEventListener('earmark:offline-queue', onQueue)
    document.addEventListener('visibilitychange', onVisible)
    void sync()
    // Some phones report "online" before requests work; retry every minute while entries wait.
    const timer = setInterval(() => void sync(), 60_000)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('earmark:offline-queue', onQueue)
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(timer)
    }
  }, [sync])

  if (online && !waiting) return null
  return (
    <div className="offline-banner" role="status">
      <CloudOff size={14} />
      <span>
        {online ? '' : "You're offline. "}
        {waiting
          ? `${waiting} ${waiting === 1 ? 'entry' : 'entries'} saved on this device, waiting to sync.`
          : 'New entries are kept on this device until you reconnect.'}
      </span>
      {online && waiting > 0 && (
        <button type="button" onClick={() => void sync()} disabled={syncing} aria-label="Sync now">
          <RefreshCw size={13} className={syncing ? 'spin-icon' : undefined} /> Sync now
        </button>
      )}
    </div>
  )
}
