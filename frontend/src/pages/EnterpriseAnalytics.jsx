import { useState, useMemo, useCallback, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../services/apiClient';
import { FiActivity, FiDollarSign, FiClock, FiAlertTriangle, FiRefreshCw, FiCalendar, FiDownload, FiGrid, FiUsers, FiLayers } from 'react-icons/fi';
import EnterpriseKpiCard from '../components/analytics/EnterpriseKpiCard';
import TrendChartWidget from '../components/analytics/TrendChartWidget';
import ReportStatusWidget from '../components/analytics/ReportStatusWidget';
import WorkflowAnalyticsWidget from '../components/analytics/WorkflowAnalyticsWidget';
import IntelligenceGridWidget from '../components/analytics/IntelligenceGridWidget';
import IntegratedAuditLog from '../components/analytics/IntegratedAuditLog';
import InsightsListWidget from '../components/analytics/InsightsListWidget';
import { MonthlyAnalysisView, ResponsibilityBreakdownView, DefectPatternsView } from '../components/analytics/DetailedAnalyticsSection';
import ExportCenterModal from '../components/export/ExportCenterModal';
import { exportToExcel } from '../services/excelExportService';
import { exportToPDF } from '../services/pdfExportService';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { STATUS_COLORS, STATUS_LABELS } from '../utils/constants';

export default function EnterpriseAnalytics() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const historyTableRef = useRef(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedComponent, setSelectedComponent] = useState('');
  const [selectedErrorType, setSelectedErrorType] = useState('');
  const [selectedVendor, setSelectedVendor] = useState('');
  const [selectedOperator, setSelectedOperator] = useState('');
  const [selectedParty, setSelectedParty] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedStage, setSelectedStage] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const { data: kpis, isLoading: kpisLoading } = useQuery({ queryKey: ['analytics', 'kpis'], queryFn: async () => (await api.get('/analytics/kpis')).data, staleTime: 30000 });
  const { data: trends, isLoading: trendsLoading } = useQuery({ queryKey: ['analytics', 'trends'], queryFn: async () => (await api.get('/analytics/trends')).data, staleTime: 30000 });
  const { data: insights } = useQuery({ queryKey: ['analytics', 'insights'], queryFn: async () => (await api.get('/analytics/insights')).data, staleTime: 30000 });
  const { data: slaData } = useQuery({ queryKey: ['analytics', 'sla'], queryFn: async () => (await api.get('/analytics/sla')).data, staleTime: 30000 });
  const { data: vendorData } = useQuery({ queryKey: ['analytics', 'vendor'], queryFn: async () => (await api.get('/analytics/vendor-intelligence')).data, staleTime: 30000 });
  const { data: operatorData } = useQuery({ queryKey: ['analytics', 'operator'], queryFn: async () => (await api.get('/analytics/operator-intelligence')).data, staleTime: 30000 });
  const { data: materialData } = useQuery({ queryKey: ['analytics', 'material'], queryFn: async () => (await api.get('/analytics/material-intelligence')).data, staleTime: 30000 });
  const { data: detailedData, isFetching: detailedFetching, isError: detailedError, refetch: refetchDetailed } = useQuery({
    queryKey: ['analytics', 'detailed-breakdown', startDate || 'all', endDate || 'all'],
    queryFn: async () => {
      const params = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      return (await api.get('/analytics/detailed-breakdown', { params })).data;
    },
    staleTime: 30000,
  });

  const { data: reports = [] } = useQuery({ queryKey: ['analytics', 'reports-list'], queryFn: async () => (await api.get('/defect-reports')).data || [], staleTime: 30000 });
  const { data: components = [] } = useQuery({ queryKey: ['components'], queryFn: async () => (await api.get('/master-data/components')).data || [], staleTime: 60000 });
  const { data: errorTypes = [] } = useQuery({ queryKey: ['error-types'], queryFn: async () => (await api.get('/master-data/error-types')).data || [], staleTime: 60000 });
  const { data: vendors = [] } = useQuery({ queryKey: ['vendors'], queryFn: async () => (await api.get('/master-data/vendors')).data || [], staleTime: 60000 });
  const { data: operators = [] } = useQuery({ queryKey: ['operators'], queryFn: async () => (await api.get('/master-data/operators')).data || [], staleTime: 60000 });

  const toIsoDate = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const applyDatePreset = useCallback((preset) => {
    const now = new Date();
    setSelectedMonth('');
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'this_month') {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(toIsoDate(first));
      setEndDate(toIsoDate(now));
    } else if (preset === 'last_30') {
      const past = new Date(now);
      past.setDate(now.getDate() - 29);
      setStartDate(toIsoDate(past));
      setEndDate(toIsoDate(now));
    } else if (preset === 'last_90') {
      const past = new Date(now);
      past.setDate(now.getDate() - 89);
      setStartDate(toIsoDate(past));
      setEndDate(toIsoDate(now));
    } else if (preset === 'this_year') {
      const first = new Date(now.getFullYear(), 0, 1);
      setStartDate(toIsoDate(first));
      setEndDate(toIsoDate(now));
    }
  }, []);

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  };

  const isLoading = kpisLoading || trendsLoading;
  const formatCurrency = (val) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val || 0);

  const uniqueStages = useMemo(() => {
    return Array.from(new Set(reports.map(r => r.rejectionFailedStage || r.inspectionDetail?.rejectionFailedStage || r.stageOfFailure).filter(Boolean)));
  }, [reports]);

  const filteredReports = useMemo(() => {
    return reports.filter(report => {
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const reportNum = (report.reportNumber || '').toLowerCase();
        const compName = (report.componentName || '').toLowerCase();
        const errType = (report.errorTypeName || report.inspectionDetail?.errorType || '').toLowerCase();
        const desc = (report.defectDescription || '').toLowerCase();
        const stage = (report.rejectionFailedStage || report.inspectionDetail?.rejectionFailedStage || report.stageOfFailure || '').toLowerCase();
        const resp = (report.inspectionDetail?.responsibleId || '').toLowerCase();
        if (!reportNum.includes(q) && !compName.includes(q) && !errType.includes(q) && !desc.includes(q) && !stage.includes(q) && !resp.includes(q)) {
          return false;
        }
      }
      if (selectedComponent && report.componentName !== selectedComponent) {
        return false;
      }
      if (selectedErrorType) {
        const errType = report.errorTypeName || report.inspectionDetail?.errorType;
        if (errType !== selectedErrorType) return false;
      }
      if (selectedVendor) {
        const isVendor = report.inspectionDetail?.responsibleParty === 'VENDOR';
        if (!isVendor) return false;
        const respId = report.inspectionDetail?.responsibleId || '';
        const vendorObj = vendors.find(v => v.id === respId || v.name?.trim().toLowerCase() === String(respId).trim().toLowerCase());
        const vendorName = vendorObj ? vendorObj.name.trim() : respId;
        if (vendorName.toLowerCase() !== selectedVendor.trim().toLowerCase() && respId.toLowerCase() !== selectedVendor.trim().toLowerCase()) {
          return false;
        }
      }
      if (selectedOperator) {
        const isOperator = report.inspectionDetail?.responsibleParty === 'OPERATOR';
        if (!isOperator) return false;
        const respId = report.inspectionDetail?.responsibleId || '';
        const operatorObj = operators.find(o => o.id === respId || o.name?.trim().toLowerCase() === String(respId).trim().toLowerCase());
        const operatorName = operatorObj ? operatorObj.name.trim() : respId;
        if (operatorName.toLowerCase() !== selectedOperator.trim().toLowerCase() && respId.toLowerCase() !== selectedOperator.trim().toLowerCase()) {
          return false;
        }
      }
      if (selectedParty) {
        const party = report.inspectionDetail?.responsibleParty || 'UNASSIGNED';
        if (selectedParty === 'OTHERS') {
          if (['VENDOR', 'OPERATOR', 'MATERIAL'].includes(party)) return false;
        } else if (party !== selectedParty) {
          return false;
        }
      }
      if (selectedMonth) {
        const d = new Date(report.createdAt);
        const ym = Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        if (ym !== selectedMonth) return false;
      }
      if (selectedStage) {
        const stage = report.rejectionFailedStage || report.inspectionDetail?.rejectionFailedStage || report.stageOfFailure;
        if (stage !== selectedStage) return false;
      }
      if (startDate) {
        const repDateStr = report.createdAt ? new Date(report.createdAt).toISOString().slice(0, 10) : '';
        if (!repDateStr || repDateStr < startDate) return false;
      }
      if (endDate) {
        const repDateStr = report.createdAt ? new Date(report.createdAt).toISOString().slice(0, 10) : '';
        if (!repDateStr || repDateStr > endDate) return false;
      }
      return true;
    });
  }, [reports, searchQuery, selectedComponent, selectedErrorType, selectedVendor, selectedOperator, selectedParty, selectedMonth, selectedStage, startDate, endDate, vendors, operators]);

  const hasDateFilter = Boolean(startDate || endDate);

  // Derive date-filtered KPIs, trends, and entity intelligence so ALL Overview widgets match the active date range
  const dateFilteredReports = useMemo(() => {
    if (!hasDateFilter) return reports;
    return reports.filter((r) => {
      const repDateStr = r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '';
      if (!repDateStr) return false;
      if (startDate && repDateStr < startDate) return false;
      if (endDate && repDateStr > endDate) return false;
      return true;
    });
  }, [reports, hasDateFilter, startDate, endDate]);

  const activeKpis = useMemo(() => {
    if (!hasDateFilter) return kpis;
    let totalReports = 0;
    let closedReports = 0;
    let rejectedReports = 0;
    let approvedReports = 0;
    let pendingInspect = 0;
    let pendingAccounts = 0;
    let pendingSm = 0;
    let pendingSeniorApproval = 0;
    let pendingGm = 0;
    let pendingStore = 0;
    let totalCost = 0;
    let totalLoss = 0;
    let vendorCases = 0;

    for (const r of dateFilteredReports) {
      totalReports += 1;
      const isClosed = Boolean(r.componentsIssued || r.status === 'CLOSED');
      if (isClosed) closedReports += 1;
      if (r.status === 'REJECTED') rejectedReports += 1;
      if (r.status === 'APPROVED') approvedReports += 1;
      if (r.status === 'PENDING_INSPECTION' || r.status === 'INSPECTOR_DRAFT') pendingInspect += 1;
      else if (r.status === 'PENDING_ACCOUNTS_REVIEW' || r.status === 'ACCOUNTS_DRAFT') pendingAccounts += 1;
      else if (r.status === 'PENDING_SM_REVIEW') pendingSm += 1;
      else if (r.status === 'PENDING_SENIOR_APPROVAL') pendingSeniorApproval += 1;
      else if (r.status === 'PENDING_GM_APPROVAL') pendingGm += 1;
      else if (r.status === 'APPROVED' && !r.componentsIssued) pendingStore += 1;

      totalCost += Number(r.inspectionDetail?.costEstimate) || 0;
      totalLoss += Number(r.inspectionDetail?.lossAmount) || 0;
      if (r.inspectionDetail?.responsibleParty === 'VENDOR') vendorCases += 1;
    }

    return {
      totalReports,
      openReports: Math.max(0, totalReports - closedReports - rejectedReports),
      closedReports,
      rejectedReports,
      approvedReports,
      pendingInspect,
      pendingAccounts,
      pendingSm,
      pendingSeniorApproval,
      pendingGm,
      pendingStore,
      totalCost,
      totalLoss,
      vendorCases,
    };
  }, [hasDateFilter, kpis, dateFilteredReports]);

  const activeTrends = useMemo(() => {
    if (!hasDateFilter) return trends;
    const monthCounts = new Map();
    const dayCounts = new Map();
    for (const r of dateFilteredReports) {
      if (!r.createdAt) continue;
      const iso = new Date(r.createdAt).toISOString();
      const month = iso.slice(0, 7);
      const day = iso.slice(0, 10);
      monthCounts.set(month, (monthCounts.get(month) || 0) + 1);
      dayCounts.set(day, (dayCounts.get(day) || 0) + 1);
    }
    return {
      monthly: Array.from(monthCounts.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([month, count]) => ({ month, count })),
      daily: Array.from(dayCounts.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([day, count]) => ({ day, count })),
    };
  }, [hasDateFilter, trends, dateFilteredReports]);

  const activeVendorData = useMemo(() => {
    if (!hasDateFilter) return vendorData;
    return (detailedData?.entityBreakdown || []).filter((e) => e.party === 'VENDOR').map((e) => ({ vendor: e.name, defects: e.defects, cost: e.totalCost }));
  }, [hasDateFilter, vendorData, detailedData]);

  const activeOperatorData = useMemo(() => {
    if (!hasDateFilter) return operatorData;
    return (detailedData?.entityBreakdown || []).filter((e) => e.party === 'OPERATOR').map((e) => ({ operator: e.name, defects: e.defects, cost: e.totalCost }));
  }, [hasDateFilter, operatorData, detailedData]);

  const activeMaterialData = useMemo(() => {
    if (!hasDateFilter) return materialData;
    return (detailedData?.entityBreakdown || []).filter((e) => e.party === 'MATERIAL').map((e) => ({ material: e.name, defects: e.defects, cost: e.totalCost }));
  }, [hasDateFilter, materialData, detailedData]);

  const activeDatePreset = useMemo(() => {
    if (!startDate && !endDate) return 'all';
    const now = new Date();
    const today = toIsoDate(now);
    if (endDate !== today) return 'custom';
    const thisMonthStart = toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1));
    if (startDate === thisMonthStart) return 'this_month';
    const last30 = new Date(now);
    last30.setDate(now.getDate() - 29);
    if (startDate === toIsoDate(last30)) return 'last_30';
    const last90 = new Date(now);
    last90.setDate(now.getDate() - 89);
    if (startDate === toIsoDate(last90)) return 'last_90';
    const thisYearStart = toIsoDate(new Date(now.getFullYear(), 0, 1));
    if (startDate === thisYearStart) return 'this_year';
    return 'custom';
  }, [startDate, endDate]);

  const tableFilters = useMemo(() => ({
    search: searchQuery,
    month: selectedMonth,
    responsibleParty: selectedParty,
    component: selectedComponent,
    vendor: selectedVendor,
    operator: selectedOperator,
    errorType: selectedErrorType,
    stage: selectedStage,
    startDate,
    endDate,
  }), [searchQuery, selectedMonth, selectedParty, selectedComponent, selectedVendor, selectedOperator, selectedErrorType, selectedStage, startDate, endDate]);

  const scrollToHistory = useCallback(() => {
    setTimeout(() => {
      historyTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }, []);

  const handleFilterMonth = useCallback((ym) => {
    setSelectedMonth(ym);
    setStartDate('');
    setEndDate('');
    scrollToHistory();
  }, [scrollToHistory]);

  const handleFilterParty = useCallback((party, name) => {
    setSelectedParty(party);
    if (party === 'VENDOR') {
      setSelectedVendor(name || '');
      setSelectedOperator('');
      setSearchQuery('');
    } else if (party === 'OPERATOR') {
      setSelectedOperator(name || '');
      setSelectedVendor('');
      setSearchQuery('');
    } else {
      setSelectedVendor('');
      setSelectedOperator('');
      setSearchQuery(name && name !== 'Unassigned' ? name : '');
    }
    scrollToHistory();
  }, [scrollToHistory]);

  const handleTableExport = useCallback(({ format }) => {
    setExportModalOpen(false);
    setTimeout(() => {
      if (format === 'excel') {
        exportToExcel(filteredReports, tableFilters, user, { vendors, operators });
      } else if (format === 'pdf') {
        exportToPDF(filteredReports, tableFilters, user, { vendors, operators });
      }
    }, 200);
  }, [filteredReports, tableFilters, user, vendors, operators]);

  return (
    <>
      <div className="topbar" style={{ backgroundColor: 'rgba(13, 15, 18, 0.9)', borderBottom: '1px solid rgba(255,255,255,0.05)', backdropFilter: 'blur(16px)' }}>
        <div>
          <h1 style={{ fontSize: '20px', fontWeight: 'bold', letterSpacing: '-0.5px', color: 'rgba(255,255,255,0.9)' }}>Enterprise Analytics</h1>
          <p style={{ fontSize: '12px', color: 'var(--primary-light)', fontWeight: 500, letterSpacing: '0.5px', marginTop: '4px', textTransform: 'uppercase' }}>Manufacturing Intelligence Center</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 12px', borderRadius: '99px', backgroundColor: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', fontSize: '12px', color: '#9ca3af', fontWeight: 500 }}>
            <FiCalendar /> Live Data Feed
          </div>
          <div style={{ height: '24px', width: '1px', backgroundColor: 'rgba(255,255,255,0.1)', margin: '0 4px' }}></div>
          <button className="btn btn-ghost" style={{ padding: '8px' }} onClick={handleRefresh} title="Refresh Data">
            <FiRefreshCw size={16} />
          </button>
        </div>
      </div>

      <div className="page-content custom-scrollbar" id="analytics-dashboard-content" style={{ backgroundColor: '#0d0f12', paddingBottom: '48px' }}>
        {isLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '60vh', gap: '16px' }}>
            <div className="spinner" style={{ borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)', width: '40px', height: '40px' }}></div>
            <p style={{ fontSize: '14px', color: '#6b7280', fontWeight: 500 }}>Aggregating Enterprise Data...</p>
          </div>
        ) : (
          <div className="dashboard-grid">
            {/* Global Date Range Selector Bar */}
            <div className="col-span-12 glass-card" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'flex', alignItems: 'center', gap: '6px', marginRight: '4px' }}>
                  <FiCalendar size={13} color="#60a5fa" /> Date Range
                </span>
                {[
                  { id: 'all', label: 'All Time' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'last_30', label: 'Last 30 Days' },
                  { id: 'last_90', label: 'Last 3 Months' },
                  { id: 'this_year', label: 'This Year' },
                ].map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyDatePreset(preset.id)}
                    style={{
                      padding: '5px 10px',
                      fontSize: '11px',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: `1px solid ${activeDatePreset === preset.id ? '#3b82f6' : 'rgba(255,255,255,0.1)'}`,
                      backgroundColor: activeDatePreset === preset.id ? 'rgba(59,130,246,0.2)' : 'rgba(255,255,255,0.04)',
                      color: activeDatePreset === preset.id ? '#93c5fd' : '#d1d5db',
                      cursor: 'pointer',
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <label style={{ fontSize: '11px', color: '#9ca3af' }}>From</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => { setSelectedMonth(''); setStartDate(e.target.value); }}
                    style={{ background: 'rgba(0,0,0,0.28)', border: '1px solid rgba(255,255,255,0.12)', color: '#fff', padding: '5px 10px', borderRadius: '6px', fontSize: '12px', outline: 'none', colorScheme: 'dark' }}
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <label style={{ fontSize: '11px', color: '#9ca3af' }}>To</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => { setSelectedMonth(''); setEndDate(e.target.value); }}
                    style={{ background: 'rgba(0,0,0,0.28)', border: '1px solid rgba(255,255,255,0.12)', color: '#fff', padding: '5px 10px', borderRadius: '6px', fontSize: '12px', outline: 'none', colorScheme: 'dark' }}
                  />
                </div>
                {(startDate || endDate) && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => applyDatePreset('all')}
                    style={{ fontSize: '11px', color: 'var(--primary-light)', padding: '5px 8px' }}
                  >
                    Clear
                  </button>
                )}
                {detailedFetching && (
                  <span style={{ fontSize: '11px', color: '#60a5fa', fontWeight: 500 }}>Updating...</span>
                )}
              </div>
            </div>

            {/* Section Navigation Tabs */}
            <div className="col-span-12" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '4px', padding: '6px', borderRadius: '12px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
              {[
                { id: 'overview', label: 'Executive Overview', icon: FiGrid },
                { id: 'monthly', label: 'Month-Wise Analysis', icon: FiCalendar },
                { id: 'responsibility', label: 'Vendor / Operator & Others', icon: FiUsers },
                { id: 'patterns', label: 'Defect Patterns', icon: FiLayers },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 16px',
                      borderRadius: '8px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '13px',
                      fontWeight: 600,
                      transition: 'all 0.2s ease',
                      backgroundColor: isActive ? 'var(--primary)' : 'transparent',
                      color: isActive ? '#ffffff' : '#9ca3af',
                    }}
                  >
                    <Icon size={14} /> {tab.label}
                  </button>
                );
              })}
            </div>

            {activeTab === 'overview' && (
              <>
                {/* Top KPI Row */}
                <div className="col-span-12" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '24px', marginBottom: '8px' }}>
                  <EnterpriseKpiCard
                    title="Total Defects" value={activeKpis?.totalReports} desc={`${activeKpis?.openReports} Open / ${activeKpis?.closedReports} Closed`}
                    icon={FiActivity} color="#3b82f6" delay={0} onClick={() => navigate('/reports')}
                  />
                  <EnterpriseKpiCard
                    title="Financial Impact" value={formatCurrency(activeKpis?.totalCost)} desc={`Rework Loss: ${formatCurrency(activeKpis?.totalLoss)}`}
                    icon={FiDollarSign} color="#f43f5e" delay={100}
                  />
                  <EnterpriseKpiCard
                    title="SLA Compliance" value={slaData?.averageResolutionDays} suffix="Days" desc="Average Resolution Time"
                    icon={FiClock} color="#10b981" trend={parseFloat(slaData?.averageResolutionDays) > 5 ? 'down' : 'up'} trendValue={parseFloat(slaData?.averageResolutionDays) > 5 ? 'Warning' : 'Good'} delay={200}
                  />
                  <EnterpriseKpiCard
                    title="Vendor Attributed" value={activeKpis?.vendorCases} desc="Cases caused by external vendors"
                    icon={FiAlertTriangle} color="#8b5cf6" delay={300}
                  />
                </div>

                {/* Main Charts Row */}
                <div className="col-span-8" style={{ height: '360px' }}>
                  <TrendChartWidget title="Defect Volume Trend" data={activeTrends} color="#3b82f6" delay={400} />
                </div>

                <div className="col-span-4" style={{ height: '360px' }}>
                  <ReportStatusWidget kpis={activeKpis} delay={400} />
                </div>

                {/* Intelligence Row */}
                <div className="col-span-4" style={{ height: '380px' }}>
                  <WorkflowAnalyticsWidget kpis={activeKpis} delay={500} />
                </div>

                <div className="col-span-4" style={{ height: '380px' }}>
                  <IntelligenceGridWidget vendorData={activeVendorData} operatorData={activeOperatorData} materialData={activeMaterialData} delay={600} />
                </div>

                <div className="col-span-4" style={{ height: '380px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
                  <div className="glass-card animate-slide-up" style={{ animationDelay: '700ms', padding: 0, flex: 1, overflow: 'hidden' }}>
                    <InsightsListWidget insights={insights || []} />
                  </div>
                </div>

                {/* Bottom Row: Audit */}
                <div className="col-span-12">
                  <IntegratedAuditLog delay={800} />
                </div>
              </>
            )}

            {activeTab !== 'overview' && detailedError && (
              <div className="col-span-12 glass-card" style={{ padding: '20px', border: '1px solid rgba(244,63,94,0.35)', backgroundColor: 'rgba(244,63,94,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                <span style={{ fontSize: '13px', color: '#fda4af' }}>
                  Could not load detailed analytics for the selected date range. Please retry.
                </span>
                <button className="btn btn-sm" onClick={() => refetchDetailed()} style={{ backgroundColor: 'rgba(244,63,94,0.2)', color: '#fff', border: '1px solid rgba(244,63,94,0.4)' }}>
                  Retry
                </button>
              </div>
            )}

            {activeTab === 'monthly' && (
              <div className="col-span-12">
                {detailedFetching && !detailedData ? (
                  <div className="glass-card" style={{ padding: '48px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                    <div className="spinner" style={{ width: '32px', height: '32px', borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }} />
                    <span style={{ fontSize: '13px', color: '#9ca3af' }}>Loading month-wise breakdown...</span>
                  </div>
                ) : (
                  <MonthlyAnalysisView
                    detailed={detailedData}
                    reports={reports}
                    vendors={vendors}
                    operators={operators}
                    onNavigateReport={(id) => navigate(`/reports/${id}`)}
                    onFilterMonth={handleFilterMonth}
                  />
                )}
              </div>
            )}

            {activeTab === 'responsibility' && (
              <div className="col-span-12">
                {detailedFetching && !detailedData ? (
                  <div className="glass-card" style={{ padding: '48px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                    <div className="spinner" style={{ width: '32px', height: '32px', borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }} />
                    <span style={{ fontSize: '13px', color: '#9ca3af' }}>Loading vendor / operator breakdown...</span>
                  </div>
                ) : (
                  <ResponsibilityBreakdownView
                    detailed={detailedData}
                    onFilterParty={handleFilterParty}
                  />
                )}
              </div>
            )}

            {activeTab === 'patterns' && (
              <div className="col-span-12">
                {detailedFetching && !detailedData ? (
                  <div className="glass-card" style={{ padding: '48px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                    <div className="spinner" style={{ width: '32px', height: '32px', borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }} />
                    <span style={{ fontSize: '13px', color: '#9ca3af' }}>Loading defect patterns...</span>
                  </div>
                ) : (
                  <DefectPatternsView detailed={detailedData} />
                )}
              </div>
            )}

            {/* Bottom Row: Filtered Reports History Table */}
            <div ref={historyTableRef} className="col-span-12 glass-card animate-slide-up" style={{ animationDelay: '900ms', padding: '24px', marginTop: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '16px' }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'rgba(255,255,255,0.9)' }}>Defect History & Filters</h3>
                  <p style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>Showing {filteredReports.length} of {reports.length} reports — export directly to aligned PDF or Excel</p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button className="btn btn-primary" onClick={() => setExportModalOpen(true)} style={{ height: 34, display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px', fontSize: 12 }}>
                    <FiDownload size={13} /> Export
                  </button>
                  {(selectedComponent || selectedErrorType || selectedVendor || selectedOperator || selectedParty || selectedMonth || selectedStage || startDate || endDate || searchQuery) && (
                    <button className="btn btn-ghost btn-sm" onClick={() => {
                      setSelectedComponent('');
                      setSelectedErrorType('');
                      setSelectedVendor('');
                      setSelectedOperator('');
                      setSelectedParty('');
                      setSelectedMonth('');
                      setSelectedStage('');
                      setStartDate('');
                      setEndDate('');
                      setSearchQuery('');
                    }} style={{ fontSize: '12px', color: 'var(--primary-light)' }}>
                      Reset Filters
                    </button>
                  )}
                </div>
              </div>

              {/* 5 Dropdown Filters Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '24px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Search</label>
                  <input
                    type="text"
                    placeholder="Search by ID, component, desc..."
                    style={{
                      background: 'rgba(0,0,0,0.2)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      color: 'white',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      outline: 'none',
                      fontSize: '13px'
                    }}
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Component</label>
                  <select
                    style={{ background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: '8px 12px', borderRadius: '8px', outline: 'none', fontSize: '13px' }}
                    value={selectedComponent}
                    onChange={e => setSelectedComponent(e.target.value)}
                  >
                    <option value="" style={{ background: '#111827' }}>All Components</option>
                    {components.map(c => <option key={c.id} value={c.name} style={{ background: '#111827' }}>{c.name}</option>)}
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Error Type</label>
                  <select
                    style={{ background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: '8px 12px', borderRadius: '8px', outline: 'none', fontSize: '13px' }}
                    value={selectedErrorType}
                    onChange={e => setSelectedErrorType(e.target.value)}
                  >
                    <option value="" style={{ background: '#111827' }}>All Error Types</option>
                    {errorTypes.map(et => <option key={et.id} value={et.name} style={{ background: '#111827' }}>{et.name}</option>)}
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Vendor</label>
                  <select
                    style={{ background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: '8px 12px', borderRadius: '8px', outline: 'none', fontSize: '13px' }}
                    value={selectedVendor}
                    onChange={e => setSelectedVendor(e.target.value)}
                  >
                    <option value="" style={{ background: '#111827' }}>All Vendors</option>
                    {vendors.map(v => <option key={v.id} value={v.name} style={{ background: '#111827' }}>{v.name}</option>)}
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Operator</label>
                  <select
                    style={{ background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: '8px 12px', borderRadius: '8px', outline: 'none', fontSize: '13px' }}
                    value={selectedOperator}
                    onChange={e => setSelectedOperator(e.target.value)}
                  >
                    <option value="" style={{ background: '#111827' }}>All Operators</option>
                    {operators.map(o => <option key={o.id} value={o.name} style={{ background: '#111827' }}>{o.name}</option>)}
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Responsible Party</label>
                  <select
                    style={{ background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: '8px 12px', borderRadius: '8px', outline: 'none', fontSize: '13px' }}
                    value={selectedParty}
                    onChange={e => setSelectedParty(e.target.value)}
                  >
                    <option value="" style={{ background: '#111827' }}>All Parties</option>
                    <option value="VENDOR" style={{ background: '#111827' }}>Vendor</option>
                    <option value="OPERATOR" style={{ background: '#111827' }}>Operator</option>
                    <option value="MATERIAL" style={{ background: '#111827' }}>Material</option>
                    <option value="INLINE_QUALITY" style={{ background: '#111827' }}>Inline Quality</option>
                    <option value="VENDOR_QUALITY" style={{ background: '#111827' }}>Vendor Quality</option>
                    <option value="DESIGN_TEAM" style={{ background: '#111827' }}>Design Team</option>
                    <option value="CUSTOMER" style={{ background: '#111827' }}>Customer</option>
                    <option value="MACHINE" style={{ background: '#111827' }}>Machine</option>
                    <option value="OTHERS" style={{ background: '#111827' }}>Others</option>
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Month</label>
                  <input
                    type="month"
                    style={{
                      background: 'rgba(0,0,0,0.2)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      color: 'white',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      outline: 'none',
                      fontSize: '13px',
                      colorScheme: 'dark'
                    }}
                    value={selectedMonth}
                    onChange={e => setSelectedMonth(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Stage of Failure</label>
                  <select
                    style={{ background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: '8px 12px', borderRadius: '8px', outline: 'none', fontSize: '13px' }}
                    value={selectedStage}
                    onChange={e => setSelectedStage(e.target.value)}
                  >
                    <option value="" style={{ background: '#111827' }}>All Stages</option>
                    {uniqueStages.map(st => <option key={st} value={st} style={{ background: '#111827' }}>{st}</option>)}
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Start Date</label>
                  <input
                    type="date"
                    style={{
                      background: 'rgba(0,0,0,0.2)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      color: 'white',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      outline: 'none',
                      fontSize: '13px',
                      colorScheme: 'dark'
                    }}
                    value={startDate}
                    onChange={e => setStartDate(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>End Date</label>
                  <input
                    type="date"
                    style={{
                      background: 'rgba(0,0,0,0.2)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      color: 'white',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      outline: 'none',
                      fontSize: '13px',
                      colorScheme: 'dark'
                    }}
                    value={endDate}
                    onChange={e => setEndDate(e.target.value)}
                  />
                </div>
              </div>

              {/* Table */}
              <div style={{ overflowX: 'auto' }}>
                <table className="table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', color: '#d1d5db' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', textAlign: 'left' }}>
                      <th style={{ padding: '12px 8px', fontWeight: 600, color: '#9ca3af' }}>Report No</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600, color: '#9ca3af' }}>SC / PO Number</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600, color: '#9ca3af' }}>Component</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600, color: '#9ca3af' }}>Error Type</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600, color: '#9ca3af' }}>Responsible Party</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600, color: '#9ca3af' }}>Stage of Failure</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600, color: '#9ca3af' }}>Status</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600, color: '#9ca3af', textAlign: 'right' }}>Total Cost</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600, color: '#9ca3af', textAlign: 'right' }}>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReports.length > 0 ? (
                      filteredReports.map(r => {
                        let respName = '—';
                        if (r.inspectionDetail?.responsibleParty) {
                          const id = r.inspectionDetail.responsibleId;
                          if (r.inspectionDetail.responsibleParty === 'OPERATOR') {
                            respName = operators.find(o => o.id === id)?.name || id || 'Operator';
                          } else if (r.inspectionDetail.responsibleParty === 'CUSTOMER') {
                            respName = id || 'Customer';
                          } else if (r.inspectionDetail.responsibleParty === 'MATERIAL') {
                            respName = id || 'Material';
                          } else if (r.inspectionDetail.responsibleParty === 'INLINE_QUALITY') {
                            respName = id || 'Inline Quality';
                          } else if (r.inspectionDetail.responsibleParty === 'VENDOR_QUALITY') {
                            respName = id || 'Vendor Quality';
                          } else if (r.inspectionDetail.responsibleParty === 'DESIGN_TEAM') {
                            respName = id || 'Design Team';
                          } else {
                            respName = vendors.find(v => v.id === id)?.name || id || 'Vendor';
                          }
                        }

                        return (
                          <tr
                            key={r.id}
                            style={{ borderBottom: '1px solid rgba(255,255,255,0.02)', cursor: 'pointer', transition: 'background 0.2s' }}
                            onClick={() => navigate(`/reports/${r.id}`)}
                            onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.02)'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                          >
                            <td style={{ padding: '12px 8px', color: 'var(--primary-light)', fontWeight: 600 }}>{r.reportNumber}</td>
                            <td style={{ padding: '12px 8px' }}>{`${r.scNo || '—'} / ${r.poNo || '—'}`}</td>
                            <td style={{ padding: '12px 8px' }}>{r.componentName || '—'}</td>
                            <td style={{ padding: '12px 8px' }}>{r.errorTypeName || r.inspectionDetail?.errorType || '—'}</td>
                            <td style={{ padding: '12px 8px' }}>{respName}</td>
                            <td style={{ padding: '12px 8px' }}>{r.rejectionFailedStage || r.inspectionDetail?.rejectionFailedStage || r.stageOfFailure || '—'}</td>
                            <td style={{ padding: '12px 8px' }}>
                              <span className={`badge badge-${STATUS_COLORS[r.status] || 'draft'}`} style={{ fontSize: '10px', padding: '2px 8px' }}>
                                {STATUS_LABELS[r.status] || r.status}
                              </span>
                            </td>
                            <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 600 }}>
                              {formatCurrency(r.inspectionDetail?.costEstimate || 0)}
                            </td>
                            <td style={{ padding: '12px 8px', textAlign: 'right', color: '#6b7280', fontSize: '12px' }}>
                              {new Date(r.createdAt).toLocaleDateString('en-IN')}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={9} style={{ padding: '40px 0', textAlign: 'center', color: '#6b7280' }}>
                          No reports match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}
      </div>

      <ExportCenterModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        onExport={handleTableExport}
        reportCount={filteredReports.length}
      />

    </>
  );
}
