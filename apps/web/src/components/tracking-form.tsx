'use client';
import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button } from '../../../../packages/ui/src/index';
export type TrackingSettings = { prompts: { kind: string; text: string }[]; competitors: { brand: string; domain: string }[]; providers?: string[]; region?: string; language?: string };
export function TrackingForm({ tracking, available, busy, canWrite, onSave }: { tracking: TrackingSettings; available: string[]; busy: boolean; canWrite: boolean; onSave: (body: unknown) => void }) {
  const [questions, setQuestions] = useState(tracking.prompts.length ? tracking.prompts : [{ kind: 'discovery', text: '' }]);
  const [competitors, setCompetitors] = useState(tracking.competitors), [error, setError] = useState('');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    if (!questions.some(q => q.kind === 'discovery')) { setError('Add at least one question that finds businesses without naming your own brand.'); return; }
    const form = new FormData(event.currentTarget), selected = form.getAll('providers');
    if (!selected.length) { setError('Choose at least one available AI service.'); return; }
    onSave({ prompts: questions.map(q => ({ ...q, text: q.text.trim() })), competitors, providers: selected, region: form.get('region'), language: form.get('language') });
  }
  return <form className="panel form-stack" onSubmit={submit}>
    <div><h2>Which questions should AI answer?</h2><p>Add the questions a customer might ask. We check whether your brand appears in the answers.</p></div>
    {error && <Alert error>{error}</Alert>}
    <fieldset disabled={!canWrite || busy}><legend>Your questions</legend><p className="field-help">Use “Find businesses” for questions that do not name your brand. Only these questions contribute to your visibility percentage.</p>
      {questions.map((question, index) => <div className="question-editor" key={index}><div className="editor-heading"><strong>Question {index + 1}</strong><button className="icon-button" type="button" aria-label={`Remove question ${index + 1}`} disabled={questions.length === 1} onClick={() => setQuestions(questions.filter((_, i) => i !== index))}><Trash2 size={17} /></button></div><label>Question type<select aria-label={`Question type ${index + 1}`} value={question.kind} onChange={e => setQuestions(questions.map((q, i) => i === index ? { ...q, kind: e.target.value } : q))}><option value="discovery">Find businesses</option><option value="branded">Ask about my brand</option></select></label><label>Customer question<textarea aria-label={`Customer question ${index + 1}`} required minLength={5} maxLength={400} rows={2} placeholder="Which agencies help small businesses improve their websites?" value={question.text} onChange={e => setQuestions(questions.map((q, i) => i === index ? { ...q, text: e.target.value } : q))} /></label></div>)}
      <Button type="button" className="secondary" disabled={questions.length >= 10} onClick={() => setQuestions([...questions, { kind: 'discovery', text: '' }])}><Plus size={16} /> Add a question</Button>
    </fieldset>
    <fieldset disabled={!canWrite || busy}><legend>Compare with other brands (optional)</legend><p className="field-help">Add up to five competitors to compare them using the same questions.</p>
      {competitors.map((competitor, index) => <div className="competitor-editor" key={index}><label>Brand name<input aria-label={`Competitor brand ${index + 1}`} required maxLength={100} value={competitor.brand} onChange={e => setCompetitors(competitors.map((c, i) => i === index ? { ...c, brand: e.target.value } : c))} /></label><label>Website domain<input aria-label={`Competitor domain ${index + 1}`} required maxLength={2048} placeholder="example.com" value={competitor.domain} onChange={e => setCompetitors(competitors.map((c, i) => i === index ? { ...c, domain: e.target.value } : c))} /></label><button className="icon-button" type="button" aria-label={`Remove competitor ${index + 1}`} onClick={() => setCompetitors(competitors.filter((_, i) => i !== index))}><Trash2 size={17} /></button></div>)}
      <Button type="button" className="secondary" disabled={competitors.length >= 5} onClick={() => setCompetitors([...competitors, { brand: '', domain: '' }])}><Plus size={16} /> Add a competitor</Button>
    </fieldset>
    <div className="two-columns"><label>Country or market<input name="region" required maxLength={80} defaultValue={tracking.region ?? 'India'} disabled={!canWrite} /></label><label>Answer language<input name="language" required maxLength={80} defaultValue={tracking.language ?? 'English'} disabled={!canWrite} /></label></div>
    <fieldset disabled={!canWrite || busy}><legend>Choose AI services</legend><p className="field-help">Each question sent to one service uses one request from your allowance.</p>{['gemini', 'openai', 'perplexity'].map(provider => <label className="option-card" key={provider}><input type="checkbox" name="providers" value={provider} disabled={!available.includes(provider)} defaultChecked={tracking.providers?.includes(provider) ?? (available[0] === provider)} /><span><strong>{provider === 'openai' ? 'OpenAI' : provider[0]!.toUpperCase() + provider.slice(1)}</strong><small>{available.includes(provider) ? 'Connected for answers with web sources' : 'Not connected — ask your administrator to set this up'}</small></span></label>)}</fieldset>
    <div className="form-actions"><Button disabled={busy || !canWrite || !available.length}>{busy ? 'Saving…' : 'Save questions & competitors'}</Button><small>Saving changes pauses any scheduled AI checks. You can enable them again under Scheduled scans.</small></div>
  </form>;
}
