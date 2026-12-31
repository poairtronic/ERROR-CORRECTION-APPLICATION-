import { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  FiCalendar,
  FiUsers,
  FiLayers,
  FiChevronDown,
  FiChevronUp,
  FiExternalLink,
  FiSearch,
  FiFilter,
  FiBarChart2,
} from 'react-icons/fi';
import { STATUS_COLORS, STATUS_LABELS } from '../../utils/constants';

const PARTY_META = {
  VENDOR: { label: 'Vendor', color: '#8b5cf6' },
  OPERATOR: { label: 'Operator', color: '#3b82f6' },
  MATERIAL: { label: 'Material', color: '#f59e0b' },
  INLINE_QUALITY: { label: 'Inline Quality', color: '#10b981' },
  VENDOR_QUALITY: { label: 'Vendor Quality', color: '#06b6d4' },
  DESIGN_TEAM: { label: 'Design Team', color: '#ec4899' },
  CUSTOMER: { label: 'Customer', color: '#f97316' },
  MACHINE: { label: 'Machine', color: '#ef4444' },
  PROCESS: { label: 'Process', color: '#14b8a6' },
  UNASSIGNED: { label: 'Unassigned', color: '#6b7280' },
};

const formatInr = (val) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(val || 0);

const formatMonthLabel = (ym) => {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || 'Unknown';
  const [y, m] = ym.split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
};

