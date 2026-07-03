import { LayoutDashboard, Layers, Cpu, Search, AlertTriangle, LogOut } from 'lucide-react';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  user: any;
  onLogout: () => void;
  dlqCount: number;
}

export default function Sidebar({ activeTab, setActiveTab, user, onLogout, dlqCount }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <span style={{ fontSize: '1.5rem' }}>⚡</span>
        <div>
          <div style={{ fontWeight: 800, lineHeight: 1.1 }}>Antigravity</div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 500 }}>JOB SCHEDULER</div>
        </div>
      </div>

      <nav className="sidebar-nav">
        <button
          className={`sidebar-item ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
          style={{ background: 'none', border: 'none', width: '100%', textAlign: 'left' }}
        >
          <LayoutDashboard size={18} />
          <span>Dashboard</span>
        </button>

        <button
          className={`sidebar-item ${activeTab === 'queues' ? 'active' : ''}`}
          onClick={() => setActiveTab('queues')}
          style={{ background: 'none', border: 'none', width: '100%', textAlign: 'left' }}
        >
          <Layers size={18} />
          <span>Queues</span>
        </button>

        <button
          className={`sidebar-item ${activeTab === 'workers' ? 'active' : ''}`}
          onClick={() => setActiveTab('workers')}
          style={{ background: 'none', border: 'none', width: '100%', textAlign: 'left' }}
        >
          <Cpu size={18} />
          <span>Workers</span>
        </button>

        <button
          className={`sidebar-item ${activeTab === 'jobs' ? 'active' : ''}`}
          onClick={() => setActiveTab('jobs')}
          style={{ background: 'none', border: 'none', width: '100%', textAlign: 'left' }}
        >
          <Search size={18} />
          <span>Jobs Explorer</span>
        </button>

        <button
          className={`sidebar-item ${activeTab === 'dlq' ? 'active' : ''}`}
          onClick={() => setActiveTab('dlq')}
          style={{
            background: 'none',
            border: 'none',
            width: '100%',
            textAlign: 'left',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <AlertTriangle size={18} />
            <span>Dead Letters</span>
          </div>
          {dlqCount > 0 && (
            <span style={{
              backgroundColor: 'var(--color-danger-bg)',
              color: 'var(--color-danger)',
              border: '1px solid var(--color-danger-border)',
              padding: '2px 8px',
              borderRadius: '10px',
              fontSize: '0.7rem',
              fontWeight: 700
            }}>
              {dlqCount}
            </span>
          )}
        </button>
      </nav>

      <div className="sidebar-footer">
        <div style={{ marginBottom: '12px' }}>
          <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{user?.name || 'User'}</div>
          <div style={{ fontSize: '0.75rem', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.email}</div>
        </div>
        <button
          onClick={onLogout}
          className="sidebar-item"
          style={{
            background: 'none',
            border: 'none',
            width: '100%',
            textAlign: 'left',
            padding: '8px 12px',
            color: 'var(--color-danger)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <LogOut size={16} />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
}
