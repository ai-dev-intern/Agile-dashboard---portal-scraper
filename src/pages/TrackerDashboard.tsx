import React, { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_CYCLES,
  PlaneIssue,
  PlaneMember,
  PlaneModule,
  PlaneCycle,
  IssueState,
  IssuePriority
} from '../data/planeData';
import PlaneSidebar from '../components/PlaneSidebar';
import PlaneHeader from '../components/PlaneHeader';
import PlaneToolbar from '../components/PlaneToolbar';
import PlaneListView from '../components/PlaneListView';
import PlaneKanbanView from '../components/PlaneKanbanView';
import PlaneModulesView from '../components/PlaneModulesView';
import PlaneCyclesView from '../components/PlaneCyclesView';
import PlaneAnalyticsView from '../components/PlaneAnalyticsView';
import PlaneMembersView from '../components/PlaneMembersView';
import PlaneCICDView from '../components/PlaneCICDView';
import PlaneIssueModal from '../components/PlaneIssueModal';
import PlaneNewIssueModal from '../components/PlaneNewIssueModal';
import AddMemberModal from '../components/AddMemberModal';
import AddModuleModal from '../components/AddModuleModal';
import AddCycleModal from '../components/AddCycleModal';
import SyncBanner from '../components/SyncBanner';
import ToastStack, { type ToastMessage } from '../components/Toast';
import { api, describeFailure, type ApiResult } from '../services/api';
import { useBoardData, type BoardData } from '../hooks/useBoardData';

