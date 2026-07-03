import React, { useState } from 'react';
import { Layers, Plus, Trash2, Edit2, Play, Pause, ExternalLink } from 'lucide-react';

interface QueuesProps {
  queues: any[];
  activeProject: any;
  authToken: string;
  onRefresh: () => void;
  setActiveTab: (tab: string) => void;
  setSelectedQueueIdFilter: (id: string) => void;
}

export default function Queues({
  queues,
  activeProject,
  authToken,
  onRefresh,
  setActiveTab,
  setSelectedQueueIdFilter
}: QueuesProps) {
  const [showModal, setShowModal] = useState(false);
  const [editingQueue, setEditingQueue] = useState<any | null>(null);
  
  // Form states
  const [name, setName] = useState('');
  const [priority, setPriority] = useState(0);
  const [concurrencyLimit, setConcurrencyLimit] = useState(5);
  const [strategy, setStrategy] = useState('EXPONENTIAL');
  const [maxRetries, setMaxRetries] = useState(3);
  const [baseDelayMs, setBaseDelayMs] = useState(1000);
  const [maxDelayMs, setMaxDelayMs] = useState(30000);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const getBaseUrl = () => {
    return window.location.port === '5173' ? 'http://localhost:3000' : '';
  };

  const handleOpenCreate = () => {
    setEditingQueue(null);
    setName('');
    setPriority(0);
    setConcurrencyLimit(5);
    setStrategy('EXPONENTIAL');
    setMaxRetries(3);
    setBaseDelayMs(1000);
    setMaxDelayMs(30000);
    setError(null);
    setShowModal(true);
  };

  const handleOpenEdit = (queue: any) => {
    setEditingQueue(queue);
    setName(queue.name);
    setPriority(queue.priority);
    setConcurrencyLimit(queue.concurrencyLimit);
    
    const policy = queue.retryPolicy || {};
    setStrategy(policy.strategy || 'EXPONENTIAL');
    setMaxRetries(policy.maxRetries ?? 3);
    setBaseDelayMs(policy.baseDelayMs ?? 1000);
    setMaxDelayMs(policy.maxDelayMs ?? 30000);
    setError(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;

    setSaving(true);
    setError(null);

    const isEdit = !!editingQueue;
    const url = isEdit 
      ? `${getBaseUrl()}/api/queues/${editingQueue.id}`
      : `${getBaseUrl()}/api/queues/project/${activeProject.id}`;
    
    const method = isEdit ? 'PATCH' : 'POST';

    const payload = {
      name: isEdit ? undefined : name,
      priority,
      concurrencyLimit,
      retryPolicy: {
        strategy,
        maxRetries,
        baseDelayMs,
        maxDelayMs
      }
    };

    try {
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save queue configuration');
      }

      onRefresh();
      setShowModal(false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePause = async (queue: any) => {
    try {
      const res = await fetch(`${getBaseUrl()}/api/queues/${queue.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({ paused: !queue.paused })
      });
      if (!res.ok) throw new Error('Failed to update queue');
      onRefresh();
    } catch (err: any) {
      alert(`Error toggling pause state: ${err.message}`);
    }
  };

  const handleDelete = async (queueId: string) => {
    if (!window.confirm('Are you sure you want to delete this queue? All jobs, retries, and dead letter records inside it will be permanently deleted.')) {
      return;
    }

    try {
      const res = await fetch(`${getBaseUrl()}/api/queues/${queueId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (!res.ok) throw new Error('Failed to delete queue');
      onRefresh();
    } catch (err: any) {
      alert(`Error deleting queue: ${err.message}`);
    }
  };

  const handleViewJobs = (queueId: string) => {
    setSelectedQueueIdFilter(queueId);
    setActiveTab('jobs');
  };

  return (
    <div className="animate-fade-in">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Queues Overview</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Configure worker isolation, priority weighting, global limits, and backoff retry logic.
          </p>
        </div>
        <button className="btn btn-primary" onClick={handleOpenCreate}>
          <Plus size={16} />
          Create Queue
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {queues.map((queue) => {
          const stats = queue.stats || {};
          const totalJobs = (Object.values(stats) as number[]).reduce((a, b) => a + b, 0);

          return (
            <div key={queue.id} className="card" style={{ borderLeft: queue.paused ? '4px solid var(--text-muted)' : '4px solid var(--color-primary-hover)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
                
                {/* Column 1: Queue Config Details */}
                <div style={{ flex: 1, minWidth: '240px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                    <Layers size={18} style={{ color: queue.paused ? 'var(--text-secondary)' : 'var(--color-primary)' }} />
                    <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>{queue.name}</h3>
                    {queue.paused && (
                      <span className="badge" style={{ backgroundColor: 'var(--bg-surface-hover)', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', fontSize: '0.65rem' }}>
                        PAUSED
                      </span>
                    )}
                  </div>
                  
                  <div style={{ display: 'flex', gap: '16px', fontSize: '0.85rem', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
                    <div>Priority: <strong style={{ color: 'var(--text-primary)' }}>{queue.priority}</strong></div>
                    <div>Concurrency Limit: <strong style={{ color: 'var(--text-primary)' }}>{queue.concurrencyLimit} jobs</strong></div>
                    {queue.retryPolicy && (
                      <div>
                        Retry Policy:{' '}
                        <strong style={{ color: 'var(--text-primary)' }}>
                          {queue.retryPolicy.strategy} ({queue.retryPolicy.maxRetries}x, {queue.retryPolicy.baseDelayMs / 1000}s-{queue.retryPolicy.maxDelayMs / 1000}s)
                        </strong>
                      </div>
                    )}
                  </div>
                </div>

                {/* Column 2: Job breakdown metrics */}
                <div style={{ minWidth: '300px' }}>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.8rem', textAlign: 'center' }}>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600 }}>QUEUED</div>
                      <div style={{ fontWeight: 700, color: 'var(--color-warning)' }}>{stats.QUEUED || 0}</div>
                    </div>
                    <div style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.8rem', textAlign: 'center' }}>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600 }}>RUNNING</div>
                      <div style={{ fontWeight: 700, color: 'var(--color-primary)' }}>{stats.RUNNING || 0}</div>
                    </div>
                    <div style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.8rem', textAlign: 'center' }}>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600 }}>COMPLETED</div>
                      <div style={{ fontWeight: 700, color: 'var(--color-success)' }}>{stats.COMPLETED || 0}</div>
                    </div>
                    <div style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.8rem', textAlign: 'center' }}>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600 }}>FAILED</div>
                      <div style={{ fontWeight: 700, color: 'var(--color-danger)' }}>{stats.FAILED || 0}</div>
                    </div>
                    <div style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.8rem', textAlign: 'center' }}>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600 }}>DEAD</div>
                      <div style={{ fontWeight: 700, color: '#fca5a5' }}>{stats.DEAD || 0}</div>
                    </div>
                  </div>
                </div>

                {/* Column 3: Actions */}
                <div style={{ display: 'flex', gap: '8px', alignSelf: 'center' }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleTogglePause(queue)}
                    title={queue.paused ? 'Resume processing' : 'Pause processing'}
                  >
                    {queue.paused ? <Play size={14} style={{ color: 'var(--color-success)' }} /> : <Pause size={14} style={{ color: 'var(--color-warning)' }} />}
                  </button>
                  
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleOpenEdit(queue)}
                    title="Edit Configuration"
                  >
                    <Edit2 size={14} />
                  </button>

                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleViewJobs(queue.id)}
                    title="View Jobs Explorer"
                  >
                    <ExternalLink size={14} />
                  </button>

                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDelete(queue.id)}
                    title="Delete Queue"
                    disabled={totalJobs > 0}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {queues.length === 0 && (
          <div className="card" style={{ textAlign: 'center', padding: '48px', color: 'var(--text-secondary)' }}>
            No queues found. Click the button above to create one.
          </div>
        )}
      </div>

      {/* Create / Edit Queue Modal */}
      {showModal && (
        <div className="modal-overlay">
          <div className="modal-content animate-fade-in">
            <h3 style={{ marginBottom: '20px', fontSize: '1.2rem', fontWeight: 700 }}>
              {editingQueue ? 'Edit Queue Configuration' : 'Create New Queue'}
            </h3>

            {error && (
              <div style={{ backgroundColor: 'var(--color-danger-bg)', border: '1px solid var(--color-danger-border)', color: 'var(--color-danger)', padding: '10px', borderRadius: '8px', fontSize: '0.8rem', marginBottom: '16px' }}>
                {error}
              </div>
            )}

            <form onSubmit={handleSave}>
              <div className="form-group">
                <label className="form-label">Queue Name</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. notifications-sms"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={!!editingQueue}
                  required
                />
                {!editingQueue && <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Alphanumeric characters, hyphens, and underscores only.</span>}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">Queue Priority</label>
                  <input
                    type="number"
                    className="form-input"
                    value={priority}
                    onChange={(e) => setPriority(parseInt(e.target.value))}
                    required
                  />
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Higher runs first. e.g., -10, 0, 20</span>
                </div>

                <div className="form-group">
                  <label className="form-label">Concurrency Limit</label>
                  <input
                    type="number"
                    className="form-input"
                    value={concurrencyLimit}
                    onChange={(e) => setConcurrencyLimit(parseInt(e.target.value))}
                    min={1}
                    required
                  />
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Max jobs executing globally</span>
                </div>
              </div>

              <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: '20px 0 12px 0', borderTop: '1px solid var(--border-color)', paddingTop: '16px', color: 'var(--text-secondary)' }}>
                Default Retry Policy
              </h4>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">Backoff Strategy</label>
                  <select
                    className="form-input"
                    value={strategy}
                    onChange={(e) => setStrategy(e.target.value)}
                  >
                    <option value="FIXED">FIXED (constant delay)</option>
                    <option value="LINEAR">LINEAR (base * attempt)</option>
                    <option value="EXPONENTIAL">EXPONENTIAL (base * 2^attempt)</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Max Attempts</label>
                  <input
                    type="number"
                    className="form-input"
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(parseInt(e.target.value))}
                    min={0}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">Base Delay (ms)</label>
                  <input
                    type="number"
                    className="form-input"
                    value={baseDelayMs}
                    onChange={(e) => setBaseDelayMs(parseInt(e.target.value))}
                    min={100}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Max Delay (ms)</label>
                  <input
                    type="number"
                    className="form-input"
                    value={maxDelayMs}
                    onChange={(e) => setMaxDelayMs(parseInt(e.target.value))}
                    min={100}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px', borderTop: '1px solid var(--border-color)', paddingTop: '20px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowModal(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Queue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
