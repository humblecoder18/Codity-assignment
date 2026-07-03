import { useState } from 'react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Play, Sparkles, Layers, Cpu, Clock, AlertTriangle, ArrowRight } from 'lucide-react';

interface DashboardProps {
  metrics: any;
  queues: any[];
  activeProject: any;
  authToken: string;
  onRefresh: () => void;
}

export default function Dashboard({
  metrics,
  queues,
  activeProject,
  authToken,
  onRefresh
}: DashboardProps) {
  const [triggering, setTriggering] = useState(false);
  const [demoFeedback, setDemoFeedback] = useState<string | null>(null);

  const getBaseUrl = () => {
    return window.location.port === '5173' ? 'http://localhost:3000' : '';
  };

  const handleCreateMockJobs = async (type: 'success' | 'failure' | 'http' | 'batch') => {
    if (queues.length === 0) {
      setDemoFeedback('Please create a queue first!');
      return;
    }
    
    setTriggering(true);
    setDemoFeedback(null);
    
    const defaultQueue = queues.find(q => q.name === 'default') || queues[0];
    const queueId = defaultQueue.id;

    let payload: any = {};
    let url = `${getBaseUrl()}/api/jobs/queue/${queueId}`;

    if (type === 'success') {
      payload = {
        payload: {
          type: 'SIMULATED_WORK',
          durationMs: 1500,
          failureRate: 0,
          description: 'Simulated successful reporting computation'
        },
        priority: 5
      };
    } else if (type === 'failure') {
      payload = {
        payload: {
          type: 'SIMULATED_WORK',
          durationMs: 1000,
          failureRate: 1.0, // Force failure
          errorMessage: 'Connection timed out on external payment gateway'
        },
        priority: 1,
        // Override retry policy
        maxRetries: 2,
        retryStrategy: 'EXPONENTIAL',
        baseDelayMs: 2000,
        maxDelayMs: 10000
      };
    } else if (type === 'http') {
      payload = {
        payload: {
          type: 'HTTP_REQUEST',
          url: 'https://httpbin.org/status/200',
          method: 'GET',
          headers: { 'X-Scheduler-Demo': 'Antigravity' }
        },
        priority: 3
      };
    } else if (type === 'batch') {
      url = `${getBaseUrl()}/api/jobs/queue/${queueId}/batch`;
      payload = {
        jobs: [
          { payload: { type: 'SIMULATED_WORK', durationMs: 800, name: 'Batch Job #1' }, priority: 1 },
          { payload: { type: 'SIMULATED_WORK', durationMs: 1200, name: 'Batch Job #2' }, priority: 5 },
          { payload: { type: 'SIMULATED_WORK', durationMs: 600, name: 'Batch Job #3' }, priority: 10 }
        ]
      };
    }

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error('Failed to schedule mock jobs');
      
      const data = await res.json();
      setDemoFeedback(data.message || 'Job scheduled successfully!');
      onRefresh();
      
      // Clear feedback after 3 seconds
      setTimeout(() => setDemoFeedback(null), 3000);
    } catch (e: any) {
      setDemoFeedback(`Error: ${e.message}`);
    } finally {
      setTriggering(false);
    }
  };

  const chartData = metrics?.throughputData || [];
  const jobsBreakdown = metrics?.jobsCount || {
    QUEUED: 0,
    SCHEDULED: 0,
    CLAIMED: 0,
    RUNNING: 0,
    COMPLETED: 0,
    FAILED: 0,
    DEAD: 0
  };

  const totalJobsCount = (Object.values(jobsBreakdown) as number[]).reduce((a, b) => a + b, 0);

  return (
    <div className="animate-fade-in">
      {/* Overview Cards */}
      <div className="stat-grid">
        <div className="card stat-card" style={{ borderLeft: '4px solid var(--color-primary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="stat-title">Active Queues</span>
            <Layers size={18} style={{ color: 'var(--color-primary)' }} />
          </div>
          <span className="stat-value">{metrics?.queuesCount ?? 0}</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '8px' }}>
            Project: {activeProject?.name}
          </span>
        </div>

        <div className="card stat-card" style={{ borderLeft: '4px solid var(--color-info)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="stat-title">Workers Online</span>
            <Cpu size={18} style={{ color: 'var(--color-info)' }} />
          </div>
          <span className="stat-value">{metrics?.activeWorkersCount ?? 0}</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '8px' }}>
            Out of {metrics?.totalWorkersCount ?? 0} registered
          </span>
        </div>

        <div className="card stat-card" style={{ borderLeft: '4px solid var(--color-warning)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="stat-title">Avg Latency</span>
            <Clock size={18} style={{ color: 'var(--color-warning)' }} />
          </div>
          <span className="stat-value">{(metrics?.avgLatencyMs ?? 0) / 1000}s</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '8px' }}>
            For last 100 executions
          </span>
        </div>

        <div className="card stat-card" style={{ borderLeft: '4px solid var(--color-danger)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="stat-title">DLQ Failures</span>
            <AlertTriangle size={18} style={{ color: 'var(--color-danger)' }} />
          </div>
          <span className="stat-value" style={{ color: (metrics?.dlqCount ?? 0) > 0 ? 'var(--color-danger)' : 'var(--text-primary)' }}>
            {metrics?.dlqCount ?? 0}
          </span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '8px' }}>
            Require attention
          </span>
        </div>
      </div>

      {/* Jobs State Panel */}
      <div className="card" style={{ marginBottom: '32px' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '20px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>
          Job State Metrics ({totalJobsCount} Total Jobs)
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '16px' }}>
          <div style={{ padding: '16px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '4px' }}>QUEUED</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-warning)' }}>{jobsBreakdown.QUEUED}</div>
          </div>
          <div style={{ padding: '16px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '4px' }}>SCHEDULED</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-info)' }}>{jobsBreakdown.SCHEDULED}</div>
          </div>
          <div style={{ padding: '16px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '4px' }}>RUNNING</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-primary)' }}>{jobsBreakdown.RUNNING}</div>
          </div>
          <div style={{ padding: '16px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '4px' }}>COMPLETED</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-success)' }}>{jobsBreakdown.COMPLETED}</div>
          </div>
          <div style={{ padding: '16px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '4px' }}>FAILED</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-danger)' }}>{jobsBreakdown.FAILED}</div>
          </div>
          <div style={{ padding: '16px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '4px' }}>DEAD (DLQ)</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700, color: '#fca5a5' }}>{jobsBreakdown.DEAD}</div>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '32px', marginBottom: '32px' }}>
        {/* Throughput Chart */}
        <div className="card" style={{ height: '380px', display: 'flex', flexDirection: 'column' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '16px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>
            System Throughput (Last 24 Hours)
          </h3>
          <div style={{ flex: 1, width: '100%', minHeight: 0 }}>
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorCompleted" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--color-success)" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="var(--color-success)" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorFailed" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--color-danger)" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="var(--color-danger)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="hour" stroke="var(--text-muted)" fontSize={11} tickLine={false} />
                  <YAxis stroke="var(--text-muted)" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', fontFamily: 'var(--font-sans)' }}
                  />
                  <Legend verticalAlign="top" height={36} />
                  <Area
                    type="monotone"
                    dataKey="completed"
                    name="Completed Tasks"
                    stroke="var(--color-success)"
                    fillOpacity={1}
                    fill="url(#colorCompleted)"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="failed"
                    name="Failed Attempts"
                    stroke="var(--color-danger)"
                    fillOpacity={1}
                    fill="url(#colorFailed)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                No recent executions found. Use the Demo Trigger utilities on the right!
              </div>
            )}
          </div>
        </div>

        {/* Demo trigger / Quick Actions */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sparkles size={16} style={{ color: 'var(--color-primary)' }} />
              Quick Test Utilities
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '20px' }}>
              Instantly create mock tasks to see how queues process jobs and workers perform retries in real-time.
            </p>

            {demoFeedback && (
              <div style={{
                backgroundColor: demoFeedback.startsWith('Error') ? 'var(--color-danger-bg)' : 'var(--color-success-bg)',
                border: `1px solid ${demoFeedback.startsWith('Error') ? 'var(--color-danger-border)' : 'var(--color-success-border)'}`,
                color: demoFeedback.startsWith('Error') ? 'var(--color-danger)' : 'var(--color-success)',
                padding: '10px',
                borderRadius: '8px',
                fontSize: '0.8rem',
                marginBottom: '16px',
                fontWeight: 500
              }}>
                {demoFeedback}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                className="btn btn-secondary btn-sm"
                style={{ justifyContent: 'space-between', padding: '10px 14px' }}
                onClick={() => handleCreateMockJobs('success')}
                disabled={triggering || queues.length === 0}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Play size={14} style={{ color: 'var(--color-success)' }} />
                  <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Create Successful Job</span>
                </div>
                <ArrowRight size={14} style={{ color: 'var(--text-muted)' }} />
              </button>

              <button
                className="btn btn-secondary btn-sm"
                style={{ justifyContent: 'space-between', padding: '10px 14px' }}
                onClick={() => handleCreateMockJobs('failure')}
                disabled={triggering || queues.length === 0}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Play size={14} style={{ color: 'var(--color-danger)' }} />
                  <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Create Failing Job (Retries & DLQ)</span>
                </div>
                <ArrowRight size={14} style={{ color: 'var(--text-muted)' }} />
              </button>

              <button
                className="btn btn-secondary btn-sm"
                style={{ justifyContent: 'space-between', padding: '10px 14px' }}
                onClick={() => handleCreateMockJobs('http')}
                disabled={triggering || queues.length === 0}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Play size={14} style={{ color: 'var(--color-info)' }} />
                  <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Create Webhook Job (HTTP 200)</span>
                </div>
                <ArrowRight size={14} style={{ color: 'var(--text-muted)' }} />
              </button>

              <button
                className="btn btn-secondary btn-sm"
                style={{ justifyContent: 'space-between', padding: '10px 14px' }}
                onClick={() => handleCreateMockJobs('batch')}
                disabled={triggering || queues.length === 0}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Play size={14} style={{ color: 'var(--color-primary)' }} />
                  <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Create Batch of 3 Jobs</span>
                </div>
                <ArrowRight size={14} style={{ color: 'var(--text-muted)' }} />
              </button>
            </div>
          </div>

          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)', paddingTop: '16px', marginTop: '16px' }}>
            Jobs will be queued in the <strong>{queues.find(q => q.name === 'default')?.name || queues[0]?.name || 'default'}</strong> queue. Launch the worker daemon via terminal (`npm run worker`) to start executing tasks.
          </div>
        </div>
      </div>
    </div>
  );
}