const getReportMonthKey = (createdAt) => {
  if (!createdAt) return '';
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const ChartTooltip = ({ active, payload, label, isCurrency = false }) => {
  if (!active || !payload || !payload.length) return null;
  return (
    <div
      style={{
        backgroundColor: 'rgba(17, 20, 26, 0.96)',
        border: '1px solid rgba(255,255,255,0.12)',
        borderRadius: '8px',
        padding: '10px 14px',
        boxShadow: '0 10px 25px rgba(0,0,0,0.5)',
        backdropFilter: 'blur(10px)',
      }}
    >
      <p style={{ color: '#e5e7eb', fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>{label}</p>
      {payload.map((entry, idx) => (
        <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', fontSize: '12px', marginTop: '3px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#9ca3af' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: entry.color }} />
            {entry.name}
          </span>
          <span style={{ color: '#ffffff', fontWeight: 600 }}>
            {isCurrency ? formatInr(entry.value) : entry.value}
          </span>
        </div>
      ))}
    </div>
  );
};

export function MonthlyAnalysisView({ detailed, reports = [], vendors = [], operators = [], onNavigateReport, onFilterMonth }) {
  const [chartMetric, setChartMetric] = useState('count');
  const [expandedMonth, setExpandedMonth] = useState(null);

  const monthlyData = useMemo(() => {
    const rows = Array.isArray(detailed?.monthlyBreakdown) ? detailed.monthlyBreakdown : [];
    return [...rows].sort((a, b) => a.month.localeCompare(b.month)).map((m) => ({
      ...m,
      label: formatMonthLabel(m.month),
    }));
  }, [detailed]);

  const monthlyTableRows = useMemo(() => {
    const rows = Array.isArray(detailed?.monthlyBreakdown) ? detailed.monthlyBreakdown : [];
    return [...rows].sort((a, b) => b.month.localeCompare(a.month));
  }, [detailed]);

  const resolvePartyName = (r) => {
    const party = r.inspectionDetail?.responsibleParty;
    const id = r.inspectionDetail?.responsibleId;
    if (!party) return '—';
    if (party === 'VENDOR') return vendors.find((v) => v.id === id)?.name || id || 'Vendor';
    if (party === 'OPERATOR') return operators.find((o) => o.id === id)?.name || id || 'Operator';
    return id || PARTY_META[party]?.label || party;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Stacked Monthly Chart */}
      <div className="glass-card animate-slide-up" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h3 style={{ fontSize: '15px', fontWeight: 600, color: '#e5e7eb', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FiCalendar style={{ color: '#3b82f6' }} /> Month-Wise Defects by Responsible Party
            </h3>
            <p style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
              Compare monthly defect volume and financial impact across Vendors, Operators, Material, and Others
            </p>
          </div>
          <div style={{ display: 'flex', gap: '4px', backgroundColor: 'rgba(255,255,255,0.05)', padding: '3px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.08)' }}>
            <button
              onClick={() => setChartMetric('count')}
              style={{
                padding: '5px 12px',
                fontSize: '12px',
                fontWeight: 600,
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: chartMetric === 'count' ? '#3b82f6' : 'transparent',
                color: chartMetric === 'count' ? '#fff' : '#9ca3af',
              }}
            >
              Defect Count
            </button>
            <button
              onClick={() => setChartMetric('cost')}
              style={{
                padding: '5px 12px',
                fontSize: '12px',
                fontWeight: 600,
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: chartMetric === 'cost' ? '#f43f5e' : 'transparent',
                color: chartMetric === 'cost' ? '#fff' : '#9ca3af',
              }}
            >
              Cost Impact (₹)
            </button>
          </div>
        </div>

        <div style={{ height: '320px', width: '100%' }}>
          {monthlyData.length === 0 ? (
            <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6b7280', fontSize: '13px' }}>
              No monthly analytics data available yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {chartMetric === 'count' ? (
                <BarChart data={monthlyData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="label" stroke="#6b7280" tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis stroke="#6b7280" tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(255, 255, 255, 0.06)' }} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
                  <Bar dataKey="VENDOR" name="Vendor" stackId="a" fill="#8b5cf6" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="OPERATOR" name="Operator" stackId="a" fill="#3b82f6" />
                  <Bar dataKey="MATERIAL" name="Material" stackId="a" fill="#f59e0b" />
                  <Bar dataKey="others" name="Others (Quality/Design/etc.)" stackId="a" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              ) : (
                <BarChart data={monthlyData} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="label" stroke="#6b7280" tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis stroke="#6b7280" tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                  <Tooltip content={<ChartTooltip isCurrency />} cursor={{ fill: 'rgba(255, 255, 255, 0.06)' }} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
                  <Bar dataKey="totalCost" name="Total Cost" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="totalLoss" name="Rework Loss" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Month-Wise Interactive Table with Report Drill-Down */}
      <div className="glass-card animate-slide-up" style={{ padding: '24px' }}>
        <div style={{ marginBottom: '16px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: 600, color: '#e5e7eb' }}>Month-Wise Summary & Drill-Down Reports</h3>
          <p style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
            Click any month row to inspect all defect reports raised during that month
          </p>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', color: '#d1d5db' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', textAlign: 'left' }}>
                <th style={{ padding: '12px 8px', color: '#9ca3af', fontWeight: 600 }}>Month</th>
                <th style={{ padding: '12px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Total</th>
                <th style={{ padding: '12px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Open</th>
                <th style={{ padding: '12px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Closed</th>
                <th style={{ padding: '12px 8px', color: '#a78bfa', fontWeight: 600, textAlign: 'right' }}>Vendor</th>
                <th style={{ padding: '12px 8px', color: '#60a5fa', fontWeight: 600, textAlign: 'right' }}>Operator</th>
                <th style={{ padding: '12px 8px', color: '#fbbf24', fontWeight: 600, textAlign: 'right' }}>Material</th>
                <th style={{ padding: '12px 8px', color: '#34d399', fontWeight: 600, textAlign: 'right' }}>Others</th>
                <th style={{ padding: '12px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Total Cost</th>
                <th style={{ padding: '12px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Avg Cost</th>
                <th style={{ padding: '12px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {monthlyTableRows.length === 0 ? (
                <tr>
                  <td colSpan={11} style={{ padding: '32px', textAlign: 'center', color: '#6b7280' }}>No monthly records found.</td>
                </tr>
              ) : (
                monthlyTableRows.map((m) => {
                  const isExpanded = expandedMonth === m.month;
                  const monthReports = isExpanded
                    ? reports.filter((r) => getReportMonthKey(r.createdAt) === m.month)
                    : [];

                  return (
                    <>
                      <tr
                        key={m.month}
                        onClick={() => setExpandedMonth(isExpanded ? null : m.month)}
                        style={{
                          borderBottom: '1px solid rgba(255,255,255,0.04)',
                          cursor: 'pointer',
                          backgroundColor: isExpanded ? 'rgba(59, 130, 246, 0.08)' : 'transparent',
                          transition: 'background 0.2s',
                        }}
                      >
                        <td style={{ padding: '12px 8px', fontWeight: 600, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {isExpanded ? <FiChevronUp size={14} color="#60a5fa" /> : <FiChevronDown size={14} color="#6b7280" />}
                          {formatMonthLabel(m.month)}
                        </td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 700, color: '#fff' }}>{m.total}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', color: '#60a5fa' }}>{m.open}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', color: '#34d399' }}>{m.closed}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 600, color: '#a78bfa' }}>{m.VENDOR || 0}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 600, color: '#60a5fa' }}>{m.OPERATOR || 0}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 600, color: '#fbbf24' }}>{m.MATERIAL || 0}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 600, color: '#34d399' }}>{m.others || 0}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 600, color: '#f43f5e' }}>{formatInr(m.totalCost)}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', color: '#9ca3af' }}>{formatInr(m.avgCost)}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <button
                            className="btn btn-ghost btn-sm"
                            style={{ fontSize: '11px', color: 'var(--primary-light)', padding: '4px 8px' }}
                            onClick={() => onFilterMonth && onFilterMonth(m.month)}
                          >
                            <FiFilter size={11} style={{ marginRight: '4px' }} /> Filter Table
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr key={`${m.month}-details`}>
                          <td colSpan={11} style={{ padding: '0', backgroundColor: 'rgba(0,0,0,0.25)' }}>
                            <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(59,130,246,0.2)' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                                <span style={{ fontSize: '12px', fontWeight: 600, color: '#93c5fd', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                  Reports in {formatMonthLabel(m.month)} ({monthReports.length})
                                </span>
                                <span style={{ fontSize: '11px', color: '#6b7280' }}>
                                  Inline Quality: {m.INLINE_QUALITY || 0} · Design Team: {m.DESIGN_TEAM || 0} · Vendor Quality: {m.VENDOR_QUALITY || 0} · Customer: {m.CUSTOMER || 0} · Machine: {m.MACHINE || 0} · Unassigned: {m.UNASSIGNED || 0}
                                </span>
                              </div>
                              {monthReports.length === 0 ? (
                                <p style={{ fontSize: '12px', color: '#6b7280' }}>No matching reports loaded for this month.</p>
                              ) : (
                                <div style={{ overflowX: 'auto' }}>
                                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                    <thead>
                                      <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)', textAlign: 'left', color: '#6b7280' }}>
                                        <th style={{ padding: '6px 8px' }}>Report No</th>
                                        <th style={{ padding: '6px 8px' }}>Component</th>
                                        <th style={{ padding: '6px 8px' }}>Error Type</th>
                                        <th style={{ padding: '6px 8px' }}>Party</th>
                                        <th style={{ padding: '6px 8px' }}>Responsible Name</th>
                                        <th style={{ padding: '6px 8px' }}>Stage</th>
                                        <th style={{ padding: '6px 8px' }}>Status</th>
                                        <th style={{ padding: '6px 8px', textAlign: 'right' }}>Cost</th>
                                        <th style={{ padding: '6px 8px', textAlign: 'right' }}>Date</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {monthReports.map((r) => (
                                        <tr
                                          key={r.id}
                                          onClick={() => onNavigateReport && onNavigateReport(r.id)}
                                          style={{ borderBottom: '1px solid rgba(255,255,255,0.03)', cursor: 'pointer' }}
                                          onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; }}
                                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                                        >
                                          <td style={{ padding: '8px', color: 'var(--primary-light)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            {r.reportNumber} <FiExternalLink size={10} />
                                          </td>
                                          <td style={{ padding: '8px' }}>{r.componentName || '—'}</td>
                                          <td style={{ padding: '8px' }}>{r.errorTypeName || r.inspectionDetail?.errorType || '—'}</td>
                                          <td style={{ padding: '8px' }}>{PARTY_META[r.inspectionDetail?.responsibleParty]?.label || 'Unassigned'}</td>
                                          <td style={{ padding: '8px' }}>{resolvePartyName(r)}</td>
                                          <td style={{ padding: '8px' }}>{r.rejectionFailedStage || r.inspectionDetail?.rejectionFailedStage || r.stageOfFailure || '—'}</td>
                                          <td style={{ padding: '8px' }}>
                                            <span className={`badge badge-${STATUS_COLORS[r.status] || 'draft'}`} style={{ fontSize: '10px', padding: '2px 6px' }}>
                                              {STATUS_LABELS[r.status] || r.status}
                                            </span>
                                          </td>
                                          <td style={{ padding: '8px', textAlign: 'right', fontWeight: 600 }}>{formatInr(r.inspectionDetail?.costEstimate || 0)}</td>
                                          <td style={{ padding: '8px', textAlign: 'right', color: '#9ca3af' }}>{new Date(r.createdAt).toLocaleDateString('en-IN')}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function ResponsibilityBreakdownView({ detailed, onFilterParty }) {
  const [partyFilter, setPartyFilter] = useState('ALL');
  const [entitySearch, setEntitySearch] = useState('');
  const [sortBy, setSortBy] = useState('defects');

  const responsibilityData = useMemo(() => {
    const rows = Array.isArray(detailed?.responsibilityBreakdown) ? detailed.responsibilityBreakdown : [];
    return rows.map((r) => ({
      ...r,
      label: PARTY_META[r.party]?.label || r.party,
      color: PARTY_META[r.party]?.color || '#6b7280',
    }));
  }, [detailed]);

  const bucketStats = useMemo(() => {
    const find = (p) => responsibilityData.find((r) => r.party === p) || { count: 0, totalCost: 0, percentage: 0 };
    const vendor = find('VENDOR');
    const operator = find('OPERATOR');
    const material = find('MATERIAL');
    const othersRows = responsibilityData.filter((r) => !['VENDOR', 'OPERATOR', 'MATERIAL'].includes(r.party));
    const others = {
      count: othersRows.reduce((s, r) => s + r.count, 0),
      totalCost: othersRows.reduce((s, r) => s + r.totalCost, 0),
      percentage: Number(othersRows.reduce((s, r) => s + r.percentage, 0).toFixed(1)),
    };
    return { vendor, operator, material, others };
  }, [responsibilityData]);

  const totalDefectsAll = useMemo(() => responsibilityData.reduce((s, r) => s + r.count, 0), [responsibilityData]);

  const filteredEntities = useMemo(() => {
    const all = Array.isArray(detailed?.entityBreakdown) ? detailed.entityBreakdown : [];
    return all
      .filter((e) => {
        if (partyFilter === 'OTHERS') {
          if (['VENDOR', 'OPERATOR', 'MATERIAL'].includes(e.party)) return false;
        } else if (partyFilter !== 'ALL' && e.party !== partyFilter) {
          return false;
        }
        if (entitySearch) {
          const q = entitySearch.toLowerCase();
          if (!(e.name || '').toLowerCase().includes(q) && !(PARTY_META[e.party]?.label || e.party).toLowerCase().includes(q)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'cost') return (b.totalCost || 0) - (a.totalCost || 0);
        if (sortBy === 'avgCost') return (b.avgCost || 0) - (a.avgCost || 0);
        return (b.defects || 0) - (a.defects || 0);
      });
  }, [detailed, partyFilter, entitySearch, sortBy]);

  const summaryCards = [
    { key: 'VENDOR', title: 'Vendor Defects', stats: bucketStats.vendor, color: '#8b5cf6' },
    { key: 'OPERATOR', title: 'Operator Defects', stats: bucketStats.operator, color: '#3b82f6' },
    { key: 'MATERIAL', title: 'Material Defects', stats: bucketStats.material, color: '#f59e0b' },
    { key: 'OTHERS', title: 'Others (Quality / Design / etc.)', stats: bucketStats.others, color: '#10b981' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Top 4 Category Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        {summaryCards.map((c) => (
          <div
            key={c.key}
            className="glass-card animate-slide-up"
            onClick={() => setPartyFilter(c.key)}
            style={{
              padding: '20px',
              cursor: 'pointer',
              borderLeft: `3px solid ${c.color}`,
              backgroundColor: partyFilter === c.key ? `${c.color}18` : undefined,
            }}
          >
            <p style={{ fontSize: '11px', fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{c.title}</p>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: '8px' }}>
              <span style={{ fontSize: '28px', fontWeight: 700, color: '#fff' }}>{c.stats.count}</span>
              <span style={{ fontSize: '13px', fontWeight: 600, color: c.color }}>{c.stats.percentage}% share</span>
            </div>
            <p style={{ fontSize: '12px', color: '#9ca3af', marginTop: '8px', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              Cost Impact: <strong style={{ color: '#e5e7eb' }}>{formatInr(c.stats.totalCost)}</strong>
            </p>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '24px' }}>
        <div className="glass-card" style={{ padding: '24px', height: '360px', display: 'flex', flexDirection: 'column' }}>
          <h3 style={{ fontSize: '14px', fontWeight: 600, color: '#e5e7eb', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FiUsers style={{ color: '#8b5cf6' }} /> Defect Share by Responsible Party
          </h3>
          <div style={{ flex: 1, minHeight: 0 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={responsibilityData} dataKey="count" nameKey="label" cx="50%" cy="46%" innerRadius={52} outerRadius={84} paddingAngle={2} stroke="rgba(13,15,18,0.8)" strokeWidth={2}>
                  {responsibilityData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-card" style={{ padding: '24px', height: '360px', display: 'flex', flexDirection: 'column' }}>
          <h3 style={{ fontSize: '14px', fontWeight: 600, color: '#e5e7eb', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FiBarChart2 style={{ color: '#f43f5e' }} /> Financial Cost by Responsible Party
          </h3>
          <div style={{ flex: 1, minHeight: 0 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={responsibilityData} layout="vertical" margin={{ top: 4, right: 20, left: 20, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                <XAxis type="number" stroke="#6b7280" tick={{ fill: '#9ca3af', fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="label" stroke="#6b7280" tick={{ fill: '#d1d5db', fontSize: 11 }} width={95} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip isCurrency />} cursor={{ fill: 'rgba(255, 255, 255, 0.06)' }} />
                <Bar dataKey="totalCost" name="Total Cost" radius={[0, 4, 4, 0]}>
                  {responsibilityData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Detailed Entity Table */}
      <div className="glass-card" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <div>
            <h3 style={{ fontSize: '15px', fontWeight: 600, color: '#e5e7eb' }}>Detailed Attribution Leaderboard (Vendors, Operators, Materials & Others)</h3>
            <p style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
              Showing {filteredEntities.length} entities ranked by {sortBy === 'cost' ? 'total cost' : sortBy === 'avgCost' ? 'average cost' : 'defect count'}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <FiSearch style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#6b7280' }} size={13} />
              <input
                type="text"
                placeholder="Search vendor / operator..."
                value={entitySearch}
                onChange={(e) => setEntitySearch(e.target.value)}
                style={{
                  background: 'rgba(0,0,0,0.25)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  color: '#fff',
                  padding: '6px 10px 6px 30px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  outline: 'none',
                }}
              />
            </div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '6px 10px', borderRadius: '8px', fontSize: '12px', outline: 'none' }}
            >
              <option value="defects" style={{ background: '#111827' }}>Sort: Most Defects</option>
              <option value="cost" style={{ background: '#111827' }}>Sort: Highest Cost</option>
              <option value="avgCost" style={{ background: '#111827' }}>Sort: Highest Avg Cost</option>
            </select>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
          {[
            { id: 'ALL', label: 'All Parties' },
            { id: 'VENDOR', label: 'Vendors' },
            { id: 'OPERATOR', label: 'Operators' },
            { id: 'MATERIAL', label: 'Materials' },
            { id: 'INLINE_QUALITY', label: 'Inline Quality' },
            { id: 'DESIGN_TEAM', label: 'Design Team' },
            { id: 'OTHERS', label: 'All Others' },
          ].map((pill) => (
            <button
              key={pill.id}
              onClick={() => setPartyFilter(pill.id)}
              style={{
                padding: '5px 12px',
                fontSize: '12px',
                fontWeight: 500,
                borderRadius: '99px',
                border: `1px solid ${partyFilter === pill.id ? '#3b82f6' : 'rgba(255,255,255,0.1)'}`,
                backgroundColor: partyFilter === pill.id ? 'rgba(59,130,246,0.2)' : 'rgba(255,255,255,0.03)',
                color: partyFilter === pill.id ? '#93c5fd' : '#9ca3af',
                cursor: 'pointer',
              }}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', color: '#d1d5db' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', textAlign: 'left' }}>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600 }}>#</th>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600 }}>Entity Name</th>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600 }}>Category</th>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Defects</th>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Share</th>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Open</th>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Closed</th>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Total Cost</th>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'right' }}>Avg Cost</th>
                <th style={{ padding: '10px 8px', color: '#9ca3af', fontWeight: 600, textAlign: 'center' }}>Filter</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntities.length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ padding: '32px', textAlign: 'center', color: '#6b7280' }}>No matching entities found.</td>
                </tr>
              ) : (
                filteredEntities.map((item, idx) => {
                  const meta = PARTY_META[item.party] || { label: item.party, color: '#6b7280' };
                  const share = totalDefectsAll > 0 ? ((item.defects / totalDefectsAll) * 100).toFixed(1) : '0.0';
                  return (
                    <tr key={`${item.party}-${item.name}-${idx}`} style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                      <td style={{ padding: '10px 8px', color: '#6b7280' }}>{idx + 1}</td>
                      <td style={{ padding: '10px 8px', fontWeight: 600, color: '#fff' }}>{item.name}</td>
                      <td style={{ padding: '10px 8px' }}>
                        <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '99px', backgroundColor: `${meta.color}22`, color: meta.color }}>
                          {meta.label}
                        </span>
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 700, color: '#fff' }}>{item.defects}</td>
                      <td style={{ padding: '10px 8px', textAlign: 'right', color: '#9ca3af' }}>{share}%</td>
                      <td style={{ padding: '10px 8px', textAlign: 'right', color: '#60a5fa' }}>{item.open}</td>
                      <td style={{ padding: '10px 8px', textAlign: 'right', color: '#34d399' }}>{item.closed}</td>
                      <td style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, color: '#f43f5e' }}>{formatInr(item.totalCost)}</td>
                      <td style={{ padding: '10px 8px', textAlign: 'right', color: '#9ca3af' }}>{formatInr(item.avgCost)}</td>
                      <td style={{ padding: '10px 8px', textAlign: 'center' }}>
                        <button
                          className="btn btn-ghost btn-sm"
                          style={{ fontSize: '11px', color: 'var(--primary-light)', padding: '3px 8px' }}
                          onClick={() => onFilterParty && onFilterParty(item.party, item.name)}
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function DefectPatternsView({ detailed }) {
  const components = Array.isArray(detailed?.componentBreakdown) ? detailed.componentBreakdown : [];
  const errorTypes = Array.isArray(detailed?.errorTypeBreakdown) ? detailed.errorTypeBreakdown : [];
  const stages = Array.isArray(detailed?.stageBreakdown) ? detailed.stageBreakdown : [];

  const renderCard = (title, data, color) => (
    <div className="glass-card" style={{ padding: '24px', height: '380px', display: 'flex', flexDirection: 'column' }}>
      <h3 style={{ fontSize: '14px', fontWeight: 600, color: '#e5e7eb', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <FiLayers style={{ color }} /> {title}
      </h3>
      <div style={{ flex: 1, minHeight: 0 }}>
        {data.length === 0 ? (
          <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6b7280', fontSize: '13px' }}>
            No data available
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
              <XAxis type="number" stroke="#6b7280" tick={{ fill: '#9ca3af', fontSize: 11 }} allowDecimals={false} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" stroke="#6b7280" tick={{ fill: '#d1d5db', fontSize: 10 }} width={125} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(255, 255, 255, 0.06)' }} />
              <Bar dataKey="defects" name="Defects" fill={color} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '24px' }}>
      {renderCard('Top Defective Components', components, '#3b82f6')}
      {renderCard('Top Error Types', errorTypes, '#f59e0b')}
      {renderCard('Top Stages of Failure', stages, '#8b5cf6')}
    </div>
  );
}
