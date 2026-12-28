import React, { useState } from 'react';
import { EmailAutomationRule, OutboxEmail, Lead } from '../types/crm';
import { formatTimeAgo, formatDate } from '../utils/formatters';
import { 
  Mail, 
  Send, 
  Clock, 
  CheckCheck, 
  Edit3, 
  ToggleLeft, 
  ToggleRight, 
  Play, 
  FileText,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';

interface Props {
  rules: EmailAutomationRule[];
  outbox: OutboxEmail[];
  leads: Lead[];
  onUpdateRule: (updated: EmailAutomationRule) => void;
  onSendManualEmail: (email: OutboxEmail) => void;
}

export const EmailAutomations: React.FC<Props> = ({
  rules,
  outbox,
  leads,
  onUpdateRule,
  onSendManualEmail,
}) => {
  const [selectedRuleId, setSelectedRuleId] = useState<string>(rules[0]?.id || '');
  const [isEditingTemplate, setIsEditingTemplate] = useState(false);
  const [templateSubject, setTemplateSubject] = useState('');
  const [templateBody, setTemplateBody] = useState('');
  const [testLeadId, setTestLeadId] = useState<string>(leads[0]?.id || '');
  const [testSentMessage, setTestSentMessage] = useState<string | null>(null);

  const selectedRule = rules.find((r) => r.id === selectedRuleId) || rules[0];

  const handleSelectRule = (rule: EmailAutomationRule) => {
    setSelectedRuleId(rule.id);
    setTemplateSubject(rule.subjectTemplate);
    setTemplateBody(rule.bodyTemplate);
    setIsEditingTemplate(false);
    setTestSentMessage(null);
  };

  const handleToggleRule = (rule: EmailAutomationRule) => {
    const updated = { ...rule, enabled: !rule.enabled };
    onUpdateRule(updated);
  };

  const handleSaveTemplate = () => {
    if (!selectedRule) return;
    const updated: EmailAutomationRule = {
      ...selectedRule,
      subjectTemplate: templateSubject || selectedRule.subjectTemplate,
      bodyTemplate: templateBody || selectedRule.bodyTemplate,
    };
    onUpdateRule(updated);
    setIsEditingTemplate(false);
  };

  const handleTriggerTestSend = () => {
    if (!selectedRule) return;
    const lead = leads.find((l) => l.id === testLeadId) || leads[0];
    if (!lead) return;

    // Dynamic variable interpolation
    const renderedSubject = (selectedRule.subjectTemplate || '')
      .replace(/{{client_name}}/g, lead.clientName)
      .replace(/{{project_name}}/g, `${lead.clientName} Residence`)
      .replace(/{{site_address}}/g, lead.projectAddress)
      .replace(/{{profile}}/g, lead.profilePreferred)
      .replace(/{{material}}/g, lead.materialPreferred)
      .replace(/{{wind_zone}}/g, lead.windZone);

    const renderedBody = (selectedRule.bodyTemplate || '')
      .replace(/{{client_name}}/g, lead.clientName)
      .replace(/{{project_name}}/g, `${lead.clientName} Residence`)
      .replace(/{{site_address}}/g, lead.projectAddress)
      .replace(/{{profile}}/g, lead.profilePreferred)
      .replace(/{{material}}/g, lead.materialPreferred)
      .replace(/{{color_name}}/g, 'FlaxPod')
      .replace(/{{wind_zone}}/g, lead.windZone)
      .replace(/{{architect}}/g, lead.companyOrArchitect || 'your architect')
      .replace(/{{quote_amount}}/g, `$${lead.estimatedValueNZD.toLocaleString()}`)
      .replace(/{{quote_number}}/g, 'Q-2026-092')
      .replace(/{{expiry_date}}/g, '30 October 2026')
      .replace(/{{pitch_degrees}}/g, String(lead.pitchDegrees));

    const newEmail: OutboxEmail = {
      id: `out-${Date.now()}`,
      ruleTitle: selectedRule.title,
      recipientEmail: lead.email,
      recipientName: lead.clientName,
      subject: renderedSubject,
      body: renderedBody,
      sentAt: new Date().toISOString().replace('T', ' ').substring(0, 16),
      status: 'delivered',
    };

    onSendManualEmail(newEmail);
    // increment rule sendCount
    onUpdateRule({ ...selectedRule, sendCount: selectedRule.sendCount + 1 });
    setTestSentMessage(`Follow-up sent successfully to ${lead.clientName} (${lead.email})!`);
    setTimeout(() => setTestSentMessage(null), 4000);
  };

  return (
    <div className="space-y-6 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_select]:min-w-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_summary]:min-h-11" data-testid="email-automations">
      {/* Overview Banner */}
      <div className="bg-white p-5 rounded-lg border border-line flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-ink">Automated Follow-Up Sequences</h2>
          <p className="text-xs text-muted">
            Keep architects, builders, and clients engaged automatically through NZBC milestones & quote reviews
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono">
          <div>
            <span className="text-muted block">Total Triggered</span>
            <span className="font-bold text-ink text-sm">
              {rules.reduce((acc, r) => acc + r.sendCount, 0)} emails
            </span>
          </div>
          <div>
            <span className="text-muted block">Active Sequences</span>
            <span className="font-bold text-success text-sm">
              {rules.filter((r) => r.enabled).length} of {rules.length}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Rules Sidebar */}
        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-ink uppercase tracking-wider">
            Active Sequence Triggers
          </h3>
          {rules.map((rule) => {
            const isSelected = rule.id === selectedRule?.id;
            return (
              <div
                key={rule.id}
                onClick={() => handleSelectRule(rule)}
                className={`p-4 rounded-lg border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-white border-line '
                    : 'bg-white border-line hover:border-line-strong'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-xs font-bold text-ink">{rule.title}</h4>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleRule(rule);
                    }}
                    className="text-muted hover:text-ink cursor-pointer"
                  >
                    {rule.enabled ? (
                      <ToggleRight className="w-6 h-6 text-success" />
                    ) : (
                      <ToggleLeft className="w-6 h-6 text-muted" />
                    )}
                  </button>
                </div>

                <div className="mt-2 text-xs text-muted flex items-center justify-between">
                  <span className="font-mono">Delay: {rule.delayHours}h post-event</span>
                  <span className="font-mono tabular-nums">{rule.sendCount} sent</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Selected Rule Template Editor & Test Dispatch */}
        <div className="lg:col-span-2 space-y-6">
          {selectedRule && (
            <div className="bg-white rounded-lg border border-line p-6 space-y-5">
              <div className="flex items-start justify-between pb-4 border-b border-line">
                <div>
                  <span className="text-xs font-mono text-muted uppercase">
                    Sequence Template Details
                  </span>
                  <h3 className="text-base font-bold text-ink mt-0.5">{selectedRule.title}</h3>
                </div>

                <div className="flex items-center gap-2">
                  {!isEditingTemplate ? (
                    <button
                      onClick={() => {
                        setTemplateSubject(selectedRule.subjectTemplate);
                        setTemplateBody(selectedRule.bodyTemplate);
                        setIsEditingTemplate(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-2 bg-sunken rounded hover:bg-sunken transition-colors cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit Copy
                    </button>
                  ) : (
                    <button
                      onClick={handleSaveTemplate}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-ink rounded hover:bg-ink transition-colors cursor-pointer"
                    >
                      Save Template
                    </button>
                  )}
                </div>
              </div>

              {/* Subject Line */}
              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1">Email Subject</label>
                {isEditingTemplate ? (
                  <input
                    type="text"
                    value={templateSubject}
                    onChange={(e) => setTemplateSubject(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-line-strong rounded font-medium text-ink"
                  />
                ) : (
                  <div className="p-3 bg-raised rounded border border-line text-xs font-medium text-ink">
                    {selectedRule.subjectTemplate}
                  </div>
                )}
              </div>

              {/* Body */}
              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1">
                  Email Body (Supports dynamic placeholders: {'{{client_name}}'}, {'{{project_name}}'}, {'{{profile}}'}, {'{{wind_zone}}'}, {'{{quote_amount}}'})
                </label>
                {isEditingTemplate ? (
                  <textarea
                    rows={8}
                    value={templateBody}
                    onChange={(e) => setTemplateBody(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-line-strong rounded font-mono text-ink"
                  />
                ) : (
                  <div className="p-4 bg-raised rounded border border-line text-xs text-ink-2 whitespace-pre-line leading-relaxed font-sans">
                    {selectedRule.bodyTemplate}
                  </div>
                )}
              </div>

              {/* Manual Test Dispatch Tool */}
              <div className="p-4 bg-raised rounded-lg border border-line space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink uppercase tracking-wider">
                    Dispatch Manual Follow-up Now
                  </span>
                  <span className="text-xs text-muted">
                    Test live template rendering against actual client lead data
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <select
                    value={testLeadId}
                    onChange={(e) => setTestLeadId(e.target.value)}
                    className="flex-1 px-3 py-1.5 text-xs border border-line-strong rounded bg-white text-ink"
                  >
                    {leads.map((lead) => (
                      <option key={lead.id} value={lead.id}>
                        {lead.clientName} ({lead.companyOrArchitect || 'Direct'}) — {lead.region}
                      </option>
                    ))}
                  </select>

                  <button
                    onClick={handleTriggerTestSend}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-ink rounded hover:bg-ink transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Trigger Follow-up Email
                  </button>
                </div>

                {testSentMessage && (
                  <div className="p-2.5 bg-success-tint border border-success/30 text-success text-xs rounded flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    <span>{testSentMessage}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Outbox Activity Log */}
          <div className="bg-white rounded-lg border border-line p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-ink uppercase tracking-wider">
                Automated Follow-Up Outbox & Tracking
              </h4>
              <span className="text-xs font-mono text-muted">{outbox.length} logged dispatches</span>
            </div>

            <div className="space-y-2">
              {outbox.map((mail) => (
                <div
                  key={mail.id}
                  className="p-3 bg-raised rounded border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-ink">{mail.recipientName}</span>
                      <span className="text-xs text-muted">({mail.recipientEmail})</span>
                    </div>
                    <p className="text-xs text-ink-2 line-clamp-1 mt-0.5">{mail.subject}</p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 text-right sm:text-right">
                    <span className="text-xs font-mono text-muted">{mail.sentAt}</span>
                    <span className="text-xs font-mono px-2 py-0.5 rounded capitalize bg-success-tint text-success font-semibold">
                      {mail.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
