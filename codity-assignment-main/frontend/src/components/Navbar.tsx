import { useState } from 'react';
import { Plus, RefreshCw, Layers } from 'lucide-react';

interface NavbarProps {
  activeTab: string;
  projects: any[];
  activeProject: any;
  setActiveProject: (project: any) => void;
  onCreateProject: (name: string) => Promise<void>;
  isPolling: boolean;
  setIsPolling: (polling: boolean) => void;
  onRefresh: () => void;
}

export default function Navbar({
  activeTab,
  projects,
  activeProject,
  setActiveProject,
  onCreateProject,
  isPolling,
  setIsPolling,
  onRefresh
}: NavbarProps) {
  const [showNewProjModal, setShowNewProjModal] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [creating, setCreating] = useState(false);

  const getTitle = () => {
    switch (activeTab) {
      case 'dashboard': return 'Dashboard Overview';
      case 'queues': return 'Queue Configuration';
      case 'workers': return 'Worker Status & Heartbeats';
      case 'jobs': return 'Jobs Explorer';
      case 'dlq': return 'Dead Letter Queue (DLQ)';
      default: return 'Scheduler';
    }
  };

  const handleCreateProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    
    setCreating(true);
    try {
      await onCreateProject(newProjName);
      setNewProjName('');
      setShowNewProjModal(false);
    } catch (e) {
      console.error(e);
    } finally {
      setCreating(false);
    }
  };

  return (
    <header className="top-bar">
      <div>
        <h1 style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-primary)' }}>{getTitle()}</h1>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        {/* Project Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Layers size={16} style={{ color: 'var(--text-secondary)' }} />
          <select
            value={activeProject?.id || ''}
            onChange={(e) => {
              const selected = projects.find(p => p.id === e.target.value);
              if (selected) setActiveProject(selected);
            }}
            style={{
              backgroundColor: 'var(--bg-surface-hover)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
              padding: '6px 12px',
              borderRadius: '6px',
              fontFamily: 'var(--font-sans)',
              fontWeight: 500,
              fontSize: '0.9rem',
              outline: 'none',
              cursor: 'pointer'
            }}
          >
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <button
            onClick={() => setShowNewProjModal(true)}
            className="btn btn-secondary btn-sm"
            style={{ padding: '6px' }}
            title="Create New Project"
          >
            <Plus size={16} />
          </button>
        </div>

        {/* Polling / Refresh Control */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', borderLeft: '1px solid var(--border-color)', paddingLeft: '16px' }}>
          <button
            onClick={() => setIsPolling(!isPolling)}
            className={`btn btn-sm ${isPolling ? 'btn-primary' : 'btn-secondary'}`}
            style={{ fontSize: '0.75rem', padding: '6px 10px' }}
          >
            {isPolling ? 'Live Sync ON' : 'Live Sync OFF'}
          </button>
          
          <button
            onClick={onRefresh}
            className="btn btn-secondary btn-sm"
            style={{ padding: '6px' }}
            title="Force Refresh Data"
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {/* New Project Modal */}
      {showNewProjModal && (
        <div className="modal-overlay">
          <div className="modal-content animate-fade-in" style={{ maxWidth: '400px' }}>
            <h3 style={{ marginBottom: '16px', fontSize: '1.2rem', fontWeight: 700 }}>Create New Project</h3>
            <form onSubmit={handleCreateProjectSubmit}>
              <div className="form-group">
                <label className="form-label">Project Name</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Production Jobs"
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  required
                  autoFocus
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowNewProjModal(false)}
                  disabled={creating}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
}
