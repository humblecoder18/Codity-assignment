import { useState, useEffect, useCallback, useRef } from 'react';
import Login from './pages/Login';
import Sidebar from './components/Sidebar';
import Navbar from './components/Navbar';
import Dashboard from './pages/Dashboard';
import Queues from './pages/Queues';
import Workers from './pages/Workers';
import Jobs from './pages/Jobs';
import DLQ from './pages/DLQ';

export default function App() {
  // Auth State
  const [authToken, setAuthToken] = useState<string | null>(() => localStorage.getItem('authToken'));
  const [user, setUser] = useState<any>(() => {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  });

  // Workspace / Project State
  const [projects, setProjects] = useState<any[]>([]);
  const [activeProject, setActiveProject] = useState<any>(() => {
    const raw = localStorage.getItem('activeProject');
    return raw ? JSON.parse(raw) : null;
  });

  // UI Nav State
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedQueueIdFilter, setSelectedQueueIdFilter] = useState('');

  // Polling State
  const [isPolling, setIsPolling] = useState(true);

  // Data Metrics State
  const [metrics, setMetrics] = useState<any>(null);
  const [workers, setWorkers] = useState<any[]>([]);
  const [queues, setQueues] = useState<any[]>([]);

  // Ref to track latest state for async polling interval
  const pollingRef = useRef({ authToken, activeProject, isPolling });
  useEffect(() => {
    pollingRef.current = { authToken, activeProject, isPolling };
  }, [authToken, activeProject, isPolling]);

  const getBaseUrl = () => {
    return window.location.port === '5173' ? 'http://localhost:3000' : '';
  };

  // Auth Handlers
  const handleAuthSuccess = (token: string, userData: any, initialProject: any) => {
    localStorage.setItem('authToken', token);
    localStorage.setItem('user', JSON.stringify(userData));
    setAuthToken(token);
    setUser(userData);
    
    if (initialProject) {
      localStorage.setItem('activeProject', JSON.stringify(initialProject));
      setActiveProject(initialProject);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('authToken');
    localStorage.removeItem('user');
    localStorage.removeItem('activeProject');
    setAuthToken(null);
    setUser(null);
    setActiveProject(null);
    setProjects([]);
    setQueues([]);
    setWorkers([]);
    setMetrics(null);
    setActiveTab('dashboard');
  };

  // Data Fetching
  const refreshAllData = useCallback(async () => {
    const { authToken: token, activeProject: proj } = pollingRef.current;
    if (!token) return;

    try {
      const headers = { 'Authorization': `Bearer ${token}` };

      // 1. Fetch user projects list if empty
      const projRes = await fetch(`${getBaseUrl()}/api/projects`, { headers });
      const projData = await projRes.json();
      if (projRes.ok && projData.projects) {
        setProjects(projData.projects);
        
        // Auto-select first project if none is selected
        if (!proj && projData.projects.length > 0) {
          const firstProj = projData.projects[0];
          localStorage.setItem('activeProject', JSON.stringify(firstProj));
          setActiveProject(firstProj);
          return; // Wait for state to settle, trigger next tick
        }
      }

      if (!proj) return;

      // 2. Fetch queues list for active project
      const queuesRes = await fetch(`${getBaseUrl()}/api/queues/project/${proj.id}`, { headers });
      const queuesData = await queuesRes.json();
      if (queuesRes.ok && queuesData.queues) {
        setQueues(queuesData.queues);
        
        // Default selected queue filter if empty
        if (!selectedQueueIdFilter && queuesData.queues.length > 0) {
          setSelectedQueueIdFilter(queuesData.queues[0].id);
        }
      }

      // 3. Fetch system metrics
      const metricsRes = await fetch(`${getBaseUrl()}/api/monitor/metrics?projectId=${proj.id}`, { headers });
      const metricsData = await metricsRes.json();
      if (metricsRes.ok) {
        setMetrics(metricsData);
      }

      // 4. Fetch workers list
      const workersRes = await fetch(`${getBaseUrl()}/api/monitor/workers`, { headers });
      const workersData = await workersRes.json();
      if (workersRes.ok && workersData.workers) {
        setWorkers(workersData.workers);
      }

    } catch (e) {
      console.error('Error fetching dashboard updates:', e);
    }
  }, [selectedQueueIdFilter]);

  // Initial and reactive load
  useEffect(() => {
    if (authToken) {
      refreshAllData();
    }
  }, [authToken, activeProject?.id, refreshAllData]);

  // Polling loop
  useEffect(() => {
    let intervalId: any = null;

    if (authToken && isPolling) {
      intervalId = setInterval(() => {
        refreshAllData();
      }, 3000); // Poll every 3 seconds
    }

    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [authToken, isPolling, refreshAllData]);

  // Project Creation
  const handleCreateProject = async (projectName: string) => {
    if (!authToken) return;
    try {
      const res = await fetch(`${getBaseUrl()}/api/projects`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({ name: projectName })
      });
      const data = await res.json();
      if (res.ok && data.project) {
        setProjects(prev => [data.project, ...prev]);
        setActiveProject(data.project);
        localStorage.setItem('activeProject', JSON.stringify(data.project));
        refreshAllData();
      } else {
        alert(`Error: ${data.error}`);
      }
    } catch (e) {
      alert('Failed to connect to backend api');
    }
  };

  if (!authToken) {
    return <Login onAuthSuccess={handleAuthSuccess} />;
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <Dashboard
            metrics={metrics}
            queues={queues}
            activeProject={activeProject}
            authToken={authToken}
            onRefresh={refreshAllData}
          />
        );
      case 'queues':
        return (
          <Queues
            queues={queues}
            activeProject={activeProject}
            authToken={authToken}
            onRefresh={refreshAllData}
            setActiveTab={setActiveTab}
            setSelectedQueueIdFilter={setSelectedQueueIdFilter}
          />
        );
      case 'workers':
        return <Workers workers={workers} />;
      case 'jobs':
        return (
          <Jobs
            queues={queues}
            authToken={authToken}
            selectedQueueIdFilter={selectedQueueIdFilter}
            setSelectedQueueIdFilter={setSelectedQueueIdFilter}
          />
        );
      case 'dlq':
        return (
          <DLQ
            queues={queues}
            authToken={authToken}
            onRefresh={refreshAllData}
          />
        );
      default:
        return <div>Tab not found</div>;
    }
  };

  return (
    <div className="app-container">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        user={user}
        onLogout={handleLogout}
        dlqCount={metrics?.dlqCount ?? 0}
      />
      
      <div className="main-content">
        <Navbar
          activeTab={activeTab}
          projects={projects}
          activeProject={activeProject}
          setActiveProject={(p) => {
            setActiveProject(p);
            localStorage.setItem('activeProject', JSON.stringify(p));
          }}
          onCreateProject={handleCreateProject}
          isPolling={isPolling}
          setIsPolling={setIsPolling}
          onRefresh={refreshAllData}
        />
        
        <main className="content-body">
          {renderContent()}
        </main>
      </div>
    </div>
  );
}
