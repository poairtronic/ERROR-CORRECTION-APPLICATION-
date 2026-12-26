import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/apiClient';
import { toast } from 'react-hot-toast';
import { FiGitBranch, FiCheckCircle, FiAlertTriangle } from 'react-icons/fi';
import Dialog from '../components/ui/Dialog';
import { FLOW_LABELS } from '../utils/constants';

export default function WorkflowSettingsPage() {
  const queryClient = useQueryClient();
  const [pendingFlowType, setPendingFlowType] = useState(null);

  const { data: settings, isLoading } = useQuery({
    queryKey: ['app-settings'],
    queryFn: async () => (await api.get('/app-settings')).data,
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ['app-settings-audit'],
    queryFn: async () => (await api.get('/app-settings/audit-logs')).data || [],
  });

  const activeFlowType = settings?.activeFlowType || 'TYPE_1';

  const updateMutation = useMutation({
    mutationFn: async (nextFlowType) =>
      (await api.patch('/app-settings', { activeFlowType: nextFlowType })).data,
    onSuccess: (data) => {
      toast.success(`Active workflow switched to ${FLOW_LABELS[data.activeFlowType] || data.activeFlowType}`);
      setPendingFlowType(null);
      queryClient.invalidateQueries({ queryKey: ['app-settings'] });
      queryClient.invalidateQueries({ queryKey: ['app-settings-audit'] });
    },
    onError: (err) => {
      toast.error(err.response?.data?.message || 'Failed to update workflow setting');
    },
  });

  const requestSwitch = (nextFlow) => {
    if (nextFlow === activeFlowType) return;
    setPendingFlowType(nextFlow);
  };

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Workflow Settings</h1>
          <p>Choose which approval flow applies to newly created defect reports</p>
        </div>
      </div>

      <div className="page-content">
        <div className="card" style={{ marginBottom: 24 }}>
          <div className="card-title"><FiGitBranch /> Active Approval Flow</div>
          {isLoading ? (
            <div className="spinner" />
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
              <button
                type="button"
                onClick={() => requestSwitch('TYPE_1')}
                style={{
                  textAlign: 'left',
                  padding: 20,
                  borderRadius: 10,
                  border: activeFlowType === 'TYPE_1' ? '2px solid var(--primary)' : '1px solid var(--border)',
                  background: activeFlowType === 'TYPE_1' ? 'rgba(94,106,210,0.12)' : 'var(--bg)',
                  cursor: 'pointer',
                  color: 'var(--text)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 16 }}>Type 1 (Current Flow)</strong>
                  {activeFlowType === 'TYPE_1' && (
                    <span className="badge badge-approved"><FiCheckCircle style={{ marginRight: 4 }} /> Active</span>
                  )}
                </div>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  Inspector → Accounts → Senior Manager Review → General Manager Approval → Stores Issue.
                </p>
              </button>

              <button
                type="button"
                onClick={() => requestSwitch('TYPE_2')}
                style={{
                  textAlign: 'left',
                  padding: 20,
                  borderRadius: 10,
                  border: activeFlowType === 'TYPE_2' ? '2px solid #f472b6' : '1px solid var(--border)',
                  background: activeFlowType === 'TYPE_2' ? 'rgba(244,114,182,0.12)' : 'var(--bg)',
                  cursor: 'pointer',
                  color: 'var(--text)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 16 }}>Type 2 (Senior Approver Flow)</strong>
                  {activeFlowType === 'TYPE_2' && (
                    <span className="badge badge-senior-approver"><FiCheckCircle style={{ marginRight: 4 }} /> Active</span>
                  )}
                </div>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  Inspector → Accounts → Senior Approver (full edit & direct approval, no SM/GM step) → Stores Issue.
                </p>
              </button>
            </div>
          )}

          <div
            style={{
              marginTop: 16,
              padding: '12px 14px',
              borderRadius: 8,
              background: 'rgba(251, 191, 36, 0.08)',
              border: '1px solid rgba(251, 191, 36, 0.25)',
              fontSize: 13,
              color: 'var(--text)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <FiAlertTriangle style={{ color: '#fbbf24', flexShrink: 0 }} />
            <span>
              Changing this setting affects <strong>only newly created reports</strong>. All existing drafts and in-flight reports keep their original flow type permanently.
            </span>
          </div>
        </div>

        <div className="card">
          <div className="card-title">Change History</div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date & Time</th>
                  <th>Changed By</th>
                  <th>Previous Flow</th>
                  <th>New Flow</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4}>
                      <div className="empty-state"><p>No workflow setting changes recorded yet.</p></div>
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{new Date(log.changedAt).toLocaleString('en-IN')}</td>
                      <td>{log.changedBy?.name || log.changedBy?.email || log.changedByRole}</td>
                      <td>{FLOW_LABELS[log.oldValue] || log.oldValue || '—'}</td>
                      <td><strong>{FLOW_LABELS[log.newValue] || log.newValue}</strong></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Dialog
        open={Boolean(pendingFlowType)}
        onClose={() => !updateMutation.isPending && setPendingFlowType(null)}
        title="Confirm Workflow Switch"
        maxWidth="480px"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setPendingFlowType(null)}
              disabled={updateMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => updateMutation.mutate(pendingFlowType)}
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? 'Updating…' : `Switch to ${FLOW_LABELS[pendingFlowType] || pendingFlowType}`}
            </button>
          </div>
        }
      >
        <p style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
          Switch active workflow from <strong>{FLOW_LABELS[activeFlowType] || activeFlowType}</strong> to{' '}
          <strong>{FLOW_LABELS[pendingFlowType] || pendingFlowType}</strong>?
        </p>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6, marginTop: 12 }}>
          Only <strong>new reports</strong> created after this change will use{' '}
          <strong>{FLOW_LABELS[pendingFlowType] || pendingFlowType}</strong>. Existing reports and drafts will continue on their original flow without any change.
        </p>
      </Dialog>
    </>
  );
}
