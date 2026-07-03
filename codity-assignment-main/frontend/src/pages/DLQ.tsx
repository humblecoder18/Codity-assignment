import { useState, useEffect } from 'react';
import { Trash2, Play, Eye, RefreshCw, AlertTriangle } from 'lucide-react';

interface DLQProps {
  queues: any[];
  authToken: string;
  onRefresh: () => void;
}

export default function DLQ({ queues, authToken, onRefresh }: DLQProps) {
  const [entries, setEntries] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<any | null>(null);

  const getBaseUrl = () => {
    return window.location.port === '5173' ? 'http://localhost:3000' : '';
  };

  const loadDLQ = async () => {
    if (queues.length === 0) return;
    setLoading(true);
    try {
      // Fetch DLQ entries for all queues or just query from backend jobs with status DEAD
      // Since our getSystemMetrics/listJobs can help or we can fetch DEAD jobs directly
      // Let's query DEAD jobs from all queues
      const allDeadJobs: any[] = [];
      
      for (const queue of queues) {
        const res = await fetch(`${getBaseUrl()}/api/jobs/queue/${queue.id}?status=DEAD&limit=50`, {
          headers: { 'Authorization': `Bearer ${authToken}` }
        });
        const data = await res.json();
        if (res.ok && data.jobs) {
          allDeadJobs.push(...data.jobs.map((j: any) => ({
            ...j,
            queueName: queue.name
          })));
        }
      }

      // Sort by updatedAt desc
      allDeadJobs.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      setEntries(allDeadJobs);
    } catch (e) {
      console.error('Error fetching DLQ jobs:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDLQ();
  }, [queues]);

  const handleRetry = async (jobId: string) => {
    try {
      const res = await fetch(`${getBaseUrl()}/api/jobs/${jobId}/retry`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (res.ok) {
        setSelectedEntry(null);
        loadDLQ();
        onRefresh();
      } else {
        const err = await res.json();
        alert(`Failed to retry job: ${err.error}`);
      }
    } catch (e) {
      alert('Error triggering retry');
    }
  };

  const handleDelete = async (jobId: string) => {
    if (!window.confirm('Delete this permanently failed job record?')) return;
    try {
      const res = await fetch(`${getBaseUrl()}/api/jobs/${jobId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (res.ok) {
        setSelectedEntry(null);
        loadDLQ();
        onRefresh();
      }
    } catch (e) {
      alert('Error deleting DLQ job');
    }
  };

  return (
    <div className="animate-fade-in">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle style={{ color: 'var(--color-danger)' }} />
            Dead Letter Queue (DLQ)
          </h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Inspect permanent failures where max retries were exceeded. Reschedule them manually once issues are resolved.
          </p>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={loadDLQ} title="Reload DLQ">
          <RefreshCw size={14} />
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: selectedEntry ? '1fr 1fr' : '1fr', gap: '24px' }}>
        {/* Table List */}
        <div className="card table-container" style={{ alignSelf: 'start' }}>
          {loading ? (
            <div style={{ display: 'flex', padding: '48px', alignItems: 'center', justifyContent: 'center', gap: '12px', color: 'var(--text-secondary)' }}>
              <RefreshCw size={18} className="animate-spin" />
              <span>Fetching failures...</span>
            </div>
          ) : (
            <table className="custom-table">
              <thead>
                <tr>
                  <th>Job ID</th>
                  <th>Queue</th>
                  <th>Failed At</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id} style={{ cursor: 'pointer', backgroundColor: selectedEntry?.id === entry.id ? 'var(--bg-surface-hover)' : '' }} onClick={() => setSelectedEntry(entry)}>
                    <td>
                      <code style={{ fontSize: '0.8rem', color: 'var(--color-danger)', fontWeight: 600 }}>{entry.id.substring(0, 8)}...</code>
                    </td>
                    <td><span className="badge badge-queued" style={{ background: 'rgba(255,255,255,0.02)', color: 'var(--text-primary)', borderColor: 'var(--border-color)' }}>{entry.queueName}</span></td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {new Date(entry.updatedAt).toLocaleString()}
                    </td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                        <button className="btn btn-secondary btn-sm" style={{ padding: '6px' }} onClick={() => setSelectedEntry(entry)}>
                          <Eye size={12} />
                        </button>
                        <button className="btn btn-secondary btn-sm" style={{ padding: '6px' }} onClick={() => handleRetry(entry.id)} title="Retry Job">
                          <Play size={12} style={{ color: 'var(--color-success)' }} />
                        </button>
                        <button className="btn btn-secondary btn-sm" style={{ padding: '6px' }} onClick={() => handleDelete(entry.id)} title="Delete Permanent Record">
                          <Trash2 size={12} style={{ color: 'var(--color-danger)' }} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {entries.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>
                      Clear! No dead letters found in the selected project.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Detailed Inspector Panel */}
        {selectedEntry && (
          <div className="card animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px', alignSelf: 'start' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Failure Analysis</h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Job UUID: {selectedEntry.id}</span>
              </div>
              <button className="btn btn-secondary btn-sm" style={{ padding: '4px 8px' }} onClick={() => setSelectedEntry(null)}>Close</button>
            </div>

            <div>
              <h4 style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '6px', fontWeight: 600 }}>Payload Snapshot</h4>
              <pre style={{ backgroundColor: 'rgba(9, 13, 22, 0.6)', border: '1px solid var(--border-color)', padding: '12px', borderRadius: '8px', overflowX: 'auto', fontSize: '0.8rem', color: '#86efac', fontFamily: 'monospace' }}>
                {JSON.stringify(JSON.parse(selectedEntry.payload), null, 2)}
              </pre>
            </div>

            <div>
              <h4 style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '6px', fontWeight: 600 }}>Last Execution Attempt Details</h4>
              <div style={{ border: '1px solid var(--color-danger-border)', borderRadius: '8px', overflow: 'hidden' }}>
                <div style={{ padding: '12px', background: 'var(--color-danger-bg)', fontSize: '0.85rem', color: 'var(--color-danger)', fontWeight: 600 }}>
                  Fatal: Max attempts exceeded.
                </div>
                {/* Find the error from the logs or attempts. For dead letter view, we show a clean message */}
                <div style={{ padding: '16px', background: 'rgba(0,0,0,0.1)', fontSize: '0.8rem', borderTop: '1px solid var(--border-color)' }}>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '8px' }}>
                    Crash Reason:
                  </div>
                  <pre style={{ whiteSpace: 'pre-wrap', color: '#fca5a5', fontFamily: 'monospace', fontSize: '0.75rem' }}>
                    This job failed {selectedEntry.retryCount} times sequentially due to execution exceptions. The worker terminated attempts and pushed this job data snapshot to the Dead Letter Queue.
                  </pre>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', borderTop: '1px solid var(--border-color)', paddingTop: '16px' }}>
              <button className="btn btn-danger" onClick={() => handleDelete(selectedEntry.id)}>Purge Record</button>
              <button className="btn btn-primary" onClick={() => handleRetry(selectedEntry.id)}>Reschedule Job</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
