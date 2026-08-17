import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { 
  Layers, 
  Repeat, 
  Box, 
  BarChart2, 
  GitBranch, 
  Inbox, 
  Users, 
  Plus, 
  PanelLeftClose,
  PanelLeftOpen,
  CheckCircle2,
  User,
  Menu
} from 'lucide-react';
import { PlaneIssue, PlaneMember, PlaneModule, PlaneCycle } from '../data/planeData';

interface PlaneSidebarProps {
  issues: PlaneIssue[];
  members: PlaneMember[];
  modules: PlaneModule[];
  cycles: PlaneCycle[];
  activeView: 'list' | 'board' | 'modules' | 'cycles' | 'analytics' | 'members' | 'cicd';
  setActiveView: (view: 'list' | 'board' | 'modules' | 'cycles' | 'analytics' | 'members' | 'cicd') => void;
  onOpenNewIssue: () => void;
}

export default function PlaneSidebar({ issues, members, modules, cycles, activeView, setActiveView, onOpenNewIssue }: PlaneSidebarProps) {
  const activeCycles = cycles.filter(c => c.status === 'active').length;
  const location = useLocation();
  const isStaging = location.pathname === '/staging';

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    const stored = localStorage.getItem('plane_sidebar_collapsed');
    if (stored !== null) return stored === 'true';
    // Below the drawer breakpoint the sidebar overlays the content, so it must
    // start closed rather than covering the board on first load.
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;
  });

  const toggleCollapse = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('plane_sidebar_collapsed', String(next));
      return next;
    });
  };

  // Keyboard shortcut '[' or 'Ctrl+B' to toggle collapse
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.key === '[' || (e.ctrlKey && e.key === 'b')) && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) {
        e.preventDefault();
        toggleCollapse();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const totalIssues = issues.length;

  return (
    <>
      {/* On phones the panel slides fully off-canvas, taking its own collapse
          control with it — this floating button is the way back in. */}
      {isCollapsed && (
        <button
          type="button"
          className="sidebar-drawer-open"
          onClick={toggleCollapse}
          aria-label="Open navigation menu"
        >
          <Menu size={18} />
        </button>
      )}

      {!isCollapsed && (
        <div className="sidebar-drawer-backdrop" onClick={toggleCollapse} aria-hidden="true" />
      )}

    <aside className={`plane-sidebar ${isCollapsed ? 'collapsed' : ''}`}>
      {/* Workspace Header */}
      <div className="workspace-header">
        <div 
          className="workspace-badge" 
          onClick={isCollapsed ? toggleCollapse : undefined}
          title={isCollapsed ? 'Click to expand sidebar' : 'IntelX Engineering'}
        >
          <div className="workspace-avatar">IX</div>
          <div>
            <div className="workspace-name">IntelX Engineering</div>
            <div className="workspace-subtext" style={{ fontSize: '10.5px', color: 'var(--plane-text-muted)', lineHeight: 1 }}>Placement Portal</div>
          </div>
        </div>

        <div className="workspace-header-right">
          <button 
            className="sidebar-toggle-btn"
            type="button"
            onClick={toggleCollapse}
            title={isCollapsed ? 'Expand sidebar ([)' : 'Collapse sidebar ([)'}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!isCollapsed}
          >
            {isCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>
      </div>

      {/* Quick Action Button */}
      <button 
        className="sidebar-new-issue-btn" 
        onClick={onOpenNewIssue}
        title="Create New Issue (C)"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Plus size={14} color="var(--plane-accent-blue)" />
          <span className="new-issue-text">New Issue</span>
        </div>
        <span className="kbd-shortcut">C</span>
      </button>

      {/* Navigation Sections */}
      <nav className="sidebar-nav">
        <div className="nav-section-title">PROJECT VIEWS</div>

        <button 
          className={`sidebar-link ${!isStaging && (activeView === 'list' || activeView === 'board') ? 'active' : ''}`}
          onClick={() => {
            if (isStaging) window.location.href = '/';
            else if (activeView !== 'list' && activeView !== 'board') setActiveView('list');
          }}
          title="Issues (List & Board)"
        >
          <div className="sidebar-link-left">
            <Layers size={16} />
            <span className="sidebar-link-text">Issues</span>
          </div>
          <span className="sidebar-count-badge">{totalIssues}</span>
        </button>

        <button 
          className={`sidebar-link ${!isStaging && activeView === 'cycles' ? 'active' : ''}`}
          onClick={() => {
            if (isStaging) window.location.href = '/';
            setActiveView('cycles');
          }}
          title="Cycles (Sprints)"
        >
          <div className="sidebar-link-left">
            <Repeat size={16} />
            <span className="sidebar-link-text">Cycles (Sprints)</span>
          </div>
          <span className="sidebar-count-badge" style={{ color: 'var(--plane-accent-amber)' }}>{activeCycles} Active</span>
        </button>

        <button 
          className={`sidebar-link ${!isStaging && activeView === 'modules' ? 'active' : ''}`}
          onClick={() => {
            if (isStaging) window.location.href = '/';
            setActiveView('modules');
          }}
          title="Architecture Modules"
        >
          <div className="sidebar-link-left">
            <Box size={16} />
            <span className="sidebar-link-text">Modules ({modules.length} Layers)</span>
          </div>
          <span className="sidebar-count-badge">{modules.length}</span>
        </button>

        <button 
          className={`sidebar-link ${!isStaging && activeView === 'analytics' ? 'active' : ''}`}
          onClick={() => {
            if (isStaging) window.location.href = '/';
            setActiveView('analytics');
          }}
          title="Analytics & Progress"
        >
          <div className="sidebar-link-left">
            <BarChart2 size={16} />
            <span className="sidebar-link-text">Analytics & Scope</span>
          </div>
        </button>

        <div className="nav-section-title" style={{ marginTop: '8px' }}>QUALITY & PIPELINE</div>

        <button 
          className={`sidebar-link ${!isStaging && activeView === 'cicd' ? 'active' : ''}`}
          onClick={() => {
            if (isStaging) window.location.href = '/';
            setActiveView('cicd');
          }}
          title="CI/CD Workflows"
        >
          <div className="sidebar-link-left">
            <GitBranch size={16} />
            <span className="sidebar-link-text">CI/CD Workflows</span>
          </div>
          {/* Not wired to GitHub Actions yet — labelled as sample rather than
              showing a green "Passing" pill that reflects no real workflow. */}
          <span className="sidebar-count-badge" title="Sample data — not connected to GitHub Actions">Sample</span>
        </button>

        <Link 
          to="/staging"
          className={`sidebar-link ${isStaging ? 'active' : ''}`}
          title="Faculty Review Queue & Moodle XML"
        >
          <div className="sidebar-link-left">
            <Inbox size={16} />
            <span className="sidebar-link-text">Staging Review Queue</span>
          </div>
          <span className="sidebar-count-badge" style={{ color: 'var(--plane-accent-cyan)' }}>Faculty UI</span>
        </Link>

        <div className="nav-section-title" style={{ marginTop: '8px' }}>TEAM MEMBERS</div>

        <button 
          className={`sidebar-link ${!isStaging && activeView === 'members' ? 'active' : ''}`}
          onClick={() => {
            if (isStaging) window.location.href = '/';
            setActiveView('members');
          }}
          title="Team & Member Workload"
        >
          <div className="sidebar-link-left">
            <Users size={16} />
            <span className="sidebar-link-text">Team & Allocation</span>
          </div>
          <span className="sidebar-count-badge">{members.length}</span>
        </button>
      </nav>

      {/* Footer User Profile */}
      <div className="sidebar-footer">
        {/* Neutral placeholder: there is no auth layer yet, so no real identity
            to show. Replace with the signed-in user once auth lands. */}
        <button
          type="button"
          className="user-profile-summary"
          onClick={toggleCollapse}
          title={isCollapsed ? 'Click to expand sidebar' : 'No user signed in — authentication not configured'}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          style={{ cursor: 'pointer' }}
        >
          <div className="user-avatar" style={{ background: 'var(--plane-bg-hover)' }} aria-hidden="true">
            <User size={13} />
          </div>
          <div className="user-details">
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--plane-text-primary)' }}>Not signed in</div>
            <div style={{ fontSize: '10.5px', color: 'var(--plane-text-muted)' }}>Auth not configured</div>
          </div>
        </button>
      </div>
    </aside>
    </>
  );
}
