import React, { useState, useEffect } from 'react';
import { Play, Trash2, Search, Filter, Eye, RefreshCw, X, Calendar } from 'lucide-react';

interface JobsProps {
  queues: any[];
  authToken: string;
  selectedQueueIdFilter: string;
  setSelectedQueueIdFilter: (id: string) => void;
}

export default function Jobs({
  queues,
  authToken,
  selectedQueueIdFilter,
  setSelectedQueueIdFilter
}: JobsProps) {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [jobs, setJobs] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, pages: 1, total: 0 });
  const [loading, setLoading] = useState(false);

  // Inspector modal states
  const [selectedJob, setSelectedJob] = useState<any | null>(null);
  const [showInspector, setShowInspector] = useState(false);

  // Create Job modal states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [targetQueueId, setTargetQueueId] = useState('');
  const [jobType, setJobType] = useState<'IMMEDIATE' | 'DELAYED' | 'CRON' | 'BATCH'>('IMMEDIATE');
  const [payloadText, setPayloadText] = useState('{\n  "hello": "world"\n}');
  const [priority, setPriority] = useState(0);
  const [delayMs, setDelayMs] = useState(5000);
  const [cronExpression, setCronExpression] = useState('*/5 * * * *');
  const [maxRetries, setMaxRetries] = useState(3);
  const [strategy, setStrategy] = useState('EXPONENTIAL');
  const [baseDelayMs, setBaseDelayMs] = useState(1000);
  const [maxDelayMs, setMaxDelayMs] = useState(30000);
  const [createFeedback, setCreateFeedback] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const getBaseUrl = () => {
    return window.location.port === '5173' ? 'http://localhost:3000' : '';
  };

  useEffect(() => {
    if (queues.length > 0 && !targetQueueId) {
      setTargetQueueId(queues[0].id);
    }
  }, [queues]);

  const loadJobs = async (page = 1) => {
    const activeQueueId = selectedQueueIdFilter || (queues[0]?.id || '');
    if (!activeQueueId) return;

    setLoading(true);
    try {
      const statusParam = statusFilter !== 'ALL' ? `&status=${statusFilter}` : '';
      const queryParam = searchQuery ? `&query=${encodeURIComponent(searchQuery)}` : '';
      const res = await fetch(
        `${getBaseUrl()}/api/jobs/queue/${activeQueueId}?page=${page}&limit=${pagination.limit}${statusParam}${queryParam}`,
        {
          headers: { 'Authorization': `Bearer ${authToken}` }
        }
      );
      const data = await res.json();
      if (res.ok) {
        setJobs(data.jobs || []);
        setPagination(data.pagination || { page: 1, limit: 15, pages: 1, total: 0 });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // Reload jobs on filter/search change
  useEffect(() => {
    loadJobs(1);
  }, [selectedQueueIdFilter, statusFilter, searchQuery, queues]);

  const handleOpenInspector = async (jobId: string) => {
    try {
      const res = await fetch(`${getBaseUrl()}/api/jobs/${jobId}`, {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      const data = await res.json();
      if (res.ok) {
        setSelectedJob(data.job);
        setShowInspector(true);
      }
    } catch (e) {
      alert('Error fetching job details');
    }
  };

  const handleRetryJob = async (jobId: string) => {
    try {
      const res = await fetch(`${getBaseUrl()}/api/jobs/${jobId}/retry`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (res.ok) {
        loadJobs(pagination.page);
        if (showInspector && selectedJob?.id === jobId) {
          handleOpenInspector(jobId); // reload inspector
        }
      } else {
        const err = await res.json();
        alert(`Failed to retry: ${err.error}`);
      }
    } catch (e) {
      alert('Network error trying to queue job retry');
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    if (!window.confirm('Delete this job? All execution history and logs will be lost.')) return;
    try {
      const res = await fetch(`${getBaseUrl()}/api/jobs/${jobId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (res.ok) {
        loadJobs(pagination.page);
        setShowInspector(false);
      }
    } catch (e) {
      alert('Failed to delete job');
    }
  };

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateFeedback(null);
    setCreating(true);

    let parsedPayload;
    try {
      parsedPayload = JSON.parse(payloadText);
    } catch (err: any) {
      setCreateFeedback('Error: Invalid JSON payload structure');
      setCreating(false);
      return;
    }

    const isBatch = jobType === 'BATCH';
    const endpoint = isBatch 
      ? `/api/jobs/queue/${targetQueueId}/batch`
      : `/api/jobs/queue/${targetQueueId}`;

    let bodyPayload: any = {};

    if (isBatch) {
      bodyPayload = {
        jobs: [
          {
            payload: parsedPayload,
            priority,
            maxRetries,
            retryStrategy: strategy,
            baseDelayMs,
            maxDelayMs
          },
          {
            payload: { ...parsedPayload, _batchIndex: 2 },
            priority,
            maxRetries,
            retryStrategy: strategy,
            baseDelayMs,
            maxDelayMs
          }
        ]
      };
    } else {
      bodyPayload = {
        payload: parsedPayload,
        priority,
        maxRetries,
        retryStrategy: strategy,
        baseDelayMs,
        maxDelayMs
      };

      if (jobType === 'DELAYED') {
        bodyPayload.delayMs = delayMs;
      } else if (jobType === 'CRON') {
        bodyPayload.cron = cronExpression;
      }
    }

    try {
      const res = await fetch(`${getBaseUrl()}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify(bodyPayload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to schedule job');
      
      setCreateFeedback(data.message || 'Job created successfully!');
      loadJobs(1);
      setTimeout(() => {
        setShowCreateModal(false);
        setCreateFeedback(null);
      }, 1500);
    } catch (err: any) {
      setCreateFeedback(`Error: ${err.message}`);
    } finally {
      setCreating(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'QUEUED': return <span className="badge badge-queued">Queued</span>;
      case 'SCHEDULED': return <span className="badge badge-queued" style={{ borderColor: 'var(--color-info-border)', color: 'var(--color-info)' }}>Scheduled</span>;
      case 'CLAIMED': return <span className="badge badge-running" style={{ color: 'var(--color-warning)' }}>Claimed</span>;
      case 'RUNNING': return <span className="badge badge-running">Running</span>;
      case 'COMPLETED': return <span className="badge badge-completed">Completed</span>;
      case 'FAILED': return <span className="badge badge-failed">Failed</span>;
      case 'DEAD': return <span className="badge badge-dead">Dead</span>;
      default: return <span className="badge">{status}</span>;
    }
  };

  const formatDuration = (start: string, finish: string | null) => {
    if (!finish) return '-';
    const diff = new Date(finish).getTime() - new Date(start).getTime();
    return `${diff}ms`;
  };

  return (
    <div className="animate-fade-in">
      
      {/* Filtering Header */}
      <div className="card" style={{ marginBottom: '24px', padding: '16px 24px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', justifyContent: 'space-between' }}>
          
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Filter size={16} style={{ color: 'var(--text-secondary)' }} />
              <select
                value={selectedQueueIdFilter}
                onChange={(e) => setSelectedQueueIdFilter(e.target.value)}
                className="form-input"
                style={{ width: '180px', padding: '6px 10px' }}
              >
                {queues.map(q => (
                  <option key={q.id} value={q.id}>{q.name} queue</option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Status:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="form-input"
                style={{ width: '130px', padding: '6px 10px' }}
              >
                <option value="ALL">ALL STATUS</option>
                <option value="QUEUED">QUEUED</option>
                <option value="SCHEDULED">SCHEDULED</option>
                <option value="CLAIMED">CLAIMED</option>
                <option value="RUNNING">RUNNING</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="FAILED">FAILED</option>
                <option value="DEAD">DEAD</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', position: 'relative' }}>
              <input
                type="text"
                placeholder="Search payloads..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="form-input"
                style={{ width: '220px', padding: '6px 10px 6px 32px' }}
              />
              <Search size={14} style={{ position: 'absolute', left: '10px', color: 'var(--text-muted)' }} />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '12px' }}>
            <button className="btn btn-secondary btn-sm" onClick={() => loadJobs(pagination.page)} title="Reload Jobs">
              <RefreshCw size={14} />
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => setShowCreateModal(true)}>
              Schedule Job
            </button>
          </div>

        </div>
      </div>

      {/* Jobs Table */}
      <div className="card table-container">
        {loading ? (
          <div style={{ display: 'flex', padding: '48px', alignItems: 'center', justifyContent: 'center', gap: '12px', color: 'var(--text-secondary)' }}>
            <RefreshCw size={18} className="animate-spin" />
            <span>Loading jobs database...</span>
          </div>
        ) : (
          <>
            <table className="custom-table">
              <thead>
                <tr>
                  <th>Job ID / Payload</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Worker</th>
                  <th>Retries</th>
                  <th>Duration</th>
                  <th>Scheduled / Run At</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <div>
                        <code style={{ fontSize: '0.8rem', color: 'var(--color-info)', fontWeight: 600 }}>{job.id.substring(0, 8)}...</code>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: '2px' }}>
                          {job.payload}
                        </div>
                      </div>
                    </td>
                    <td>{getStatusBadge(job.status)}</td>
                    <td><strong style={{ color: job.priority > 0 ? 'var(--color-info)' : 'var(--text-primary)' }}>{job.priority}</strong></td>
                    <td>{job.worker?.name || <span style={{ color: 'var(--text-muted)' }}>-</span>}</td>
                    <td>{job.retryCount}</td>
                    <td>{formatDuration(job.claimedAt || job.createdAt, job.finishedAt)}</td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {new Date(job.runAt).toLocaleTimeString()}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                        <button className="btn btn-secondary btn-sm" style={{ padding: '6px' }} onClick={() => handleOpenInspector(job.id)} title="View Logs">
                          <Eye size={12} />
                        </button>
                        {(job.status === 'FAILED' || job.status === 'DEAD') && (
                          <button className="btn btn-secondary btn-sm" style={{ padding: '6px' }} onClick={() => handleRetryJob(job.id)} title="Retry Job">
                            <Play size={12} style={{ color: 'var(--color-success)' }} />
                          </button>
                        )}
                        <button className="btn btn-secondary btn-sm" style={{ padding: '6px' }} onClick={() => handleDeleteJob(job.id)} title="Delete Job">
                          <Trash2 size={12} style={{ color: 'var(--color-danger)' }} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {jobs.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>
                      No jobs match the current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* Pagination footer */}
            {pagination.pages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderTop: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Showing {jobs.length} of {pagination.total} jobs
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={pagination.page <= 1}
                    onClick={() => loadJobs(pagination.page - 1)}
                  >
                    Previous
                  </button>
                  <span style={{ fontSize: '0.85rem', alignSelf: 'center', margin: '0 8px' }}>
                    Page {pagination.page} of {pagination.pages}
                  </span>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={pagination.page >= pagination.pages}
                    onClick={() => loadJobs(pagination.page + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* JOB INSPECTOR DRAWER / MODAL */}
      {showInspector && selectedJob && (
        <div className="modal-overlay">
          <div className="modal-content animate-fade-in" style={{ maxWidth: '680px', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid var(--border-color)', paddingBottom: '14px' }}>
              <div>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Job Inspector</h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>UUID: {selectedJob.id}</span>
              </div>
              <button onClick={() => setShowInspector(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px', paddingRight: '4px' }}>
              
              {/* Meta Parameters Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '16px', padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>STATUS</div>
                  <div style={{ marginTop: '4px' }}>{getStatusBadge(selectedJob.status)}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>RETRIES</div>
                  <div style={{ marginTop: '4px', fontWeight: 700, fontSize: '0.95rem' }}>{selectedJob.retryCount} attempt(s)</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>QUEUE</div>
                  <div style={{ marginTop: '4px', fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-primary)' }}>{selectedJob.queue?.name}</div>
                </div>
              </div>

              {/* Payload Viewer */}
              <div>
                <h4 style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '8px' }}>Job Payload (JSON)</h4>
                <pre style={{ backgroundColor: 'rgba(9, 13, 22, 0.6)', border: '1px solid var(--border-color)', padding: '12px', borderRadius: '8px', overflowX: 'auto', fontSize: '0.8rem', color: '#86efac', fontFamily: 'monospace' }}>
                  {JSON.stringify(JSON.parse(selectedJob.payload), null, 2)}
                </pre>
              </div>

              {/* Executions Logs */}
              <div>
                <h4 style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '12px' }}>Worker Event Logs</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
                  {selectedJob.logs.map((log: any) => (
                    <div key={log.id} style={{ display: 'flex', gap: '12px', fontSize: '0.8rem', padding: '8px', background: 'rgba(255,255,255,0.01)', border: '1px solid rgba(255,255,255,0.03)', borderRadius: '6px' }}>
                      <span style={{ color: 'var(--text-secondary)', width: '70px' }}>{new Date(log.timestamp).toLocaleTimeString()}</span>
                      <span style={{
                        fontWeight: 700,
                        width: '50px',
                        color: log.level === 'ERROR' ? 'var(--color-danger)' : log.level === 'WARN' ? 'var(--color-warning)' : 'var(--color-success)'
                      }}>{log.level}</span>
                      <span style={{ flex: 1, color: 'var(--text-primary)' }}>{log.message}</span>
                    </div>
                  ))}
                  {selectedJob.logs.length === 0 && (
                    <div style={{ textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)', padding: '12px' }}>No logs written yet.</div>
                  )}
                </div>
              </div>

              {/* Retry Trace (Execution attempts details) */}
              {selectedJob.executions.length > 0 && (
                <div>
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '12px' }}>Execution Attempts History</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {selectedJob.executions.map((exec: any) => (
                      <div key={exec.id} style={{ border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'var(--bg-surface-hover)', fontSize: '0.8rem' }}>
                          <span>Attempt #{exec.attemptNumber} (Worker: {selectedJob.worker?.name || 'Unknown'})</span>
                          <span style={{ fontWeight: 600, color: exec.status === 'COMPLETED' ? 'var(--color-success)' : 'var(--color-danger)' }}>{exec.status}</span>
                        </div>
                        {exec.errorMessage && (
                          <div style={{ padding: '12px', fontSize: '0.8rem', borderTop: '1px solid var(--border-color)' }}>
                            <div style={{ color: 'var(--color-danger)', fontWeight: 600, marginBottom: '6px' }}>Error: {exec.errorMessage}</div>
                            {exec.stackTrace && (
                              <pre style={{ background: 'rgba(239, 68, 68, 0.05)', color: '#fca5a5', padding: '8px', borderRadius: '4px', overflowX: 'auto', fontSize: '0.7rem', maxHeight: '100px', overflowY: 'auto', fontFamily: 'monospace' }}>
                                {exec.stackTrace}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', borderTop: '1px solid var(--border-color)', paddingTop: '16px', marginTop: '20px' }}>
              <button className="btn btn-secondary" onClick={() => setShowInspector(false)}>
                Close
              </button>
              {(selectedJob.status === 'FAILED' || selectedJob.status === 'DEAD') && (
                <button className="btn btn-primary" onClick={() => handleRetryJob(selectedJob.id)}>
                  Queue Retry
                </button>
              )}
              <button className="btn btn-danger" onClick={() => handleDeleteJob(selectedJob.id)}>
                Delete Job
              </button>
            </div>

          </div>
        </div>
      )}

      {/* CREATE JOB WIZARD MODAL */}
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="modal-content animate-fade-in" style={{ maxWidth: '600px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Schedule Background Job</h3>
              <button onClick={() => { setShowCreateModal(false); setCreateFeedback(null); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                <X size={20} />
              </button>
            </div>

            {createFeedback && (
              <div style={{
                backgroundColor: createFeedback.startsWith('Error') ? 'var(--color-danger-bg)' : 'var(--color-success-bg)',
                border: `1px solid ${createFeedback.startsWith('Error') ? 'var(--color-danger-border)' : 'var(--color-success-border)'}`,
                color: createFeedback.startsWith('Error') ? 'var(--color-danger)' : 'var(--color-success)',
                padding: '10px',
                borderRadius: '8px',
                fontSize: '0.8rem',
                marginBottom: '16px'
              }}>
                {createFeedback}
              </div>
            )}

            <form onSubmit={handleCreateJob}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">Target Queue</label>
                  <select
                    className="form-input"
                    value={targetQueueId}
                    onChange={(e) => setTargetQueueId(e.target.value)}
                    required
                  >
                    {queues.map(q => (
                      <option key={q.id} value={q.id}>{q.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Scheduling Type</label>
                  <select
                    className="form-input"
                    value={jobType}
                    onChange={(e) => setJobType(e.target.value as any)}
                  >
                    <option value="IMMEDIATE">IMMEDIATE (Run Now)</option>
                    <option value="DELAYED">DELAYED (Run Later)</option>
                    <option value="CRON">RECURRING (Cron Expression)</option>
                    <option value="BATCH">BATCH (Multiple jobs)</option>
                  </select>
                </div>
              </div>

              {/* Conditionally render Delayed or Cron inputs */}
              {jobType === 'DELAYED' && (
                <div className="form-group animate-fade-in" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <Calendar size={18} style={{ color: 'var(--color-primary)' }} />
                  <div style={{ flex: 1 }}>
                    <label className="form-label">Execution Delay (ms)</label>
                    <input
                      type="number"
                      className="form-input"
                      value={delayMs}
                      onChange={(e) => setDelayMs(parseInt(e.target.value))}
                      min={0}
                      required
                    />
                  </div>
                </div>
              )}

              {jobType === 'CRON' && (
                <div className="form-group animate-fade-in" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <Calendar size={18} style={{ color: 'var(--color-info)' }} />
                  <div style={{ flex: 1 }}>
                    <label className="form-label">Cron Schedule</label>
                    <input
                      type="text"
                      className="form-input"
                      value={cronExpression}
                      onChange={(e) => setCronExpression(e.target.value)}
                      placeholder="*/5 * * * *"
                      required
                    />
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Standard 5-field cron. e.g. '*/2 * * * *' (every 2 mins)</span>
                  </div>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">Job Payload (JSON)</label>
                <textarea
                  className="form-input"
                  style={{ fontFamily: 'monospace', height: '110px', fontSize: '0.8rem', resize: 'vertical' }}
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  required
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  For HTTP: <code>{`{"type":"HTTP_REQUEST","url":"http://..."}`}</code>. For Simulated: <code>{`{"type":"SIMULATED_WORK","durationMs":2000,"failureRate":0.2}`}</code>
                </span>
              </div>

              {/* Advanced toggle */}
              <details style={{ marginTop: '16px' }}>
                <summary style={{ color: 'var(--color-primary)', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', outline: 'none' }}>
                  Override Retry Policy Details
                </summary>
                
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginTop: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">Job Priority</label>
                    <input
                      type="number"
                      className="form-input"
                      value={priority}
                      onChange={(e) => setPriority(parseInt(e.target.value))}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Max Attempts</label>
                    <input
                      type="number"
                      className="form-input"
                      value={maxRetries}
                      onChange={(e) => setMaxRetries(parseInt(e.target.value))}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">Backoff</label>
                    <select
                      className="form-input"
                      value={strategy}
                      onChange={(e) => setStrategy(e.target.value)}
                    >
                      <option value="EXPONENTIAL">EXPONENTIAL</option>
                      <option value="LINEAR">LINEAR</option>
                      <option value="FIXED">FIXED</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Base Delay (ms)</label>
                    <input
                      type="number"
                      className="form-input"
                      value={baseDelayMs}
                      onChange={(e) => setBaseDelayMs(parseInt(e.target.value))}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Max Delay (ms)</label>
                    <input
                      type="number"
                      className="form-input"
                      value={maxDelayMs}
                      onChange={(e) => setMaxDelayMs(parseInt(e.target.value))}
                    />
                  </div>
                </div>
              </details>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px', borderTop: '1px solid var(--border-color)', paddingTop: '20px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => { setShowCreateModal(false); setCreateFeedback(null); }}
                  disabled={creating}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? 'Scheduling...' : 'Queue Job'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