export default function TrackerDashboard() {
  const { data, setData, status, lastSyncedAt, syncError, sync, applyOptimistic } = useBoardData();
  const { issues, members, modules, cycles } = data;

  const [activeView, setActiveView] = useState<'list' | 'board' | 'modules' | 'cycles' | 'analytics' | 'members' | 'cicd'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAssignee, setSelectedAssignee] = useState('ALL');
  const [selectedPriority, setSelectedPriority] = useState('ALL');
  const [selectedModule, setSelectedModule] = useState('ALL');

  // Modals state
  const [selectedIssue, setSelectedIssue] = useState<PlaneIssue | null>(null);
  const [isNewIssueOpen, setIsNewIssueOpen] = useState(false);
  const [isAddMemberOpen, setIsAddMemberOpen] = useState(false);
  const [isAddModuleOpen, setIsAddModuleOpen] = useState(false);
  const [isAddCycleOpen, setIsAddCycleOpen] = useState(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const isAnyModalOpen =
    selectedIssue !== null || isNewIssueOpen || isAddMemberOpen || isAddModuleOpen || isAddCycleOpen;

  const pushToast = useCallback((kind: ToastMessage['kind'], text: string) => {
    setToasts(prev => [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, kind, text }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  /**
   * Runs an optimistic update, awaits the write, and rolls the UI back if the
   * server rejects it. Previously these calls were fire-and-forget, so a failed
   * write still rendered as saved and vanished on the next refresh.
   */
  const commit = useCallback(async <T,>(
    optimistic: (current: BoardData) => BoardData,
    write: () => Promise<ApiResult<T>>,
    failureLabel: string
  ): Promise<T | null> => {
    const rollback = applyOptimistic(optimistic);
    const result = await write();

    if (!result.ok) {
      rollback();
      pushToast('error', `${failureLabel}: ${describeFailure(result)}`);
      return null;
    }
    return result.data;
  }, [applyOptimistic, pushToast]);

  // Keyboard shortcut 'C' for new issue
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'c' && e.key !== 'C') return;
      if (isAnyModalOpen) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (target.isContentEditable) return;

      e.preventDefault();
      setIsNewIssueOpen(true);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAnyModalOpen]);

  // Filtered issues
  const filteredIssues = issues.filter(issue => {
    const query = searchQuery.toLowerCase();
    const matchesSearch = issue.title.toLowerCase().includes(query) ||
                          issue.key.toLowerCase().includes(query) ||
                          issue.description.toLowerCase().includes(query);
    const matchesAssignee = selectedAssignee === 'ALL' || issue.assigneeId === selectedAssignee;
    const matchesPriority = selectedPriority === 'ALL' || issue.priority === selectedPriority;
    const matchesModule = selectedModule === 'ALL' || issue.moduleId === selectedModule;
    return matchesSearch && matchesAssignee && matchesPriority && matchesModule;
  });

  // ------------------------------------------------------------ issue handlers

  const patchIssueLocally = (issueId: string, patch: Partial<PlaneIssue>) =>
    (current: BoardData): BoardData => ({
      ...current,
      issues: current.issues.map(i => i.id === issueId ? { ...i, ...patch } : i)
    });

  const handleUpdateState = async (issueId: string, newState: IssueState) => {
    const today = new Date().toISOString().split('T')[0];
    setSelectedIssue(prev => prev && prev.id === issueId ? { ...prev, state: newState } : prev);

    const saved = await commit(
      patchIssueLocally(issueId, { state: newState, updatedAt: today }),
      () => api.updateIssue(issueId, { state: newState }),
      'Could not update status'
    );

    if (!saved) {
      const original = issues.find(i => i.id === issueId);
      setSelectedIssue(prev => prev && prev.id === issueId && original ? { ...prev, state: original.state } : prev);
    }
  };

  const handleUpdatePriority = async (issueId: string, newPriority: IssuePriority) => {
    setSelectedIssue(prev => prev && prev.id === issueId ? { ...prev, priority: newPriority } : prev);

    const saved = await commit(
      patchIssueLocally(issueId, { priority: newPriority }),
      () => api.updateIssue(issueId, { priority: newPriority }),
      'Could not update priority'
    );

    if (!saved) {
      const original = issues.find(i => i.id === issueId);
      setSelectedIssue(prev => prev && prev.id === issueId && original ? { ...prev, priority: original.priority } : prev);
    }
  };

  const handleUpdateAssignee = async (issueId: string, newAssigneeId: string) => {
    setSelectedIssue(prev => prev && prev.id === issueId ? { ...prev, assigneeId: newAssigneeId } : prev);

    const saved = await commit(
      patchIssueLocally(issueId, { assigneeId: newAssigneeId }),
      () => api.updateIssue(issueId, { assigneeId: newAssigneeId }),
      'Could not update assignee'
    );

    if (!saved) {
      const original = issues.find(i => i.id === issueId);
      setSelectedIssue(prev => prev && prev.id === issueId && original ? { ...prev, assigneeId: original.assigneeId } : prev);
    }
  };

  const handleToggleCriteria = async (issueId: string, criteriaId: string) => {
    const issue = issues.find(i => i.id === issueId);
    if (!issue) return;

    const updated = issue.acceptanceCriteria.map(c =>
      c.id === criteriaId ? { ...c, completed: !c.completed } : c
    );
    setSelectedIssue(prev => prev && prev.id === issueId ? { ...prev, acceptanceCriteria: updated } : prev);

    const saved = await commit(
      patchIssueLocally(issueId, { acceptanceCriteria: updated }),
      () => api.updateIssue(issueId, { acceptanceCriteria: updated }),
      'Could not update checklist'
    );

    if (!saved) {
      setSelectedIssue(prev => prev && prev.id === issueId
        ? { ...prev, acceptanceCriteria: issue.acceptanceCriteria }
        : prev);
    }
  };

  const handleAddCriteria = async (issueId: string, text: string) => {
    const issue = issues.find(i => i.id === issueId);
    if (!issue) return;

    const updated = [...issue.acceptanceCriteria, { id: `c-${Date.now()}`, text, completed: false }];
    setSelectedIssue(prev => prev && prev.id === issueId ? { ...prev, acceptanceCriteria: updated } : prev);

    const saved = await commit(
      patchIssueLocally(issueId, { acceptanceCriteria: updated }),
      () => api.updateIssue(issueId, { acceptanceCriteria: updated }),
      'Could not add checklist item'
    );

    if (!saved) {
      setSelectedIssue(prev => prev && prev.id === issueId
        ? { ...prev, acceptanceCriteria: issue.acceptanceCriteria }
        : prev);
    }
  };

  /**
   * The server owns `sequenceId` and `key`. Minting them client-side produced
   * duplicates as soon as anything had been deleted, so the payload goes up
   * without them and the returned record is adopted verbatim.
   */
  const handleAddIssue = async (
    newIssueData: Omit<PlaneIssue, 'id' | 'sequenceId' | 'key' | 'createdAt' | 'updatedAt'>
  ) => {
    const result = await api.createIssue(newIssueData);

    if (!result.ok) {
      pushToast('error', `Could not create issue: ${describeFailure(result)}`);
      return;
    }

    setData(current => ({ ...current, issues: [result.data, ...current.issues] }));
    pushToast('success', `Created ${result.data.key}.`);
  };

  const handleDeleteIssue = async (issueId: string) => {
    const doomed = issues.find(i => i.id === issueId);
    setSelectedIssue(null);

    const ok = await commit(
      current => ({ ...current, issues: current.issues.filter(i => i.id !== issueId) }),
      () => api.deleteIssue(issueId),
      'Could not delete issue'
    );

    if (ok && doomed) pushToast('success', `Deleted ${doomed.key}.`);
  };

  // ----------------------------------------------------------- member handlers

  const handleAddMember = async (newMemberData: Omit<PlaneMember, 'id' | 'avatarText' | 'createdAt'>) => {
    const result = await api.createMember(newMemberData);
    if (!result.ok) {
      pushToast('error', `Could not add member: ${describeFailure(result)}`);
      return;
    }
    setData(current => ({ ...current, members: [...current.members, result.data] }));
    pushToast('success', `Added ${result.data.name}.`);
  };

  const handleDeleteMember = async (memberId: string) => {
    await commit(
      current => ({
        ...current,
        members: current.members.filter(m => m.id !== memberId),
        // Mirrors the server's onDelete: SetNull on the assignee relation.
        issues: current.issues.map(i => i.assigneeId === memberId ? { ...i, assigneeId: '' } : i)
      }),
      () => api.deleteMember(memberId),
      'Could not remove member'
    );
  };

  // ----------------------------------------------------------- module handlers

  const handleAddModule = async (newModuleData: Omit<PlaneModule, 'id' | 'createdAt'>) => {
    const result = await api.createModule(newModuleData);
    if (!result.ok) {
      pushToast('error', `Could not create module: ${describeFailure(result)}`);
      return;
    }
    setData(current => ({ ...current, modules: [...current.modules, result.data] }));
    pushToast('success', `Created module “${result.data.name}”.`);
  };

  /**
   * The server refuses (409) while issues still reference the module, rather
   * than silently cascading the delete through to them.
   */
  const handleDeleteModule = async (moduleId: string) => {
    const doomed = modules.find(m => m.id === moduleId);

    const ok = await commit(
      current => ({ ...current, modules: current.modules.filter(m => m.id !== moduleId) }),
      () => api.deleteModule(moduleId),
      'Could not delete module'
    );

    if (ok && doomed) pushToast('success', `Deleted module “${doomed.name}”.`);
  };

  // ------------------------------------------------------------ cycle handlers

  const handleAddCycle = async (newCycleData: Omit<PlaneCycle, 'id' | 'createdAt'>) => {
    const result = await api.createCycle(newCycleData);
    if (!result.ok) {
      pushToast('error', `Could not create cycle: ${describeFailure(result)}`);
      return;
    }
    setData(current => ({ ...current, cycles: [...current.cycles, result.data] }));
    pushToast('success', `Created cycle “${result.data.name}”.`);
  };

  // Export JSON
  const handleExportJSON = () => {
    const projectData = {
      workspace: 'IntelX Engineering',
      project: 'Placement Ingestion & CI/CD Platform',
      exportedAt: new Date().toISOString(),
      issues,
      members,
      modules,
      cycles
    };
    const blob = new Blob([JSON.stringify(projectData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `plane_intelx_project_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const getViewTitle = () => {
    switch (activeView) {
      case 'list': return `Issues (${issues.length})`;
      case 'board': return 'Sprint Board';
      case 'modules': return `Modules (${modules.length})`;
      case 'cycles': return `Cycles (${cycles.length})`;
      case 'analytics': return 'Project Scope & Analytics';
      case 'members': return `Team Members (${members.length})`;
      case 'cicd': return 'CI/CD Quality Gate Workflows';
      default: return 'Issues';
    }
  };

  return (
    <div className="plane-app">
      <PlaneSidebar
        issues={issues}
        members={members}
        modules={modules}
        cycles={cycles}
        activeView={activeView}
        setActiveView={setActiveView}
        onOpenNewIssue={() => setIsNewIssueOpen(true)}
      />

      <div className="plane-main">
        <PlaneHeader
          currentViewTitle={getViewTitle()}
          onExportJSON={handleExportJSON}
        />

        <SyncBanner
          status={status}
          lastSyncedAt={lastSyncedAt}
          syncError={syncError}
          onRetry={() => void sync()}
        />

        <PlaneToolbar
          activeView={activeView}
          setActiveView={setActiveView}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          selectedAssignee={selectedAssignee}
          setSelectedAssignee={setSelectedAssignee}
          selectedPriority={selectedPriority}
          setSelectedPriority={setSelectedPriority}
          selectedModule={selectedModule}
          setSelectedModule={setSelectedModule}
          onOpenNewIssue={() => setIsNewIssueOpen(true)}
          members={members}
          modules={modules}
        />

        {activeView === 'list' && (
          <PlaneListView
            issues={filteredIssues}
            modules={modules}
            members={members}
            onIssueClick={issue => setSelectedIssue(issue)}
            onUpdateState={handleUpdateState}
            onOpenNewIssue={() => setIsNewIssueOpen(true)}
          />
        )}

        {activeView === 'board' && (
          <PlaneKanbanView
            issues={filteredIssues}
            modules={modules}
            members={members}
            onIssueClick={issue => setSelectedIssue(issue)}
            onUpdateState={handleUpdateState}
          />
        )}

        {activeView === 'modules' && (
          <PlaneModulesView
            modules={modules}
            issues={issues}
            members={members}
            onSelectModuleFilter={(modId) => {
              setSelectedModule(modId);
              setActiveView('list');
            }}
            onOpenAddModule={() => setIsAddModuleOpen(true)}
            onDeleteModule={handleDeleteModule}
          />
        )}

        {activeView === 'cycles' && (
          <PlaneCyclesView
            cycles={cycles}
            issues={issues}
            members={members}
            onOpenAddCycle={() => setIsAddCycleOpen(true)}
          />
        )}

        {activeView === 'analytics' && (
          <PlaneAnalyticsView
            issues={issues}
            modules={modules}
            members={members}
            cycle={cycles[0] || DEFAULT_CYCLES[0]}
          />
        )}

        {activeView === 'members' && (
          <PlaneMembersView
            members={members}
            issues={issues}
            onSelectMemberFilter={(memberId) => {
              setSelectedAssignee(memberId);
              setActiveView('list');
            }}
            onOpenAddMember={() => setIsAddMemberOpen(true)}
            onDeleteMember={handleDeleteMember}
          />
        )}

        {activeView === 'cicd' && <PlaneCICDView />}
      </div>

      {/* Modals */}
      {selectedIssue && (
        <PlaneIssueModal
          issue={selectedIssue}
          modules={modules}
          members={members}
          onClose={() => setSelectedIssue(null)}
          onUpdateState={handleUpdateState}
          onUpdatePriority={handleUpdatePriority}
          onUpdateAssignee={handleUpdateAssignee}
          onToggleCriteria={handleToggleCriteria}
          onAddCriteria={handleAddCriteria}
          onDeleteIssue={handleDeleteIssue}
        />
      )}

      {isNewIssueOpen && (
        <PlaneNewIssueModal
          modules={modules}
          members={members}
          cycles={cycles}
          onClose={() => setIsNewIssueOpen(false)}
          onAddIssue={handleAddIssue}
        />
      )}

      {isAddMemberOpen && (
        <AddMemberModal
          onClose={() => setIsAddMemberOpen(false)}
          onAddMember={handleAddMember}
        />
      )}

      {isAddModuleOpen && (
        <AddModuleModal
          members={members}
          onClose={() => setIsAddModuleOpen(false)}
          onAddModule={handleAddModule}
        />
      )}

      {isAddCycleOpen && (
        <AddCycleModal
          onClose={() => setIsAddCycleOpen(false)}
          onAddCycle={handleAddCycle}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
