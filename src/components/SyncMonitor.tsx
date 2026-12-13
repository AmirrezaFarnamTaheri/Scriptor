import type { useSyncMonitor } from '../hooks/useSyncMonitor'
import { SYNC_INTERVALS } from '../lib/collaborationPolling'
import '../styles/components/sync-monitor.css'

export function SyncMonitor({ monitor }: { monitor: ReturnType<typeof useSyncMonitor> }) {
  const { provider, seconds, change, checked, events, temporary } = monitor
  return <section className="sync-monitor" aria-label={provider + ' sync activity'}>
    <label>Check {provider} every
      <select value={seconds} onChange={event => change(event.target.value)}>
        {SYNC_INTERVALS.map(value => <option key={value} value={value}>
          {value === 1 ? '1 second' : value < 60 ? value + ' seconds' : value === 60 ? '1 minute' : value / 60 + ' minutes'}
        </option>)}
      </select>
    </label>
    {temporary && <small>This interval applies until the panel closes.</small>}
    {checked && <small>Last checked {new Date(checked).toLocaleTimeString()}</small>}
    {events.length > 0 && <details>
      <summary>Recent activity ({events.length})</summary>
      <ol>{events.map(({ time, message }, index) => <li key={time + ':' + index}>
        <time dateTime={new Date(time).toISOString()}>{new Date(time).toLocaleTimeString()}</time> <bdi>{message}</bdi>
      </li>)}</ol>
    </details>}
  </section>
}
