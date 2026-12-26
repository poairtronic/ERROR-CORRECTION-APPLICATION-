import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/apiClient';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'react-hot-toast';
import { FiArrowLeft, FiCheckCircle, FiXCircle, FiPrinter, FiEdit2, FiSave, FiX } from 'react-icons/fi';
import Dialog from '../components/ui/Dialog';
import ReportAttachments from '../components/ReportAttachments';

import { STATUS_COLORS, STATUS_LABELS, FLOW_LABELS, PROCESS_TEMPLATES, getActiveStages, sumStageCosts } from '../utils/constants';

function ActionModal({ title, onClose, onConfirm, actionLabel, variant = 'success', children, loading = false, onSaveDraft, saveDraftLabel = 'Save as Draft' }) {
  return (
    <Dialog open={true} onClose={onClose} title={title}>
      <form onSubmit={(e) => { e.preventDefault(); onConfirm(); }} className="modal-form-responsive">
        {children}
        <div className="modal-footer" style={{ marginTop: 24, display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={loading}>Cancel</button>
          {onSaveDraft && (
            <button type="button" className="btn btn-warning" onClick={onSaveDraft} disabled={loading}>{saveDraftLabel}</button>
          )}
          <button type="submit" className={`btn btn-${variant}`} disabled={loading}>{loading ? 'Submitting…' : actionLabel}</button>
        </div>
      </form>
    </Dialog>
  );
}

const EMPTY_ARRAY = [];

export default function ReportDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const role = user?.role?.toUpperCase();
  const queryClient = useQueryClient();
  const [modal, setModal] = useState(null); // 'inspect'|'sm-review'|'gm-approve'|'gm-reject'
  const [notes, setNotes] = useState('');
  const [messageToSm, setMessageToSm] = useState('');
  const [inspectionMode, setInspectionMode] = useState(null); // 'REWORK' | 'REJECTION' — gates the inspection form
  const [inspectCustomStages, setInspectCustomStages] = useState([{ name: '', cost: '' }]);
  const [isSavingAccounts, setIsSavingAccounts] = useState(false);

  const { data: report, isLoading: loading } = useQuery({
    queryKey: ['report', id],
    queryFn: async () => (await api.get(`/defect-reports/${id}`)).data
  });



  const { data: notifications = EMPTY_ARRAY } = useQuery({
    queryKey: ['report-notifications', id],
    queryFn: async () => {
      try {
        return (await api.get(`/notifications/report/${id}`)).data || [];
      } catch (err) {
        return [];
      }
    }
  });

  const { data: vendors = EMPTY_ARRAY } = useQuery({
    queryKey: ['vendors'],
    queryFn: async () => (await api.get('/master-data/vendors')).data
  });

  const { data: operators = EMPTY_ARRAY } = useQuery({
    queryKey: ['operators'],
    queryFn: async () => {
      try {
        return (await api.get('/master-data/operators')).data || [];
      } catch (err) {
        return [];
      }
    }
  });

  const { data: components = EMPTY_ARRAY } = useQuery({
    queryKey: ['components'],
    queryFn: async () => {
      try {
        return (await api.get('/master-data/components')).data || [];
      } catch (err) {
        return [];
      }
    }
  });

  const { data: errorTypes = EMPTY_ARRAY } = useQuery({
    queryKey: ['error-types'],
    queryFn: async () => {
      try {
        return (await api.get('/master-data/error-types')).data || [];
      } catch (err) {
        return [];
      }
    }
  });

  const actionMutation = useMutation({
    mutationFn: async ({ endpoint, body }) => api.patch(`/defect-reports/${id}/${endpoint}`, body),
    onSuccess: () => {
      toast.success('Action completed successfully!');
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ['report', id] });
    },
    onError: (err) => {
      const msg = err.response?.data?.message;
      toast.error(Array.isArray(msg) ? msg.join(', ') : (msg || 'Action failed'));
    }
  });
  const [inspectData, setInspectData] = useState({
    errorType: '', rootCause: '', responsibleParty: '', decision: '',
    responsibleId: '', responsibleName: '', alternativeNote: '', costEstimate: '', timeEstimateHours: '', lossAmount: '', reworkDescription: '',
    rejectionProcessTemplate: '', rejectionFailedStage: '', rejectionStageCosts: {}, rejectionDescription: '',
    dcNumber: ''
  });

  const [smData, setSmData] = useState({
    loopholeNote: '', costEstimate: '', timeEstimateHours: '',
    lossAmount: '', decisionNote: '', biasedFlag: false, forwardToGm: 'true'
  });

  const [seniorData, setSeniorData] = useState({
    loopholeNote: '', costEstimate: '', timeEstimateHours: '',
    lossAmount: '', decisionNote: '', biasedFlag: false, remarks: '', approved: 'true'
  });

  const [accountsData, setAccountsData] = useState({
    materialCost: '',
    labourCost: '',
    otherCost: '',
    costEstimate: '',
    lossAmount: '',
    costRemarks: ''
  });

  const openAccountsReviewModal = () => {
    setAccountsData({
      materialCost: report.inspectionDetail?.materialCost ?? 0,
      labourCost: report.inspectionDetail?.labourCost ?? 0,
      otherCost: report.inspectionDetail?.otherCost ?? 0,
      costEstimate: report.inspectionDetail?.costEstimate ?? 0,
      lossAmount: report.inspectionDetail?.lossAmount ?? '',
      costRemarks: report.inspectionDetail?.costRemarks ?? ''
    });
    setModal('accounts-review');
  };

  const handleAccountsFieldChange = (field, val) => {
    setAccountsData(d => {
      const updated = { ...d, [field]: val };
      const oldMat = d.materialCost === '' ? 0 : Math.round(Number(d.materialCost)) || 0;
      const oldLab = d.labourCost === '' ? 0 : Math.round(Number(d.labourCost)) || 0;
      const oldOth = d.otherCost === '' ? 0 : Math.round(Number(d.otherCost)) || 0;

      const mat = updated.materialCost === '' ? 0 : Math.round(Number(updated.materialCost)) || 0;
      const lab = updated.labourCost === '' ? 0 : Math.round(Number(updated.labourCost)) || 0;
      const oth = updated.otherCost === '' ? 0 : Math.round(Number(updated.otherCost)) || 0;

      const diff = (mat + lab + oth) - (oldMat + oldLab + oldOth);
      const currentCost = d.costEstimate === '' ? 0 : Math.round(Number(d.costEstimate)) || 0;

      updated.costEstimate = String(currentCost + diff);
      return updated;
    });
  };

  const handleAccountsSave = async () => {
    setIsSavingAccounts(true);
    let costsSaved = false;
    try {
      const mat = accountsData.materialCost === '' ? 0 : Math.round(Number(accountsData.materialCost)) || 0;
      const lab = accountsData.labourCost === '' ? 0 : Math.round(Number(accountsData.labourCost)) || 0;
      const oth = accountsData.otherCost === '' ? 0 : Math.round(Number(accountsData.otherCost)) || 0;
      const loss = accountsData.lossAmount === '' ? '' : Math.round(Number(accountsData.lossAmount)) || 0;
      const tot = accountsData.costEstimate === '' ? (mat + lab + oth) : Math.round(Number(accountsData.costEstimate)) || 0;

      // 1. Save costs
      await api.patch(`/defect-reports/${id}/fields`, {
        fields: [
          { field: 'materialCost', value: String(mat) },
          { field: 'labourCost', value: String(lab) },
          { field: 'otherCost', value: String(oth) },
          { field: 'costEstimate', value: String(tot) },
          { field: 'lossAmount', value: String(loss) },
          { field: 'costRemarks', value: accountsData.costRemarks || 'Verified' }
        ]
      });
      costsSaved = true;

      // 2. Submit to SM (Type 1) or Senior Approver (Type 2) directly with NO alert popup
      const isType2Report = report?.flowType === 'TYPE_2';
      const nextStatus = isType2Report ? 'PENDING_SENIOR_APPROVAL' : 'PENDING_SM_REVIEW';
      await api.patch(`/defect-reports/${id}/status`, { 
        status: nextStatus, 
        note: accountsData.costRemarks || 'Financial verification completed' 
      });

      toast.success(
        isType2Report
          ? 'Report verified and submitted to Senior Approver successfully'
          : 'Report verified and submitted to Senior Manager successfully'
      );
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ['report', id] });
    } catch (err) {
      const nextLabel = report?.flowType === 'TYPE_2' ? 'Senior Approver' : 'Senior Manager';
      if (costsSaved) {
        queryClient.invalidateQueries({ queryKey: ['report', id] });
        toast.error(
          err.response?.data?.message 
            ? `Costs saved, but status update failed: ${err.response.data.message}. Please retry.` 
            : `Costs saved, but failed to submit report to ${nextLabel}. Please retry.`
        );
      } else {
        toast.error(err.response?.data?.message || 'Failed to verify and submit report');
      }
    } finally {
      setIsSavingAccounts(false);
    }
  };

  const handleAccountsSaveDraft = async () => {
    setIsSavingAccounts(true);
    try {
      const mat = accountsData.materialCost === '' ? 0 : Math.round(Number(accountsData.materialCost)) || 0;
      const lab = accountsData.labourCost === '' ? 0 : Math.round(Number(accountsData.labourCost)) || 0;
      const oth = accountsData.otherCost === '' ? 0 : Math.round(Number(accountsData.otherCost)) || 0;
      const loss = accountsData.lossAmount === '' ? '' : Math.round(Number(accountsData.lossAmount)) || 0;
      const tot = accountsData.costEstimate === '' ? (mat + lab + oth) : Math.round(Number(accountsData.costEstimate)) || 0;

      // 1. Save costs
      await api.patch(`/defect-reports/${id}/fields`, {
        fields: [
          { field: 'materialCost', value: String(mat) },
          { field: 'labourCost', value: String(lab) },
          { field: 'otherCost', value: String(oth) },
          { field: 'costEstimate', value: String(tot) },
          { field: 'lossAmount', value: String(loss) },
          { field: 'costRemarks', value: accountsData.costRemarks || 'Draft' }
        ]
      });

      // 2. Submit status as ACCOUNTS_DRAFT
      await api.patch(`/defect-reports/${id}/status`, { 
        status: 'ACCOUNTS_DRAFT', 
        note: accountsData.costRemarks || 'Saved as draft by accounts team' 
      });

      toast.success('Report saved as draft by accounts team');
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ['report', id] });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save draft');
    } finally {
      setIsSavingAccounts(false);
    }
  };

  useEffect(() => {
    if (report) {
      // Auto-close modals if report status is no longer eligible for that stage
      if ((modal === 'inspect' || modal === 'inspect-decision') && report.status !== 'PENDING_INSPECTION' && report.status !== 'INSPECTOR_DRAFT') {
        setModal(null);
        setInspectionMode(null);
      }
      if (modal === 'accounts-review' && report.status !== 'PENDING_ACCOUNTS_REVIEW' && report.status !== 'ACCOUNTS_DRAFT') {
        setModal(null);
      }
      if (modal === 'sm-review' && (report.status !== 'PENDING_SM_REVIEW' || report.flowType === 'TYPE_2')) {
        setModal(null);
      }
      if ((modal === 'senior-approve' || modal === 'senior-reject') && (report.status !== 'PENDING_SENIOR_APPROVAL' || report.flowType !== 'TYPE_2')) {
        setModal(null);
      }
      if ((modal === 'gm-approve' || modal === 'gm-reject') && (report.status !== 'PENDING_GM_APPROVAL' || report.flowType === 'TYPE_2')) {
        setModal(null);
      }
      if (modal === 'issue-components' && (report.status !== 'APPROVED' || report.componentsIssued)) {
        setModal(null);
      }

      const respParty = report.inspectionDetail?.responsibleParty || '';
      const respId = report.inspectionDetail?.responsibleId || '';
      let respName = '';
      if (respParty === 'OPERATOR') {
        const match = operators.find(o => o.id === respId || o.name?.trim().toLowerCase() === String(respId).trim().toLowerCase());
        respName = match ? match.name.trim() : respId;
      } else if (respParty === 'VENDOR') {
        const match = vendors.find(v => v.id === respId || v.name?.trim().toLowerCase() === String(respId).trim().toLowerCase());
        respName = match ? match.name.trim() : respId;
      } else if (['CUSTOMER', 'MATERIAL', 'INLINE_QUALITY', 'VENDOR_QUALITY', 'DESIGN_TEAM'].includes(respParty)) {
        respName = respId;
      }
      const qty = Number(report.quantity) || 1;
      const rawCosts = report.rejectionStageCosts || report.inspectionDetail?.rejectionStageCosts || {};
      const costEst = Number(report.inspectionDetail?.costEstimate) || 0;
      const rawSum = Object.values(rawCosts).reduce((s, v) => s + (Number(v) || 0), 0);
      const isAlreadyMultiplied = qty > 1 && rawSum > 0 && costEst > 0 && Math.abs(rawSum - costEst) <= 2 && (rawSum >= qty * 2);

      const unitStageCosts = {};
      for (const [st, val] of Object.entries(rawCosts)) {
        if (val !== '' && val != null) {
          unitStageCosts[st] = isAlreadyMultiplied ? Math.round(Number(val) / qty) : Math.round(Number(val));
        }
      }

      const isOthers = report.rejectionProcessTemplate === 'OTHERS' || report.inspectionDetail?.rejectionProcessTemplate === 'OTHERS';
      if (isOthers) {
        const entries = Object.entries(unitStageCosts);
        if (entries.length > 0) {
          setInspectCustomStages(entries.map(([name, cost]) => ({ name, cost })));
        } else {
          setInspectCustomStages([{ name: report.rejectionFailedStage || report.inspectionDetail?.rejectionFailedStage || '', cost: unitStageCosts['Others'] || '' }]);
        }
      }

      setInspectData({
        errorType: report.inspectionDetail?.errorType || '',
        rootCause: report.inspectionDetail?.rootCause || '',
        responsibleParty: respParty,
        decision: report.inspectionDetail?.decision || '',
        responsibleId: respId,
        responsibleName: respName,
        alternativeNote: report.inspectionDetail?.alternativeNote || '',
        costEstimate: report.inspectionDetail?.costEstimate || 0,
        timeEstimateHours: report.inspectionDetail?.timeEstimateHours || '',
        lossAmount: report.inspectionDetail?.lossAmount || '',
        reworkDescription: report.inspectionDetail?.reworkDescription || report.reworkDescription || '',
        rejectionProcessTemplate: report.rejectionProcessTemplate || '',
        rejectionFailedStage: report.rejectionFailedStage || '',
        rejectionStageCosts: unitStageCosts,
        rejectionDescription: report.inspectionDetail?.rejectionDescription || report.rejectionDescription || '',
        dcNumber: report.inspectionDetail?.dcNumber || ''
      });
      if (report.inspectionType) {
        setInspectionMode(report.inspectionType);
      }
    }
  }, [report, operators, vendors, modal]);

  const handleInspectTemplateChange = (template) => {
    if (template === 'OTHERS') {
      setInspectCustomStages([{ name: '', cost: '' }]);
      setInspectData(d => ({
        ...d,
        rejectionProcessTemplate: template,
        rejectionFailedStage: '',
        rejectionStageCosts: {},
        costEstimate: 0
      }));
    } else {
      setInspectData(d => ({
        ...d,
        rejectionProcessTemplate: template,
        rejectionFailedStage: '',
        rejectionStageCosts: {},
        costEstimate: 0
      }));
    }
  };

  const handleInspectCustomStageChange = (index, field, value) => {
    setInspectCustomStages(prev => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: field === 'cost' ? (value === '' ? '' : Math.round(Number(value))) : value };
      
      const costsMap = {};
      next.forEach(s => {
        const stageName = s.name.trim() || 'Others';
        costsMap[stageName] = s.cost !== '' && s.cost != null ? Number(s.cost) : '';
      });
      const unitSum = next.reduce((sum, s) => sum + (Number(s.cost) || 0), 0);
      const qty = Number(report?.quantity) || 1;
      
      setInspectData(d => ({
        ...d,
        rejectionFailedStage: next[0]?.name.trim() || d.rejectionFailedStage || 'Others',
        rejectionStageCosts: costsMap,
        costEstimate: unitSum * qty
      }));
      return next;
    });
  };

  const addInspectCustomStage = () => {
    setInspectCustomStages(prev => [...prev, { name: '', cost: '' }]);
  };

  const removeInspectCustomStage = (index) => {
    setInspectCustomStages(prev => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, i) => i !== index);
      const costsMap = {};
      next.forEach(s => {
        const stageName = s.name.trim() || 'Others';
        costsMap[stageName] = s.cost !== '' && s.cost != null ? Number(s.cost) : '';
      });
      const unitSum = next.reduce((sum, s) => sum + (Number(s.cost) || 0), 0);
      const qty = Number(report?.quantity) || 1;
      setInspectData(d => ({
        ...d,
        rejectionFailedStage: next[0]?.name.trim() || 'Others',
        rejectionStageCosts: costsMap,
        costEstimate: unitSum * qty
      }));
      return next;
    });
  };

  const handleInspectFailedStageChange = (stage) => {
    setInspectData(d => {
      const activeStages = getActiveStages(d.rejectionProcessTemplate, stage);
      const newCosts = {};
      activeStages.forEach(st => { newCosts[st] = d.rejectionStageCosts[st] || ''; });
      const unitSum = sumStageCosts(activeStages, newCosts);
      const qty = Number(report.quantity) || 1;
      return {
        ...d,
        rejectionFailedStage: stage,
        rejectionStageCosts: newCosts,
        costEstimate: activeStages.length > 0 && unitSum > 0 ? unitSum * qty : 0
      };
    });
  };

  const handleInspectStageCostChange = (stage, val) => {
    const numericVal = val === '' ? '' : Math.round(Number(val));
    setInspectData(d => {
      const newCosts = { ...d.rejectionStageCosts, [stage]: numericVal };
      const activeStages = getActiveStages(d.rejectionProcessTemplate, d.rejectionFailedStage);
      const unitSum = sumStageCosts(activeStages, newCosts);
      const qty = Number(report.quantity) || 1;
      return { ...d, rejectionStageCosts: newCosts, costEstimate: activeStages.length > 0 && unitSum > 0 ? unitSum * qty : 0 };
    });
  };
  const openSmReviewModal = () => {
    setSmData({
      loopholeNote: report.smReview?.loopholeNote || '', 
      costEstimate: report.inspectionDetail?.costEstimate ?? '', 
      timeEstimateHours: report.inspectionDetail?.timeEstimateHours ?? '',
      lossAmount: report.inspectionDetail?.lossAmount ?? '', 
      decisionNote: report.smReview?.decisionNote || '', 
      biasedFlag: report.smReview?.biasedFlag || false, 
      forwardToGm: 'true',
      rejectionStageCosts: report.rejectionStageCosts || report.inspectionDetail?.rejectionStageCosts || {}
    });
    setModal('sm-review');
  };

  const openSeniorApprovalModal = (approvedValue) => {
    setSeniorData({
      loopholeNote: report.seniorApproval?.loopholeNote || '',
      costEstimate: report.inspectionDetail?.costEstimate ?? '',
      timeEstimateHours: report.inspectionDetail?.timeEstimateHours ?? '',
      lossAmount: report.inspectionDetail?.lossAmount ?? '',
      decisionNote: report.seniorApproval?.decisionNote || '',
      biasedFlag: report.seniorApproval?.biasedFlag || false,
      remarks: report.seniorApproval?.remarks || '',
      approved: approvedValue ? 'true' : 'false',
      rejectionStageCosts: report.rejectionStageCosts || report.inspectionDetail?.rejectionStageCosts || {}
    });
    setModal(approvedValue ? 'senior-approve' : 'senior-reject');
  };

  const doAction = (endpoint, body) => {
    actionMutation.mutate({ endpoint, body });
  };

  const handleInspectSubmit = () => {
    const isRework = inspectionMode === 'REWORK';
    const qty = Number(report.quantity) || 1;
    const isOthers = !isRework && (inspectData.rejectionProcessTemplate === 'OTHERS' || inspectData.rejectionProcessTemplate === 'Others');
    const multipliedStageCosts = {};
    if (isOthers) {
      for (const s of inspectCustomStages) {
        const stageName = s.name.trim() || 'Others';
        if (s.cost !== '' && s.cost != null) {
          multipliedStageCosts[stageName] = Math.round(Number(s.cost) * qty);
        }
      }
      if (Object.keys(multipliedStageCosts).length === 0 && Number(inspectData.costEstimate) > 0) {
        multipliedStageCosts['Others'] = Number(inspectData.costEstimate);
      }
    } else if (!isRework && inspectData.rejectionStageCosts) {
      for (const [st, val] of Object.entries(inspectData.rejectionStageCosts)) {
        multipliedStageCosts[st] = (val !== '' && val != null) ? Math.round(Number(val) * qty) : 0;
      }
    }
    const multipliedTotal = Object.values(multipliedStageCosts).reduce((s, v) => s + (Number(v) || 0), 0);
    const finalCostEstimate = !isRework && multipliedTotal > 0 ? multipliedTotal : (Number(inspectData.costEstimate) || 0);

    const resolvedFailedStage = isOthers
      ? (inspectCustomStages[0]?.name.trim() || inspectData.rejectionFailedStage || 'Others')
      : inspectData.rejectionFailedStage;

    const body = {
      ...inspectData,
      inspectionType: inspectionMode,
      errorType: isRework ? 'Rework' : 'Rejection',
      rootCause: isRework ? 'Rework' : 'Rejection',
      decision: isRework ? 'REWORK' : 'SCRAP',
      timeEstimateHours: inspectData.timeEstimateHours ? Number(inspectData.timeEstimateHours) : undefined,
      costEstimate: finalCostEstimate,
      lossAmount: inspectData.lossAmount ? Number(inspectData.lossAmount) : undefined,
      reworkDescription: isRework ? inspectData.reworkDescription : undefined,
      rejectionProcessTemplate: !isRework ? inspectData.rejectionProcessTemplate : undefined,
      rejectionFailedStage: !isRework ? resolvedFailedStage : undefined,
      rejectionStageCosts: !isRework ? multipliedStageCosts : undefined,
      rejectionDescription: !isRework ? inspectData.rejectionDescription : undefined,
      dcNumber: inspectData.responsibleParty === 'VENDOR' ? inspectData.dcNumber : undefined,
      responsibleId: inspectData.responsibleId || inspectData.responsibleName?.trim() || '',
    };
    delete body.responsibleName;
    doAction('inspect', body);
  };

  const handleInspectSaveDraft = () => {
    const isRework = inspectionMode === 'REWORK';
    const qty = Number(report.quantity) || 1;
    const isOthers = !isRework && (inspectData.rejectionProcessTemplate === 'OTHERS' || inspectData.rejectionProcessTemplate === 'Others');
    const multipliedStageCosts = {};
    if (isOthers) {
      for (const s of inspectCustomStages) {
        const stageName = s.name.trim() || 'Others';
        if (s.cost !== '' && s.cost != null) {
          multipliedStageCosts[stageName] = Math.round(Number(s.cost) * qty);
        }
      }
      if (Object.keys(multipliedStageCosts).length === 0 && Number(inspectData.costEstimate) > 0) {
        multipliedStageCosts['Others'] = Number(inspectData.costEstimate);
      }
    } else if (!isRework && inspectData.rejectionStageCosts) {
      for (const [st, val] of Object.entries(inspectData.rejectionStageCosts)) {
        multipliedStageCosts[st] = (val !== '' && val != null) ? Math.round(Number(val) * qty) : 0;
      }
    }
    const multipliedTotal = Object.values(multipliedStageCosts).reduce((s, v) => s + (Number(v) || 0), 0);
    const finalCostEstimate = !isRework && multipliedTotal > 0 ? multipliedTotal : (Number(inspectData.costEstimate) || 0);

    const resolvedFailedStage = isOthers
      ? (inspectCustomStages[0]?.name.trim() || inspectData.rejectionFailedStage || 'Others')
      : inspectData.rejectionFailedStage;

    const body = {
      ...inspectData,
      inspectionType: inspectionMode,
      errorType: isRework ? 'Rework' : 'Rejection',
      rootCause: isRework ? 'Rework' : 'Rejection',
      decision: isRework ? 'REWORK' : 'SCRAP',
      timeEstimateHours: inspectData.timeEstimateHours ? Number(inspectData.timeEstimateHours) : undefined,
      costEstimate: finalCostEstimate,
      lossAmount: inspectData.lossAmount ? Number(inspectData.lossAmount) : undefined,
      reworkDescription: isRework ? inspectData.reworkDescription : undefined,
      rejectionProcessTemplate: !isRework ? inspectData.rejectionProcessTemplate : undefined,
      rejectionFailedStage: !isRework ? resolvedFailedStage : undefined,
      rejectionStageCosts: !isRework ? multipliedStageCosts : undefined,
      rejectionDescription: !isRework ? inspectData.rejectionDescription : undefined,
      dcNumber: inspectData.responsibleParty === 'VENDOR' ? inspectData.dcNumber : undefined,
      responsibleId: inspectData.responsibleId || inspectData.responsibleName?.trim() || '',
      saveAsDraft: true,
    };
    delete body.responsibleName;
    doAction('inspect', body);
  };
  const [editingField, setEditingField] = useState(null);
  const [editValue, setEditValue] = useState('');

  const handleEditSave = async (field) => {
    try {
      await api.patch(`/defect-reports/${id}/field`, { field, value: editValue });
      toast.success('Field updated successfully');
      setEditingField(null);
      queryClient.invalidateQueries({ queryKey: ['report', id] });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update field');
    }
  };

  const handleEditRejectionStageCostsSave = async () => {
    try {
      const parsedCosts = JSON.parse(editValue || '{}');
      const template = report.rejectionProcessTemplate || report.inspectionDetail?.rejectionProcessTemplate;
      const failedStage = report.rejectionFailedStage || report.inspectionDetail?.rejectionFailedStage || report.stageOfFailure;
      const stages = PROCESS_TEMPLATES[template] || [];
      const idx = stages.indexOf(failedStage);
      const activeStages = (template === 'OTHERS' || template === 'Others')
        ? (Object.keys(parsedCosts).length > 0 ? Object.keys(parsedCosts) : [failedStage || 'Others'])
        : (idx !== -1 ? stages.slice(0, idx + 1) : []);
      const total = (template === 'OTHERS' || template === 'Others')
        ? Object.values(parsedCosts).reduce((sum, val) => sum + (Number(val) || 0), 0)
        : activeStages.reduce((sum, st) => sum + (Number(parsedCosts[st]) || 0), 0);

      await api.patch(`/defect-reports/${id}/field`, { field: 'rejectionStageCosts', value: editValue });
      await api.patch(`/defect-reports/${id}/field`, { field: 'costEstimate', value: String(total) });

      toast.success('Stage-wise costs and total cost updated successfully');
      setEditingField(null);
      queryClient.invalidateQueries({ queryKey: ['report', id] });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update stage-wise costs');
    }
  };

  const canEdit = (fieldKey) => {
    if (!fieldKey || fieldKey === 'flowType') return false;
    const isType2Report = report?.flowType === 'TYPE_2';
    if (role === 'ADMIN') return true;
    if (role === 'SENIOR_APPROVER' && isType2Report && status === 'PENDING_SENIOR_APPROVAL') {
      const seniorApproverAllowed = [
        'scNo', 'poNo', 'scOrPoNo', 'productId', 'componentName', 'errorTypeName',
        'partNumber', 'batchNumber', 'quantity', 'stageOfFailure', 'defectDescription',
        'reworkDescription', 'inspectionType', 'rejectionProcessTemplate',
        'rejectionFailedStage', 'rejectionStageCosts', 'rejectionDescription',
        'errorType', 'rootCause', 'responsibleParty', 'responsibleId', 'decision',
        'alternativeNote', 'costEstimate', 'materialCost', 'labourCost', 'otherCost',
        'costRemarks', 'timeEstimateHours', 'lossAmount', 'dcNumber',
      ];
      return seniorApproverAllowed.includes(fieldKey);
    }
    if (isType2Report && (role === 'GENERAL_MANAGER' || role === 'SENIOR_MANAGER')) {
      return false;
    }
    if (role === 'GENERAL_MANAGER' && status === 'PENDING_GM_APPROVAL') {
      const gmAllowed = ['costEstimate', 'stageOfFailure', 'rejectionStageCosts', 'lossAmount', 'componentName', 'errorTypeName'];
      return gmAllowed.includes(fieldKey);
    }
    if (role === 'SENIOR_MANAGER' && status === 'PENDING_SM_REVIEW') {
      const smAllowed = ['defectDescription', 'stageOfFailure', 'errorType', 'rootCause', 'decision', 'loopholeNote', 'costEstimate', 'timeEstimateHours', 'lossAmount', 'decisionNote', 'rejectionStageCosts', 'componentName', 'errorTypeName'];
      return smAllowed.includes(fieldKey);
    }
    if (role === 'ACCOUNTS' && (status === 'PENDING_ACCOUNTS_REVIEW' || status === 'ACCOUNTS_DRAFT')) {
      const accountsAllowed = ['materialCost', 'labourCost', 'otherCost', 'lossAmount', 'costRemarks', 'costEstimate', 'rejectionStageCosts', 'componentName', 'errorTypeName'];
      return accountsAllowed.includes(fieldKey);
    }
    return false;
  };

  const inspectSelectedTemplateStages = inspectData.rejectionProcessTemplate ? (PROCESS_TEMPLATES[inspectData.rejectionProcessTemplate] || []) : [];
  const inspectFailedStageIndex = inspectSelectedTemplateStages.indexOf(inspectData.rejectionFailedStage);
  const inspectStagesUpToFailure = inspectFailedStageIndex !== -1 ? inspectSelectedTemplateStages.slice(0, inspectFailedStageIndex + 1) : [];

  if (loading) return <div className="page-content"><div className="spinner" /></div>;
  if (!report) return <div className="page-content"><div className="empty-state"><div className="icon">❌</div><p>Report not found.</p></div></div>;

  const status = report.status;
  const isType2 = report.flowType === 'TYPE_2';

  return (
    <>
      <div className="topbar no-print">
        <div>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate(-1)} style={{ marginBottom: 4 }}>
            <FiArrowLeft /> Back
          </button>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            Report <span className={`badge badge-${STATUS_COLORS[status] || 'draft'}`}>{STATUS_LABELS[status] || status}</span>
            <span className={`badge ${isType2 ? 'badge-senior-approver' : 'badge-draft'}`} style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.5px' }}>
              {FLOW_LABELS[report.flowType || 'TYPE_1'] || report.flowType || 'Type 1'}
            </span>
            {report.componentsIssued && <span className="badge badge-success">Components Issued</span>}
            {report.inspectionType && (
              <span className="badge" style={{
                background: report.inspectionType === 'REWORK' ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)',
                color: report.inspectionType === 'REWORK' ? '#16a34a' : '#dc2626',
                border: `1px solid ${report.inspectionType === 'REWORK' ? '#22c55e33' : '#ef444433'}`,
                fontSize: 11, fontWeight: 700, letterSpacing: '0.5px'
              }}>
                {report.inspectionType === 'REWORK' ? '🟢' : '🔴'} {report.inspectionType}
              </span>
            )}
            {!isType2 && report.smReview?.biasedFlag && (
              <span className="badge badge-danger" style={{ background: '#ef4444', color: '#ffffff' }}>
                ⚠️ BIASED / CONFLICT OF INTEREST
              </span>
            )}
            {isType2 && report.seniorApproval?.biasedFlag && (
              <span className="badge badge-danger" style={{ background: '#ef4444', color: '#ffffff' }}>
                ⚠️ BIASED / CONFLICT OF INTEREST
              </span>
            )}
          </h1>
          <p style={{ fontFamily: 'monospace', fontSize: 12, marginTop: 4 }}>ID: {report.reportNumber}</p>
        </div>
        <div className="flex gap-8">
          <button className="btn btn-ghost" onClick={() => window.print()}><FiPrinter /> Print</button>
          {(role === 'ADMIN' || (status === 'DRAFT' && (report.raisedById === user?.id || role === 'INSPECTOR' || (!isType2 && role === 'SENIOR_MANAGER')))) && (
            <button className="btn btn-primary" onClick={() => navigate(`/reports/edit/${report.id}`)}>
              <FiEdit2 /> {role === 'ADMIN' && status !== 'DRAFT' ? 'Edit Report' : 'Edit Draft'}
            </button>
          )}
          {role === 'INSPECTOR' && (status === 'PENDING_INSPECTION' || status === 'INSPECTOR_DRAFT') && !inspectionMode && (
            <button className="btn btn-success" onClick={() => setModal('inspect-decision')}><FiCheckCircle /> {status === 'INSPECTOR_DRAFT' ? 'Resume Inspection' : 'Begin Inspection'}</button>
          )}
          {role === 'INSPECTOR' && (status === 'PENDING_INSPECTION' || status === 'INSPECTOR_DRAFT') && inspectionMode && (
            <button className="btn btn-success" onClick={() => setModal('inspect')}><FiCheckCircle /> {status === 'INSPECTOR_DRAFT' ? 'Resume/Submit Inspection' : `Submit ${inspectionMode} Inspection`}</button>
          )}
          {!isType2 && role === 'SENIOR_MANAGER' && status === 'PENDING_SM_REVIEW' && (
            <button className="btn btn-success" onClick={openSmReviewModal}><FiCheckCircle /> SM Review</button>
          )}
          {!isType2 && role === 'GENERAL_MANAGER' && status === 'PENDING_GM_APPROVAL' && (
            <>
              <button className="btn btn-success" onClick={() => setModal('gm-approve')}><FiCheckCircle /> Approve</button>
              <button className="btn btn-danger" onClick={() => setModal('gm-reject')}><FiXCircle /> Reject</button>
            </>
          )}
          {isType2 && role === 'SENIOR_APPROVER' && status === 'PENDING_SENIOR_APPROVAL' && (
            <>
              <button className="btn btn-success" onClick={() => openSeniorApprovalModal(true)}><FiCheckCircle /> Approve</button>
              <button className="btn btn-danger" onClick={() => openSeniorApprovalModal(false)}><FiXCircle /> Reject</button>
            </>
          )}
          {role === 'STORE_MANAGER' && status === 'APPROVED' && !report.componentsIssued && (
            <button className="btn btn-success" onClick={() => setModal('issue-components')}><FiCheckCircle /> Issue Components</button>
          )}
          {role === 'ACCOUNTS' && (status === 'PENDING_ACCOUNTS_REVIEW' || status === 'ACCOUNTS_DRAFT') && (
            <button className="btn btn-success" onClick={openAccountsReviewModal}><FiCheckCircle /> {isType2 ? 'Verify & Submit to Senior Approver' : 'Verify & Submit to SM'}</button>
          )}
        </div>
      </div>

      <div className="page-content">
        <div className="detail-grid">
          <div className="card">
            <div className="card-title">Report Details</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {(report.inspectionType === 'REWORK' ? [
                ['Description', report.defectDescription, 'defectDescription'],
                ['Component', report.componentName || '—', 'componentName'],
                ['Error Type', report.errorTypeName || report.inspectionDetail?.errorType || '—', 'errorTypeName'],
                ['SC Number', report.scNo || '—', 'scNo'],
                ['PO Number', report.poNo || '—', 'poNo'],
                ['Stage of Failure', report.stageOfFailure || '—', 'stageOfFailure'],
                ['Quantity Affected', report.quantity || '—', 'quantity'],
                ['Responsible Party', report.inspectionDetail?.responsibleParty ? (
                  report.inspectionDetail.responsibleParty === 'INLINE_QUALITY' ? 'Inline Quality'
                  : report.inspectionDetail.responsibleParty === 'VENDOR_QUALITY' ? 'Vendor Quality'
                  : report.inspectionDetail.responsibleParty === 'DESIGN_TEAM' ? 'Design Team'
                  : report.inspectionDetail.responsibleParty
                ) : '—', 'responsibleParty'],
                ['Operator / Vendor / Customer / Material / Quality Details', report.inspectionDetail?.responsibleId ? (
                  report.inspectionDetail.responsibleParty === 'OPERATOR' 
                    ? (operators.find(o => o.id === report.inspectionDetail.responsibleId || o.name?.trim().toLowerCase() === String(report.inspectionDetail.responsibleId).trim().toLowerCase())?.name?.trim() || report.inspectionDetail.responsibleId)
                    : (['CUSTOMER', 'MATERIAL', 'INLINE_QUALITY', 'VENDOR_QUALITY', 'DESIGN_TEAM'].includes(report.inspectionDetail.responsibleParty))
                      ? report.inspectionDetail.responsibleId
                      : (vendors.find(v => v.id === report.inspectionDetail.responsibleId || v.name?.trim().toLowerCase() === String(report.inspectionDetail.responsibleId).trim().toLowerCase())?.name?.trim() || report.inspectionDetail.responsibleId)
                ) : '—', 'responsibleId'],
              ].concat(report.inspectionDetail?.responsibleParty === 'VENDOR' ? [
                ['DC Number', report.inspectionDetail?.dcNumber || '—', 'dcNumber'],
              ] : []).concat([
                ['Rework Description', report.inspectionDetail?.reworkDescription || report.reworkDescription || '—', 'reworkDescription'],
                ['Cost Estimation', report.inspectionDetail?.costEstimate !== undefined ? `₹${report.inspectionDetail.costEstimate}` : '—', 'costEstimate'],
                ['Material Cost', report.inspectionDetail?.materialCost !== undefined ? `₹${report.inspectionDetail.materialCost}` : '—', 'materialCost'],
                ['Labour Cost', report.inspectionDetail?.labourCost !== undefined ? `₹${report.inspectionDetail.labourCost}` : '—', 'labourCost'],
                ['Other Cost', report.inspectionDetail?.otherCost !== undefined ? `₹${report.inspectionDetail.otherCost}` : '—', 'otherCost'],
                ['Details Description', report.inspectionDetail?.costRemarks || '—', 'costRemarks'],
                ['Loss Estimation', report.inspectionDetail?.lossAmount !== null && report.inspectionDetail?.lossAmount !== undefined ? `₹${report.inspectionDetail.lossAmount}` : '—', 'lossAmount'],
                ['Alternative Notes', report.inspectionDetail?.alternativeNote || '—', 'alternativeNote'],
                ['Raised By', report.raisedBy?.name || '—', undefined],
                ['Date Raised', new Date(report.createdAt).toLocaleString('en-IN'), undefined],
              ]) : [
                ['Description', report.defectDescription, 'defectDescription'],
                ['Component', report.componentName || '—', 'componentName'],
                ['Error Type', report.errorTypeName || report.inspectionDetail?.errorType || '—', 'errorTypeName'],
                ['SC Number', report.scNo || '—', 'scNo'],
                ['PO Number', report.poNo || '—', 'poNo'],
                ['Stage of Failure', (
                  <div key="stage-failure">
                    <strong>{report.rejectionFailedStage || report.inspectionDetail?.rejectionFailedStage || report.stageOfFailure || '—'}</strong> 
                    {(report.rejectionProcessTemplate || report.inspectionDetail?.rejectionProcessTemplate) && <span style={{ color: 'var(--text-muted)', marginLeft: 8 }}>({report.rejectionProcessTemplate || report.inspectionDetail?.rejectionProcessTemplate})</span>}
                    {(report.rejectionStageCosts || report.inspectionDetail?.rejectionStageCosts) && Object.keys(report.rejectionStageCosts || report.inspectionDetail?.rejectionStageCosts).length > 0 && (
                      <div style={{ marginTop: 8, padding: 10, background: 'var(--bg-card)', borderRadius: 6, border: '1px solid var(--border)', maxWidth: 360 }}>
                        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border)', paddingBottom: 4, marginBottom: 6, display: 'flex', justifyContent: 'space-between' }}>
                          <span>Stage-wise Cost Breakdown</span>
                          <span>({Number(report.quantity) || 1} Qty)</span>
                        </div>
                        {(() => {
                          const qty = Number(report.quantity) || 1;
                          const stageMap = report.rejectionStageCosts || report.inspectionDetail?.rejectionStageCosts || {};
                          const entries = Object.entries(stageMap);
                          const totalSum = entries.reduce((s, [, c]) => s + (Number(c) || 0), 0);
                          return (
                            <>
                              {entries.map(([stage, cost]) => {
                                const total = Number(cost) || 0;
                                const unit = qty > 1 ? Math.round(total / qty) : null;
                                return (
                                  <div key={stage} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, margin: '4px 0' }}>
                                    <span>{stage}:</span>
                                    <div style={{ textAlign: 'right' }}>
                                      <strong>₹{total.toLocaleString('en-IN')}</strong>
                                      {unit !== null && (
                                        <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6 }}>
                                          (₹{unit.toLocaleString('en-IN')} / unit × {qty})
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                              {entries.length > 1 && (
                                <div style={{ marginTop: 6, paddingTop: 4, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700 }}>
                                  <span>Total Stage Cost:</span>
                                  <span style={{ color: '#10b981' }}>₹{totalSum.toLocaleString('en-IN')}</span>
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                ), 'rejectionStageCosts'],
                ['Quantity Affected', report.quantity || '—', 'quantity'],
                ['Responsible Party', report.inspectionDetail?.responsibleParty ? (
                  report.inspectionDetail.responsibleParty === 'INLINE_QUALITY' ? 'Inline Quality'
                  : report.inspectionDetail.responsibleParty === 'VENDOR_QUALITY' ? 'Vendor Quality'
                  : report.inspectionDetail.responsibleParty === 'DESIGN_TEAM' ? 'Design Team'
                  : report.inspectionDetail.responsibleParty
                ) : '—', 'responsibleParty'],
                ['Operator / Vendor / Customer / Material / Quality Details', report.inspectionDetail?.responsibleId ? (
                  report.inspectionDetail.responsibleParty === 'OPERATOR' 
                    ? (operators.find(o => o.id === report.inspectionDetail.responsibleId)?.name || report.inspectionDetail.responsibleId)
                    : (['CUSTOMER', 'MATERIAL', 'INLINE_QUALITY', 'VENDOR_QUALITY', 'DESIGN_TEAM'].includes(report.inspectionDetail.responsibleParty))
                      ? report.inspectionDetail.responsibleId
                      : (vendors.find(v => v.id === report.inspectionDetail.responsibleId)?.name || report.inspectionDetail.responsibleId)
                ) : '—', 'responsibleId'],
              ].concat(report.inspectionDetail?.responsibleParty === 'VENDOR' ? [
                ['DC Number', report.inspectionDetail?.dcNumber || '—', 'dcNumber'],
              ] : []).concat([
                ['Rejection Description', report.inspectionDetail?.rejectionDescription || report.rejectionDescription || '—', 'rejectionDescription'],
                ['Cost Estimation', report.inspectionDetail?.costEstimate !== undefined ? `₹${report.inspectionDetail.costEstimate}` : '—', 'costEstimate'],
                ['Material Cost', report.inspectionDetail?.materialCost !== undefined ? `₹${report.inspectionDetail.materialCost}` : '—', 'materialCost'],
                ['Labour Cost', report.inspectionDetail?.labourCost !== undefined ? `₹${report.inspectionDetail.labourCost}` : '—', 'labourCost'],
                ['Other Cost', report.inspectionDetail?.otherCost !== undefined ? `₹${report.inspectionDetail.otherCost}` : '—', 'otherCost'],
                ['Details Description', report.inspectionDetail?.costRemarks || '—', 'costRemarks'],
                ['Loss Estimation', report.inspectionDetail?.lossAmount !== null && report.inspectionDetail?.lossAmount !== undefined ? `₹${report.inspectionDetail.lossAmount}` : '—', 'lossAmount'],
                ['Alternative Notes', report.inspectionDetail?.alternativeNote || '—', 'alternativeNote'],
                ['Raised By', report.raisedBy?.name || '—', undefined],
                ['Date Raised', new Date(report.createdAt).toLocaleString('en-IN'), undefined],
              ])).concat(report.componentsIssued ? [
                ['Components Issued On', new Date(report.componentsIssuedAt).toLocaleString('en-IN'), undefined],
                ['Issue Remarks', report.issueRemarks || '—', undefined]
              ] : []).concat(status === 'APPROVED' || report.accountsDescription ? [
                ['Accounts Description', report.accountsDescription || '—', 'accountsDescription']
              ] : []).concat(!isType2 && report.smReview?.biasedFlag ? [
                ['Biased / Conflict of Interest', <span key="biased-yes" style={{ color: 'var(--danger)', fontWeight: 'bold' }}>⚠️ Yes (Flagged)</span>, undefined]
              ] : []).concat(isType2 && report.seniorApproval?.biasedFlag ? [
                ['Biased / Conflict of Interest', <span key="sa-biased-yes" style={{ color: 'var(--danger)', fontWeight: 'bold' }}>⚠️ Yes (Flagged)</span>, undefined]
              ] : []).concat(isType2 && report.seniorApproval ? [
                ['Senior Approver Remarks', report.seniorApproval.remarks || report.seniorApproval.decisionNote || '—', undefined]
              ] : []).concat(!isType2 && report.gmApproval ? [
                ['GM Remarks', report.gmApproval.remarks || '—', undefined]
              ] : []).concat(!isType2 && report.gmApproval?.messageToSm ? [
                ['GM Message to SM (Private)', report.gmApproval.messageToSm, undefined]
              ] : []).map(([label, value, fieldKey]) => (
                <div key={label} className="detail-field-row" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div className="detail-label">{label}</div>
                    {editingField === fieldKey ? (
                      <div style={{ display: 'flex', gap: 8, marginTop: 4, width: '100%' }}>
                        {fieldKey === 'rejectionStageCosts' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', padding: 12, background: 'var(--bg-card)', borderRadius: 8, border: '1px solid var(--border)' }}>
                            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>Edit Stage Costs</div>
                            {(() => {
                              const template = report.rejectionProcessTemplate || report.inspectionDetail?.rejectionProcessTemplate;
                              const failedStage = report.rejectionFailedStage || report.inspectionDetail?.rejectionFailedStage || report.stageOfFailure;
                              const stages = PROCESS_TEMPLATES[template] || [];
                              const idx = stages.indexOf(failedStage);
                              let currentCosts = {};
                              try {
                                currentCosts = JSON.parse(editValue || '{}');
                              } catch (e) {
                                console.warn('Failed to parse editValue:', e);
                              }
                              const activeStages = (template === 'OTHERS' || template === 'Others')
                                ? (Object.keys(currentCosts).length > 0 ? Object.keys(currentCosts) : [failedStage || 'Others'])
                                : (idx !== -1 ? stages.slice(0, idx + 1) : []);
                              
                              return (
                                <>
                                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                                    {activeStages.map(st => (
                                      <div key={st} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st}:</span>
                                        <input 
                                          type="number" 
                                          min="0" 
                                          step="1" 
                                          className="form-control"
                                          style={{ height: 32, padding: '4px 8px', fontSize: 12 }}
                                          value={currentCosts[st] ?? ''} 
                                          onChange={e => {
                                            const val = e.target.value;
                                            const numericVal = val === '' ? '' : Math.round(Number(val));
                                            const updatedCosts = { ...currentCosts, [st]: numericVal };
                                            setEditValue(JSON.stringify(updatedCosts));
                                          }}
                                          placeholder="Cost (₹)"
                                        />
                                      </div>
                                    ))}
                                  </div>
                                  <div style={{ marginTop: 8, fontSize: 13, fontWeight: 700, display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                                    <span>Calculated Total Cost:</span>
                                    <span>₹{activeStages.reduce((sum, st) => sum + (Number(currentCosts[st]) || 0), 0).toFixed(2)}</span>
                                  </div>
                                </>
                              );
                            })()}
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                              <button type="button" className="btn btn-success btn-sm" onClick={() => handleEditRejectionStageCostsSave()}><FiSave /> Save</button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingField(null)}><FiX /> Cancel</button>
                            </div>
                          </div>
                        ) : fieldKey === 'responsibleParty' ? (
                          <select 
                            className="form-control" 
                            autoFocus 
                            value={editValue} 
                            onChange={e => setEditValue(e.target.value)} 
                            style={{ flex: 1 }}
                          >
                            <option value="">Select Party</option>
                            <option value="OPERATOR">Operator</option>
                            <option value="VENDOR">Vendor</option>
                            <option value="CUSTOMER">Customer</option>
                            <option value="MATERIAL">Material</option>
                            <option value="INLINE_QUALITY">Inline Quality</option>
                            <option value="VENDOR_QUALITY">Vendor Quality</option>
                            <option value="DESIGN_TEAM">Design Team</option>
                          </select>
                        ) : fieldKey === 'accountsDescription' ? (
                          <textarea className="form-control" autoFocus value={editValue} onChange={e => setEditValue(e.target.value)} style={{ flex: 1, minHeight: 60 }} rows={3} />
                        ) : fieldKey === 'componentName' ? (
                          <div style={{ flex: 1, position: 'relative' }}>
                            <input 
                              list="edit-component-list" 
                              className="form-control" 
                              autoFocus 
                              value={editValue} 
                              onChange={e => setEditValue(e.target.value)} 
                              style={{ width: '100%' }} 
                            />
                            <datalist id="edit-component-list">
                              {components.map(c => <option key={c.id} value={c.name} />)}
                            </datalist>
                          </div>
                        ) : fieldKey === 'errorTypeName' ? (
                          <div style={{ flex: 1, position: 'relative' }}>
                            <input 
                              list="edit-errortype-list" 
                              className="form-control" 
                              autoFocus 
                              value={editValue} 
                              onChange={e => setEditValue(e.target.value)} 
                              style={{ width: '100%' }} 
                            />
                            <datalist id="edit-errortype-list">
                              {errorTypes.map(et => <option key={et.id} value={et.name} />)}
                            </datalist>
                          </div>
                        ) : (
                          <input className="form-control" autoFocus value={editValue} onChange={e => setEditValue(e.target.value)} style={{ flex: 1 }} />
                        )}
                        {fieldKey !== 'rejectionStageCosts' && (
                          <>
                            <button className="btn btn-success btn-sm" onClick={() => handleEditSave(fieldKey)}><FiSave /></button>
                            <button className="btn btn-ghost btn-sm" onClick={() => setEditingField(null)}><FiX /></button>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="detail-value">{value}</div>
                    )}
                  </div>
                  {canEdit(fieldKey) && editingField !== fieldKey && (
                    <button className="btn btn-ghost btn-sm" onClick={() => { 
                      setEditingField(fieldKey); 
                      const rawValue = fieldKey === 'costEstimate' 
                        ? report.inspectionDetail?.costEstimate 
                        : fieldKey === 'lossAmount' 
                        ? report.inspectionDetail?.lossAmount 
                        : fieldKey === 'materialCost'
                        ? report.inspectionDetail?.materialCost
                        : fieldKey === 'labourCost'
                        ? report.inspectionDetail?.labourCost
                        : fieldKey === 'otherCost'
                        ? report.inspectionDetail?.otherCost
                        : fieldKey === 'costRemarks'
                        ? report.inspectionDetail?.costRemarks
                        : fieldKey === 'responsibleId'
                        ? report.inspectionDetail?.responsibleId
                        : fieldKey === 'rejectionStageCosts'
                        ? JSON.stringify(report.rejectionStageCosts || report.inspectionDetail?.rejectionStageCosts || {})
                        : value === '—' ? '' : value;
                      setEditValue(rawValue !== undefined && rawValue !== null ? String(rawValue) : ''); 
                    }}>
                      <FiEdit2 />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Sequential Workflow Notes Card */}
          {(() => {
            const commentsTimeline = [];

            // 1. Inspector comments
            const inspectorDesc = report.inspectionDetail?.reworkDescription || report.inspectionDetail?.rejectionDescription || report.reworkDescription || report.rejectionDescription;
            if (inspectorDesc && inspectorDesc !== '—') {
              commentsTimeline.push({
                role: 'Inspector',
                title: '1. Inspector Review Remarks',
                content: inspectorDesc,
                date: report.inspectionDetail?.reviewedAt || report.createdAt,
              });
            }

            // 2. Accounts verification remarks
            const accountsDesc = report.accountsDescription || report.inspectionDetail?.costRemarks;
            const hasAccountsDesc = accountsDesc && accountsDesc !== '—' && accountsDesc !== 'Verified';
            if (hasAccountsDesc) {
              commentsTimeline.push({
                role: 'Accounts',
                title: '2. Accounts Details Description',
                content: accountsDesc,
                date: report.inspectionDetail?.reviewedAt || report.updatedAt,
              });
            }

            // 3 & 4. Flow-specific approval comments
            if (isType2) {
              if (report.seniorApproval) {
                const loophole = report.seniorApproval.loopholeNote ? `\nLoophole Identified: ${report.seniorApproval.loopholeNote}` : '';
                const extraRemarks = report.seniorApproval.remarks ? `\nRemarks: ${report.seniorApproval.remarks}` : '';
                commentsTimeline.push({
                  role: 'Senior Approver',
                  title: '3. Senior Approver Decision Remarks',
                  content: `${report.seniorApproval.decisionNote || (report.seniorApproval.approved ? 'Approved' : 'Rejected')}${loophole}${extraRemarks}`,
                  date: report.seniorApproval.approvedAt,
                });
              }
            } else {
              // 3. Senior Manager decision note
              if (report.smReview) {
                const loophole = report.smReview.loopholeNote ? `\nLoophole Identified: ${report.smReview.loopholeNote}` : '';
                commentsTimeline.push({
                  role: 'Senior Manager',
                  title: '3. Senior Manager Decision Remarks',
                  content: `${report.smReview.decisionNote || (report.smReview.forwardedToGm ? 'Forwarded to GM' : 'Rejected')}${loophole}`,
                  date: report.smReview.reviewedAt,
                });
              }

              // 4. General Manager approval remarks
              if (report.gmApproval) {
                let content = report.gmApproval.remarks || (report.gmApproval.approved ? 'Approved' : 'Rejected');
                if (report.gmApproval.messageToSm) {
                  content += `\n\n[PRIVATE] Message to Senior Manager: ${report.gmApproval.messageToSm}`;
                }
                commentsTimeline.push({
                  role: 'General Manager',
                  title: '4. General Manager Decision Remarks',
                  content,
                  date: report.gmApproval.approvedAt,
                });
              }
            }

            if (commentsTimeline.length === 0) return null;

            return (
              <div className="card" style={{ marginTop: 20 }}>
                <div className="card-title">Approval & Verification Comments (Sequential)</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {commentsTimeline.map((c, i) => (
                    <div key={i} style={{ borderBottom: i < commentsTimeline.length - 1 ? '1px solid var(--border)' : 'none', paddingBottom: i < commentsTimeline.length - 1 ? 16 : 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <strong style={{ fontSize: 13, color: 'var(--primary)' }}>{c.title}</strong>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {c.date ? new Date(c.date).toLocaleString('en-IN') : ''}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: 13, whiteSpace: 'pre-wrap', color: 'var(--text)' }}>{c.content}</p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* File Uploads & Cloudinary Attachments */}
          <ReportAttachments reportId={report?.id} reportFlowType={report?.flowType} reportStatus={report?.status} />

          <div className="card no-print" style={{ marginTop: 20 }}>
            <div className="card-title">Audit Trail</div>
            {report.auditLogs?.length > 0 ? (
              <div className="timeline">
                {report.auditLogs.map((log, i) => (
                  <div key={i} className="timeline-item">
                    <div className="timeline-line">
                      <div className="timeline-dot" />
                      <div className="timeline-line-bar" />
                    </div>
                    <div className="timeline-content">
                      <div className="timeline-event">{log.actionType}</div>
                      <div className="timeline-time">{new Date(log.timestamp).toLocaleString('en-IN')} · {log.actor?.name || log.actorRole}</div>
                      {(log.note || log.notes) && <div className="timeline-note">{log.note || log.notes}</div>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state"><div className="icon">📝</div><p>No audit trail yet.</p></div>
            )}
          </div>

          <div className="card no-print" style={{ marginTop: 20 }}>
            <div className="card-title">Notification Timeline</div>
            {notifications.length > 0 ? (
              <div className="timeline">
                {notifications.map((notif, i) => (
                  <div key={i} className="timeline-item">
                    <div className="timeline-line">
                      <div className="timeline-dot" style={{ background: notif.status === 'DELIVERED' ? '#4ade80' : notif.status === 'FAILED' ? '#f87171' : 'var(--primary)' }} />
                      <div className="timeline-line-bar" />
                    </div>
                    <div className="timeline-content">
                      <div className="timeline-event" style={{ fontSize: '13px' }}>
                        {notif.type} 
                        <span style={{ marginLeft: 8, fontSize: '11px', fontWeight: 'normal', color: 'var(--text-muted)' }}>
                          Status: {notif.status} | Read: {notif.read ? 'Yes' : 'No'}
                        </span>
                      </div>
                      <div className="timeline-time">{new Date(notif.createdAt).toLocaleString('en-IN')}</div>
                      <div className="timeline-note" style={{ fontSize: '12px' }}>{notif.message}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state"><div className="icon">📭</div><p>No notifications recorded.</p></div>
            )}
          </div>
        </div>
      </div>

      {/* Inspector Decision Screen */}
      {modal === 'inspect-decision' && (status === 'PENDING_INSPECTION' || status === 'INSPECTOR_DRAFT') && (
        <Dialog open={true} onClose={() => setModal(null)} title="Inspection Decision">
          <p style={{ color: 'var(--text-muted)', marginBottom: 24, fontSize: 14 }}>Choose how this report should be processed.</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 420 }}>
            <button
              type="button"
              onClick={() => { setInspectionMode('REWORK'); setModal('inspect'); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 16, padding: '24px 20px',
                background: 'rgba(34,197,94,0.06)', border: '2px solid #22c55e33', borderRadius: 12,
                cursor: 'pointer', transition: 'all 0.2s', textAlign: 'left'
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = '#22c55e'; e.currentTarget.style.background = 'rgba(34,197,94,0.12)'; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = '#22c55e33'; e.currentTarget.style.background = 'rgba(34,197,94,0.06)'; }}
            >
              <span style={{ fontSize: 32 }}>🔧</span>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#16a34a' }}>REWORK</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>Repair / Correct and Continue Production</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => { setInspectionMode('REJECTION'); setModal('inspect'); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 16, padding: '24px 20px',
                background: 'rgba(239,68,68,0.06)', border: '2px solid #ef444433', borderRadius: 12,
                cursor: 'pointer', transition: 'all 0.2s', textAlign: 'left'
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = '#ef4444'; e.currentTarget.style.background = 'rgba(239,68,68,0.12)'; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = '#ef444433'; e.currentTarget.style.background = 'rgba(239,68,68,0.06)'; }}
            >
              <span style={{ fontSize: 32 }}>❌</span>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#dc2626' }}>REJECTION</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>Reject Component / Material Entirely</div>
              </div>
            </button>
          </div>
        </Dialog>
      )}
      {/* Inspect Modal */}
      {modal === 'inspect' && (status === 'PENDING_INSPECTION' || status === 'INSPECTOR_DRAFT') && (
        <ActionModal 
          title={`Inspector Review — ${inspectionMode || 'Review'}`} 
          onClose={() => { setModal(null); setInspectionMode(null); }} 
          actionLabel="Submit Review" 
          loading={actionMutation.isPending} 
          onConfirm={handleInspectSubmit}
          onSaveDraft={handleInspectSaveDraft}
        >
          {inspectionMode === 'REWORK' ? (
            <div className="form-grid">
              <div className="form-group">
                <label>Responsible Party *</label>
                <select value={inspectData.responsibleParty} onChange={e => setInspectData({...inspectData, responsibleParty: e.target.value, responsibleId: '', responsibleName: '', dcNumber: ''})} required>
                  <option value="">Select Party</option>
                  <option value="OPERATOR">Operator</option>
                  <option value="VENDOR">Vendor</option>
                  <option value="CUSTOMER">Customer</option>
                  <option value="MATERIAL">Material</option>
                  <option value="INLINE_QUALITY">Inline Quality</option>
                  <option value="VENDOR_QUALITY">Vendor Quality</option>
                  <option value="DESIGN_TEAM">Design Team</option>
                </select>
              </div>
              {inspectData.responsibleParty === 'OPERATOR' && (
                <div className="form-group">
                  <label>Operator Name *</label>
                  <input 
                    list="inspect-operator-names" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      const match = operators.find(o => o.name?.trim().toLowerCase() === val.trim().toLowerCase());
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: match ? match.id : val
                      });
                    }}
                    placeholder="Type or select operator..."
                    required
                  />
                  <datalist id="inspect-operator-names">
                    {operators.map(o => <option key={o.id} value={o.name?.trim()} />)}
                  </datalist>
                </div>
              )}
              {inspectData.responsibleParty === 'CUSTOMER' && (
                <div className="form-group">
                  <label>Customer Name *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter customer name..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'MATERIAL' && (
                <div className="form-group">
                  <label>Material Type *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter type of material..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'INLINE_QUALITY' && (
                <div className="form-group">
                  <label>Inline Quality Details *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter inline quality details..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'VENDOR_QUALITY' && (
                <div className="form-group">
                  <label>Vendor Quality Details *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter vendor quality details..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'DESIGN_TEAM' && (
                <div className="form-group">
                  <label>Design Team Details *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter design team details..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'VENDOR' && (
                <>
                <div className="form-group">
                  <label>Vendor Name *</label>
                  <input 
                    list="inspect-vendor-names" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      const match = vendors.find(v => v.name?.trim().toLowerCase() === val.trim().toLowerCase());
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: match ? match.id : val
                      });
                    }}
                    placeholder="Type or select vendor..."
                    required
                  />
                  <datalist id="inspect-vendor-names">
                    {vendors.map(v => <option key={v.id} value={v.name?.trim()} />)}
                  </datalist>
                </div>
                <div className="form-group">
                  <label>DC Number *</label>
                  <input 
                    type="text" 
                    value={inspectData.dcNumber || ''} 
                    onChange={e => setInspectData({...inspectData, dcNumber: e.target.value})} 
                    placeholder="Enter DC number..." 
                    required 
                  />
                </div>
                </>
              )}
              <div className="form-group full">
                <label>Rework Description *</label>
                <textarea value={inspectData.reworkDescription} onChange={e => setInspectData({...inspectData, reworkDescription: e.target.value})} placeholder="Describe the rework in detail…" required rows={4} />
              </div>
              <div className="form-group">
                <label>Error Type (Optional)</label>
                <input 
                  list="inspect-errortype-list" 
                  value={inspectData.errorType || ''} 
                  onChange={e => setInspectData({...inspectData, errorType: e.target.value})} 
                  placeholder="Select or type error type..." 
                />
                <datalist id="inspect-errortype-list">
                  {errorTypes.map(et => <option key={et.id} value={et.name} />)}
                </datalist>
              </div>
              <div className="form-group">
                <label>Cost Estimation (₹) *</label>
                <input type="number" min="0" step="1" value={inspectData.costEstimate} onChange={e => setInspectData({...inspectData, costEstimate: e.target.value ? Math.round(Number(e.target.value)) : ''})} required />
              </div>
              <div className="form-group">
                <label>Loss Estimation (₹) (Optional)</label>
                <input type="number" min="0" step="1" value={inspectData.lossAmount} onChange={e => setInspectData({...inspectData, lossAmount: e.target.value ? Math.round(Number(e.target.value)) : ''})} />
              </div>
              <div className="form-group full">
                <label>Alternative Notes (Optional)</label>
                <textarea value={inspectData.alternativeNote} onChange={e => setInspectData({...inspectData, alternativeNote: e.target.value})} placeholder="Alternative notes or remarks..." rows={2} />
              </div>
            </div>
          ) : (
            <div className="form-grid">
              <div className="form-group">
                <label>Responsible Party *</label>
                <select value={inspectData.responsibleParty} onChange={e => setInspectData({...inspectData, responsibleParty: e.target.value, responsibleId: '', responsibleName: '', dcNumber: ''})} required>
                  <option value="">Select Party</option>
                  <option value="OPERATOR">Operator</option>
                  <option value="VENDOR">Vendor</option>
                  <option value="CUSTOMER">Customer</option>
                  <option value="MATERIAL">Material</option>
                  <option value="INLINE_QUALITY">Inline Quality</option>
                  <option value="VENDOR_QUALITY">Vendor Quality</option>
                  <option value="DESIGN_TEAM">Design Team</option>
                </select>
              </div>
              {inspectData.responsibleParty === 'OPERATOR' && (
                <div className="form-group">
                  <label>Operator Name *</label>
                  <input 
                    list="inspect-operator-names" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      const match = operators.find(o => o.name?.trim().toLowerCase() === val.trim().toLowerCase());
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: match ? match.id : val
                      });
                    }}
                    placeholder="Type or select operator..."
                    required
                  />
                  <datalist id="inspect-operator-names">
                    {operators.map(o => <option key={o.id} value={o.name?.trim()} />)}
                  </datalist>
                </div>
              )}
              {inspectData.responsibleParty === 'CUSTOMER' && (
                <div className="form-group">
                  <label>Customer Name *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter customer name..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'MATERIAL' && (
                <div className="form-group">
                  <label>Material Type *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter type of material..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'INLINE_QUALITY' && (
                <div className="form-group">
                  <label>Inline Quality Details *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter inline quality details..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'VENDOR_QUALITY' && (
                <div className="form-group">
                  <label>Vendor Quality Details *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter vendor quality details..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'DESIGN_TEAM' && (
                <div className="form-group">
                  <label>Design Team Details *</label>
                  <input 
                    type="text" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: val
                      });
                    }}
                    placeholder="Enter design team details..."
                    required
                  />
                </div>
              )}
              {inspectData.responsibleParty === 'VENDOR' && (
                <>
                <div className="form-group">
                  <label>Vendor Name *</label>
                  <input 
                    list="inspect-vendor-names" 
                    value={inspectData.responsibleName || ''} 
                    onChange={e => {
                      const val = e.target.value;
                      const match = vendors.find(v => v.name?.trim().toLowerCase() === val.trim().toLowerCase());
                      setInspectData({
                        ...inspectData,
                        responsibleName: val,
                        responsibleId: match ? match.id : val
                      });
                    }}
                    placeholder="Type or select vendor..."
                    required
                  />
                  <datalist id="inspect-vendor-names">
                    {vendors.map(v => <option key={v.id} value={v.name?.trim()} />)}
                  </datalist>
                </div>
                <div className="form-group">
                  <label>DC Number *</label>
                  <input 
                    type="text" 
                    value={inspectData.dcNumber || ''} 
                    onChange={e => setInspectData({...inspectData, dcNumber: e.target.value})} 
                    placeholder="Enter DC number..." 
                    required 
                  />
                </div>
                </>
              )}
              <div className="form-group">
                <label>Process Template *</label>
                <select value={inspectData.rejectionProcessTemplate} onChange={e => handleInspectTemplateChange(e.target.value)} required>
                  <option value="">Select Template...</option>
                  {Object.keys(PROCESS_TEMPLATES).map(t => <option key={t} value={t}>{t}</option>)}
                  <option value="OTHERS">Others</option>
                </select>
              </div>
              <div className="form-group">
                <label>Failed Stage *</label>
                {inspectData.rejectionProcessTemplate === 'OTHERS' ? (
                  <input 
                    type="text" 
                    value={inspectData.rejectionFailedStage || inspectCustomStages[0]?.name || ''} 
                    onChange={e => handleInspectCustomStageChange(0, 'name', e.target.value)} 
                    placeholder="Enter failed stage / process name..." 
                    required 
                  />
                ) : (
                  <select value={inspectData.rejectionFailedStage} onChange={e => handleInspectFailedStageChange(e.target.value)} required disabled={!inspectData.rejectionProcessTemplate}>
                    <option value="">Select Stage...</option>
                    {inspectSelectedTemplateStages.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                )}
              </div>
              <div className="form-group full">
                <label>Rejection Description *</label>
                <textarea value={inspectData.rejectionDescription} onChange={e => setInspectData({...inspectData, rejectionDescription: e.target.value})} placeholder="Describe the rejection reasons/details…" required rows={4} />
              </div>
              <div className="form-group">
                <label>Error Type (Optional)</label>
                <input 
                  list="inspect-errortype-list" 
                  value={inspectData.errorType || ''} 
                  onChange={e => setInspectData({...inspectData, errorType: e.target.value})} 
                  placeholder="Select or type error type..." 
                />
                <datalist id="inspect-errortype-list">
                  {errorTypes.map(et => <option key={et.id} value={et.name} />)}
                </datalist>
              </div>

              {/* Custom Process Flow Costs Box for OTHERS */}
              {inspectData.rejectionProcessTemplate === 'OTHERS' && (
                <div className="form-group full" style={{ background: 'rgba(0,0,0,0.02)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <h4 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Process Flow Details & Cost (Others)</h4>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Total Qty: <strong>{Number(report.quantity) || 1}</strong>
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {inspectCustomStages.map((stg, index) => {
                      const qty = Number(report.quantity) || 1;
                      const stageTotal = (stg.cost !== '' && stg.cost != null) ? Math.round(Number(stg.cost) * qty) : null;
                      return (
                        <div key={index} style={{ display: 'grid', gridTemplateColumns: inspectCustomStages.length > 1 ? '1fr 1fr auto' : '1fr 1fr', gap: 12, alignItems: 'flex-start', padding: 12, background: 'var(--bg-card)', borderRadius: 6, border: '1px solid var(--border-color)' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>Process Details / Stage Name *</label>
                            <input 
                              type="text" 
                              value={stg.name} 
                              onChange={e => handleInspectCustomStageChange(index, 'name', e.target.value)} 
                              placeholder="Enter process details (e.g. Turning, Milling, Boring)..." 
                              required 
                              style={{ height: 32, padding: '4px 8px', fontSize: 13, border: '1px solid var(--border-color)', borderRadius: 4, width: '100%', background: 'var(--bg)', color: 'var(--text)' }} 
                            />
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>Amount (Rate for 1 Qty) (₹) *</label>
                              {stageTotal !== null && qty > 1 && (
                                <span style={{ fontSize: 11, color: '#3b82f6', fontWeight: 600 }}>Total: ₹{stageTotal.toLocaleString('en-IN')}</span>
                              )}
                            </div>
                            <input 
                              type="number" 
                              min="0" 
                              step="1" 
                              value={stg.cost ?? ''} 
                              onChange={e => handleInspectCustomStageChange(index, 'cost', e.target.value)} 
                              placeholder="Rate for 1 Qty (₹)" 
                              required 
                              style={{ height: 32, padding: '4px 8px', fontSize: 13, border: '1px solid var(--border-color)', borderRadius: 4, width: '100%', background: 'var(--bg)', color: 'var(--text)' }} 
                            />
                            {stageTotal !== null && qty > 1 && (
                              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                ₹{stg.cost} × {qty} qty
                              </span>
                            )}
                          </div>

                          {inspectCustomStages.length > 1 && (
                            <button 
                              type="button" 
                              onClick={() => removeInspectCustomStage(index)} 
                              className="btn btn-ghost btn-sm" 
                              style={{ marginTop: 22, color: '#ef4444' }} 
                              title="Remove process"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <button 
                      type="button" 
                      onClick={addInspectCustomStage} 
                      className="btn btn-secondary btn-sm" 
                      style={{ fontSize: 12 }}
                    >
                      + Add Another Process Stage
                    </button>

                    {(() => {
                      const qty = Number(report.quantity) || 1;
                      const unitSum = inspectCustomStages.reduce((sum, s) => sum + (Number(s.cost) || 0), 0);
                      const totalSum = unitSum * qty;
                      return unitSum > 0 ? (
                        <div style={{ fontSize: 13, fontWeight: 600 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Total Cost for {qty} Qty ({unitSum} × {qty}): </span>
                          <span style={{ color: '#10b981' }}>₹{totalSum.toLocaleString('en-IN')}</span>
                        </div>
                      ) : null;
                    })()}
                  </div>
                </div>
              )}

              {/* Stage Costs Entry list */}
              {inspectData.rejectionProcessTemplate !== 'OTHERS' && inspectStagesUpToFailure.length > 0 && (
                <div className="form-group full" style={{ background: 'rgba(0,0,0,0.02)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <h4 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Process Flow Costs up to Failed Stage (Rate for 1 Qty)</h4>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Total Qty: <strong>{Number(report.quantity) || 1}</strong>
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    {inspectStagesUpToFailure.map(st => {
                      const unitCost = inspectData.rejectionStageCosts[st];
                      const qty = Number(report.quantity) || 1;
                      const stageTotal = (unitCost !== '' && unitCost != null) ? Math.round(Number(unitCost) * qty) : null;
                      return (
                        <div key={st} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st}:</span>
                            {stageTotal !== null && qty > 1 && (
                              <span style={{ fontSize: 11, color: '#3b82f6', fontWeight: 600 }}>Total: ₹{stageTotal.toLocaleString('en-IN')}</span>
                            )}
                          </div>
                          <input 
                            type="number" 
                            min="0" 
                            step="1" 
                            style={{ height: 32, padding: '4px 8px', fontSize: 13, border: '1px solid var(--border-color)', borderRadius: 4, width: '100%', background: 'var(--bg-card)', color: 'var(--text)' }}
                            value={inspectData.rejectionStageCosts[st] ?? ''} 
                            onChange={e => handleInspectStageCostChange(st, e.target.value)} 
                            required
                            placeholder="Rate for 1 Qty (₹)"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="form-group">
                <label>Cost Estimation (₹) *</label>
                <input type="number" min="0" step="1" value={inspectData.costEstimate} onChange={e => setInspectData({...inspectData, costEstimate: e.target.value ? Math.round(Number(e.target.value)) : ''})} required />
              </div>
              <div className="form-group">
                <label>Loss Estimation (₹) (Optional)</label>
                <input type="number" min="0" step="1" value={inspectData.lossAmount} onChange={e => setInspectData({...inspectData, lossAmount: e.target.value ? Math.round(Number(e.target.value)) : ''})} />
              </div>
              <div className="form-group full">
                <label>Alternative Notes (Optional)</label>
                <textarea value={inspectData.alternativeNote} onChange={e => setInspectData({...inspectData, alternativeNote: e.target.value})} placeholder="Alternative notes or remarks..." rows={2} />
              </div>
            </div>
          )}
        </ActionModal>
      )}
      {modal === 'sm-review' && (
        <ActionModal title="Senior Manager Review" onClose={() => setModal(null)} actionLabel="Submit Review" loading={actionMutation.isPending} onConfirm={() => {
          const body = { 
            ...smData, 
            costEstimate: Number(smData.costEstimate), 
            timeEstimateHours: Number(smData.timeEstimateHours),
            lossAmount: smData.lossAmount ? Number(smData.lossAmount) : undefined,
            forwardToGm: smData.forwardToGm === 'true'
          };
          if (            body.rejectionStageCosts && Object.keys(body.rejectionStageCosts).length === 0) {
            delete body.rejectionStageCosts;
          }
          if (!body.timeEstimateHours) delete body.timeEstimateHours;
          doAction('sm-review', body);
        }}>
          <div className="form-grid">
            <div className="form-group full">
              <label>Loophole Note *</label>
              <textarea value={smData.loopholeNote} onChange={e => setSmData({...smData, loopholeNote: e.target.value})} placeholder="Describe systemic loopholes..." required rows={2} />
            </div>

             <div className="form-group">
              <label>Cost Estimate (₹) *</label>
              <input type="number" min="0" step="1" value={smData.costEstimate} onChange={e => setSmData({...smData, costEstimate: e.target.value ? Math.round(Number(e.target.value)) : ''})} required />
            </div>

            <div className="form-group">
              <label>Time Estimate (Hours) (Optional)</label>
              <input type="number" min="0" step="1" value={smData.timeEstimateHours} onChange={e => setSmData({...smData, timeEstimateHours: e.target.value ? Math.round(Number(e.target.value)) : ''})} />
            </div>
            <div className="form-group">
              <label>Loss Amount (Optional)</label>
              <input type="number" min="0" step="1" value={smData.lossAmount} onChange={e => setSmData({...smData, lossAmount: e.target.value ? Math.round(Number(e.target.value)) : ''})} />
            </div>
            <div className="form-group">
              <label>Forward to GM?</label>
              <select value={smData.forwardToGm} onChange={e => setSmData({...smData, forwardToGm: e.target.value})}>
                <option value="true">Yes, Forward to GM</option>
                <option value="false">No, Reject Report</option>
              </select>
            </div>
            <div className="form-group full" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
              <input type="checkbox" checked={smData.biasedFlag} onChange={e => setSmData({...smData, biasedFlag: e.target.checked})} id="biasedFlag" />
              <label htmlFor="biasedFlag" style={{ margin: 0 }}>Mark as Biased / Conflict of Interest</label>
            </div>
            <div className="form-group full">
              <label>Decision Note *</label>
              <textarea value={smData.decisionNote} onChange={e => setSmData({...smData, decisionNote: e.target.value})} placeholder="Provide final decision notes..." required rows={2} />
            </div>
          </div>
        </ActionModal>
      )}
      {modal === 'gm-approve' && (
        <ActionModal title="Approve Report" onClose={() => { setModal(null); setNotes(''); setMessageToSm(''); }} actionLabel="Approve" loading={actionMutation.isPending} onConfirm={() => {
          if (!notes.trim()) {
            toast.error('Notes / Description is compulsory.');
            return;
          }
          doAction('gm-approve', { approved: true, remarks: notes, messageToSm });
        }}>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>Are you sure you want to approve this defect report?</p>
          <div className="form-group" style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 6 }}>Notes / Description *</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Add approval notes…" required rows={3} style={{ width: '100%', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: 8, borderRadius: 6 }} />
          </div>
          <div className="form-group">
            <label style={{ display: 'block', marginBottom: 6 }}>Message to Senior Manager (Optional)</label>
            <textarea value={messageToSm} onChange={e => setMessageToSm(e.target.value)} placeholder="Add a private message to Senior Manager…" rows={3} style={{ width: '100%', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: 8, borderRadius: 6 }} />
          </div>
        </ActionModal>
      )}
      {modal === 'gm-reject' && (
        <ActionModal title="Reject Report" onClose={() => { setModal(null); setNotes(''); setMessageToSm(''); }} actionLabel="Reject" variant="danger" loading={actionMutation.isPending} onConfirm={() => {
          if (!notes.trim()) {
            toast.error('Reason for Rejection is compulsory.');
            return;
          }
          doAction('gm-approve', { approved: false, remarks: notes, messageToSm });
        }}>
          <div className="form-group" style={{ marginBottom: 16 }}><label style={{ display: 'block', marginBottom: 6 }}>Reason for Rejection *</label><textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Explain why this report is being rejected…" required rows={3} style={{ width: '100%', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: 8, borderRadius: 6 }} /></div>
          <div className="form-group">
            <label style={{ display: 'block', marginBottom: 6 }}>Message to Senior Manager (Optional)</label>
            <textarea value={messageToSm} onChange={e => setMessageToSm(e.target.value)} placeholder="Add a private message to Senior Manager…" rows={3} style={{ width: '100%', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', padding: 8, borderRadius: 6 }} />
          </div>
        </ActionModal>
      )}
      {(modal === 'senior-approve' || modal === 'senior-reject') && isType2 && status === 'PENDING_SENIOR_APPROVAL' && (
        <ActionModal
          title={modal === 'senior-approve' ? 'Senior Approver — Approve Report' : 'Senior Approver — Reject Report'}
          onClose={() => setModal(null)}
          actionLabel={modal === 'senior-approve' ? 'Approve (Send to Stores)' : 'Reject Report'}
          variant={modal === 'senior-approve' ? 'success' : 'danger'}
          loading={actionMutation.isPending}
          onConfirm={() => {
            const body = {
              approved: modal === 'senior-approve',
              loopholeNote: seniorData.loopholeNote,
              decisionNote: seniorData.decisionNote,
              biasedFlag: Boolean(seniorData.biasedFlag),
              remarks: seniorData.remarks || undefined,
              costEstimate: seniorData.costEstimate !== '' ? Number(seniorData.costEstimate) : undefined,
              timeEstimateHours: seniorData.timeEstimateHours ? Number(seniorData.timeEstimateHours) : undefined,
              lossAmount: seniorData.lossAmount !== '' ? Number(seniorData.lossAmount) : undefined,
            };
            if (seniorData.rejectionStageCosts && Object.keys(seniorData.rejectionStageCosts).length > 0) {
              body.rejectionStageCosts = seniorData.rejectionStageCosts;
            }
            doAction('senior-approve', body);
          }}
        >
          <div className="form-grid">
            <div className="form-group full">
              <label>Loophole Note *</label>
              <textarea value={seniorData.loopholeNote} onChange={e => setSeniorData({ ...seniorData, loopholeNote: e.target.value })} placeholder="Describe systemic loopholes..." required rows={2} />
            </div>
            <div className="form-group">
              <label>Cost Estimate (₹)</label>
              <input type="number" min="0" step="1" value={seniorData.costEstimate} onChange={e => setSeniorData({ ...seniorData, costEstimate: e.target.value ? Math.round(Number(e.target.value)) : '' })} />
            </div>
            <div className="form-group">
              <label>Time Estimate (Hours) (Optional)</label>
              <input type="number" min="0" step="1" value={seniorData.timeEstimateHours} onChange={e => setSeniorData({ ...seniorData, timeEstimateHours: e.target.value ? Math.round(Number(e.target.value)) : '' })} />
            </div>
            <div className="form-group">
              <label>Loss Amount (₹) (Optional)</label>
              <input type="number" min="0" step="1" value={seniorData.lossAmount} onChange={e => setSeniorData({ ...seniorData, lossAmount: e.target.value ? Math.round(Number(e.target.value)) : '' })} />
            </div>
            <div className="form-group full" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
              <input type="checkbox" checked={seniorData.biasedFlag} onChange={e => setSeniorData({ ...seniorData, biasedFlag: e.target.checked })} id="seniorBiasedFlag" />
              <label htmlFor="seniorBiasedFlag" style={{ margin: 0 }}>Mark as Biased / Conflict of Interest</label>
            </div>
            <div className="form-group full">
              <label>Decision Note *</label>
              <textarea value={seniorData.decisionNote} onChange={e => setSeniorData({ ...seniorData, decisionNote: e.target.value })} placeholder="Provide final decision notes..." required rows={2} />
            </div>
            <div className="form-group full">
              <label>Additional Remarks (Optional)</label>
              <textarea value={seniorData.remarks} onChange={e => setSeniorData({ ...seniorData, remarks: e.target.value })} placeholder="Optional remarks..." rows={2} />
            </div>
          </div>
        </ActionModal>
      )}
      {modal === 'issue-components' && (
        <ActionModal title="Issue Components" onClose={() => setModal(null)} actionLabel="Confirm Issuance" loading={actionMutation.isPending} onConfirm={() => doAction('issue-components', { remarks: notes })}>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>Confirm that you have issued the required components for this defect report.</p>
          <div className="form-group"><label>Issue Remarks (optional)</label><textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Add any remarks regarding the issued components…" /></div>
        </ActionModal>
      )}
      {modal === 'accounts-review' && (
        <ActionModal 
          title="Accounts Cost Verification" 
          onClose={() => setModal(null)} 
          actionLabel="Verify & Submit" 
          loading={actionMutation.isPending || isSavingAccounts}
          onConfirm={handleAccountsSave}
          onSaveDraft={handleAccountsSaveDraft}
        >
          <div className="form-grid">
            <div className="form-group">
              <label>Material Cost (₹)</label>
              <input 
                type="number" 
                min="0" 
                step="1" 
                value={accountsData.materialCost} 
                onChange={e => handleAccountsFieldChange('materialCost', e.target.value)} 
              />
            </div>
            
            <div className="form-group">
              <label>Labour Cost (₹)</label>
              <input 
                type="number" 
                min="0" 
                step="1" 
                value={accountsData.labourCost} 
                onChange={e => handleAccountsFieldChange('labourCost', e.target.value)} 
              />
            </div>

            <div className="form-group">
              <label>Other Cost (₹)</label>
              <input 
                type="number" 
                min="0" 
                step="1" 
                value={accountsData.otherCost} 
                onChange={e => handleAccountsFieldChange('otherCost', e.target.value)} 
              />
            </div>

            <div className="form-group">
              <label>Total Cost (₹)</label>
              <input 
                type="number" 
                min="0"
                step="1"
                value={accountsData.costEstimate} 
                onChange={e => setAccountsData({...accountsData, costEstimate: e.target.value})} 
                placeholder="Calculated or manual total cost"
              />
            </div>

            <div className="form-group">
              <label>Loss Amount (₹) (Optional)</label>
              <input 
                type="number" 
                min="0" 
                step="1" 
                value={accountsData.lossAmount} 
                onChange={e => setAccountsData({...accountsData, lossAmount: e.target.value})} 
              />
            </div>

            <div className="form-group full">
              <label>Details Description *</label>
              <textarea 
                value={accountsData.costRemarks} 
                onChange={e => setAccountsData({...accountsData, costRemarks: e.target.value})} 
                placeholder="Enter detailed description/remarks..." 
                rows={3} 
                required
              />
            </div>
          </div>
        </ActionModal>
      )}
    </>
  );
}
