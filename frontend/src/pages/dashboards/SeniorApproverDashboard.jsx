import { useQuery } from '@tanstack/react-query';
import api from '../../services/apiClient';
import { useAuth } from '../../contexts/AuthContext';
import { FiCheckCircle } from 'react-icons/fi';
import DashboardQueueTable from '../../components/dashboards/DashboardQueueTable';
import { formatCurrency, formatDate } from '../../utils/formatters';

export default function SeniorApproverDashboard() {
  const { user } = useAuth();

  const { data: reports = [], isLoading } = useQuery({
    queryKey: ['senior-approver-reports'],
    queryFn: async () => {
      const { data } = await api.get('/defect-reports');
      return data || [];
    },
  });

  const pendingApprovals = reports.filter(
    (r) => r.flowType === 'TYPE_2' && r.status === 'PENDING_SENIOR_APPROVAL',
  );
  const decidedType2 = reports.filter(
    (r) =>
      r.flowType === 'TYPE_2' &&
      ['APPROVED', 'REJECTED', 'COMPONENTS_ISSUED', 'REWORK_IN_PROGRESS', 'NEW_PRODUCTION', 'CLOSED'].includes(r.status),
  );

  const columns = [
    { label: 'Report ID', key: 'id' },
    { label: 'SC / PO Number', key: 'scOrPoNo', render: (r) => `${r.scNo || '—'} / ${r.poNo || '—'}` },
    { label: 'Component', key: 'componentName' },
    { label: 'Error Type', key: 'errorTypeName' },
    {
      label: 'Cost Estimate',
      key: 'costEstimate',
      render: (r) => (
        <span style={{ color: r.inspectionDetail?.costEstimate ? '#f87171' : 'inherit' }}>
          {r.inspectionDetail?.costEstimate ? formatCurrency(r.inspectionDetail.costEstimate) : '—'}
        </span>
      ),
    },
    {
      label: 'Date Raised',
      key: 'createdAt',
      style: { color: 'var(--text-muted)' },
      render: (r) => formatDate(r.createdAt),
    },
  ];

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Senior Approver Dashboard</h1>
          <p>Welcome back, {user?.username} · Type 2 Direct Approvals</p>
        </div>
      </div>

      <div className="page-content">
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-label">Pending Approvals</div>
            <div className="stat-value" style={{ color: '#f472b6' }}>{pendingApprovals.length}</div>
            <div className="stat-desc">Type 2 reports awaiting your decision</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Completed Type 2 Reports</div>
            <div className="stat-value" style={{ color: 'var(--primary-light)' }}>{decidedType2.length}</div>
            <div className="stat-desc">Approved, rejected, or issued</div>
          </div>
        </div>

        <div className="card">
          <div className="card-title"><FiCheckCircle /> Pending Senior Approval Queue</div>
          {isLoading ? (
            <div className="spinner" />
          ) : (
            <DashboardQueueTable
              data={pendingApprovals}
              columns={columns}
              emptyMessage="No Type 2 reports pending senior approval."
              actionLabel="Review & Decide"
            />
          )}
        </div>
      </div>
    </>
  );
}
