import { Cpu, Heart, Layers, Activity } from 'lucide-react';

interface WorkersProps {
  workers: any[];
}

export default function Workers({ workers }: WorkersProps) {
  const getStatusBadgeClass = (status: string) => {
    switch (status) {
      case 'ACTIVE': return 'indicator-active';
      case 'IDLE': return 'indicator-idle';
      case 'OFFLINE':
      default:
        return 'indicator-offline';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'ACTIVE': return 'Active (Executing)';
      case 'IDLE': return 'Idle (Waiting)';
      case 'OFFLINE':
      default:
        return 'Offline';
    }
  };

  const getProgressBarColor = (val: number) => {
    if (val > 80) return 'var(--color-danger)';
    if (val > 50) return 'var(--color-warning)';
    return 'var(--color-primary)';
  };

  return (
    <div className="animate-fade-in">
      <div style={{ marginBottom: '24px' }}>
        <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Worker Nodes</h2>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          Monitor the health, resource metrics, active tasks count, and heartbeat of distributed worker nodes.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
        {workers.map((worker) => (
          <div key={worker.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            
            {/* Header: Name and Pulse Status */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Activity size={16} style={{ color: 'var(--color-info)' }} />
                  {worker.name}
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>ID: {worker.id}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 10px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border-color)', borderRadius: '16px' }}>
                <span className={`pulse-indicator ${getStatusBadgeClass(worker.status)}`}></span>
                <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>{getStatusText(worker.status)}</span>
              </div>
            </div>

            {/* Metrics */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', borderTop: '1px solid var(--border-color)', borderBottom: '1px solid var(--border-color)', padding: '16px 0' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><Cpu size={12} /> CPU</span>
                  <span>{worker.cpuUsage}%</span>
                </div>
                <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.05)', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{ width: `${worker.cpuUsage}%`, height: '100%', background: getProgressBarColor(worker.cpuUsage), borderRadius: '3px', transition: 'width 0.5s' }}></div>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><Cpu size={12} /> RAM</span>
                  <span>{worker.memoryUsage}%</span>
                </div>
                <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.05)', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{ width: `${worker.memoryUsage}%`, height: '100%', background: getProgressBarColor(worker.memoryUsage), borderRadius: '3px', transition: 'width 0.5s' }}></div>
                </div>
              </div>
            </div>

            {/* Bottom Panel: Jobs count and heartbeat */}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Layers size={14} />
                <span>Running: <strong>{worker.activeJobsCount} tasks</strong></span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Heart size={14} style={{ color: 'var(--color-danger)' }} />
                <span>Heartbeat: <strong>{new Date(worker.lastHeartbeatAt).toLocaleTimeString()}</strong></span>
              </div>
            </div>

          </div>
        ))}

        {workers.length === 0 && (
          <div className="card" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '48px', color: 'var(--text-secondary)' }}>
            No registered worker processes online. Start workers in the terminal with `npm run worker`.
          </div>
        )}
      </div>
    </div>
  );
}
