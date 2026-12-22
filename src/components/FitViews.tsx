/**
 * Telas: Programa (prazos), Cardio, Dieta (macros) e Evolução (peso e medidas).
 */
import React, { useMemo, useState } from 'react';
import { WeightEntry, WorkoutRoutine, Exercise } from '../types';
import {
  useFit, saveFit, saveFitEntry, todayISO, parseISO, daysBetween, addDays, fmtBR, fmtShort, mondayOf, toISO,
  DAY_NAMES, weekNumberOf, calcTargets, sumMeals, weeklyMeans, suggestAdjust, tmbMifflin,
  DIET_GLAYDSON, DIET_ELAINNE, buildCardioElainne, buildRoutinesElainne, ELAINNE_EXERCISES, buildRoutinesGlaydson, GLAYDSON_EXERCISES, buildProgramGlaydson, buildProgramElainne,
  DietPlan, DietProfile, Meal, CardioSession, CardioPlan, Program, Milestone, Measure,
} from '../lib/fit';

const card = 'bg-[#15171C] border border-[rgba(255,255,255,0.07)] rounded-[18px] p-4';
const btn = 'px-3.5 py-2 rounded-[12px] text-[13px] font-medium cursor-pointer transition';
const btnP = `${btn} bg-[#7C6CFF] text-white hover:bg-[#6A5BF0]`;
const btnS = `${btn} bg-[#1C1F26] text-[#F2F3F5] hover:bg-[#262A33]`;
const inp = 'w-full bg-[#0F1115] border border-[rgba(255,255,255,0.1)] rounded-[10px] px-3 py-2 text-[14px] text-[#F2F3F5] outline-none focus:border-[#7C6CFF]';
const lbl = 'text-[11px] text-[#9AA1AD] mb-1 block';
const H = ({ children }: { children: React.ReactNode }) => <h2 className="text-[18px] font-semibold text-[#F2F3F5]">{children}</h2>;
const Sub = ({ children }: { children: React.ReactNode }) => <p className="text-[13px] text-[#9AA1AD]">{children}</p>;
const num = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const f1 = (n: number) => (Math.round(n * 10) / 10).toString().replace('.', ',');

function Bar({ value, max, color = '#7C6CFF' }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return <div className="h-2 rounded-full bg-[#0F1115] overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} /></div>;
}

/* ====================== PROGRAMA ====================== */
export function ProgramView({ onNavigate, onInstallRoutines }: { onNavigate: (tab: string) => void; onInstallRoutines?: (routines: WorkoutRoutine[], exercises: Exercise[], replace: boolean) => void }) {
  const { program, diet, cardioPlan } = useFit();
  const [elStart, setElStart] = useState(() => { const t = new Date(); const d = (8 - t.getDay()) % 7 || 7; t.setDate(t.getDate() + d); return toISO(t); });
  const today = todayISO();

  const install = async (who: 'glaydson' | 'elainne') => {
    if (program && !window.confirm(who === 'elainne' ? 'Isso substitui o programa, a dieta, o cardio e os treinos de musculação desta conta. Continuar?' : 'Isso substitui o programa, a dieta e todos os treinos de musculação desta conta pelos da planilha. Continuar?')) return;
    if (who === 'glaydson') {
      await saveFit('program', buildProgramGlaydson());
      await saveFit('diet', { ...DIET_GLAYDSON, updatedAt: Date.now() });
      onInstallRoutines?.(buildRoutinesGlaydson(), GLAYDSON_EXERCISES, true);
    } else {
      const start = mondayOf(elStart);
      await saveFit('program', buildProgramElainne(start));
      await saveFit('diet', { ...DIET_ELAINNE, updatedAt: Date.now() });
      await saveFit('cardioPlan', buildCardioElainne(start));
      onInstallRoutines?.(buildRoutinesElainne(), ELAINNE_EXERCISES, true);
    }
  };

  if (!program) {
    return (
      <div className="space-y-4 max-w-3xl">
        <H>Programa com prazos</H>
        <Sub>Escolha um plano pronto. Ele carrega as fases, os marcos com datas, a dieta com macros e o cardio.</Sub>
        <div className={card}>
          <div className="text-[15px] font-semibold text-[#F2F3F5]">Preparação TAF Polícia Civil PE</div>
          <Sub>Prova em 31/07/2027. Corrida, salto, barras e natação, com ciclos de reteste e dieta de recomposição (2.480 kcal).</Sub>
          <button className={`${btnP} mt-3`} onClick={() => install('glaydson')}>Carregar plano do TAF</button>
        </div>
        <div className={card}>
          <div className="text-[15px] font-semibold text-[#F2F3F5]">Recomposição 12 semanas (Elainne)</div>
          <Sub>Força 4x (treinos de musculação entram na aba Treinar), cardio 2x na esteira e dieta de 1.670 kcal, com medidas nas semanas 4, 8 e 12.</Sub>
          <label className={`${lbl} mt-3`}>Início (segunda-feira)</label>
          <input type="date" className={`${inp} max-w-[200px]`} value={elStart} onChange={e => setElStart(e.target.value)} />
          <button className={`${btnP} mt-3`} onClick={() => install('elainne')}>Carregar plano de recomposição</button>
        </div>
      </div>
    );
  }

  const total = Math.max(1, daysBetween(program.startDate, program.endDate));
  const elapsed = Math.max(0, Math.min(total, daysBetween(program.startDate, today)));
  const daysLeft = daysBetween(today, program.endDate);
  const weekNow = Math.max(1, weekNumberOf(program.startDate, today));
  const totalWeeks = Math.ceil((total + 1) / 7);
  const phase = program.phases.find(p => today >= p.start && today <= p.end) || (today < program.startDate ? program.phases[0] : program.phases[program.phases.length - 1]);
  const ms = [...program.milestones].sort((a, b) => a.date.localeCompare(b.date));
  const next = ms.find(m => m.date >= today);
  const kindColor: Record<Milestone['kind'], string> = { teste: '#7C6CFF', medida: '#34D399', prova: '#F59E0B', ajuste: '#60A5FA' };

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-start justify-between gap-3">
        <div><H>{program.name}</H><Sub>{program.objective}</Sub></div>
      </div>

      <div className={card}>
        <div className="flex justify-between text-[13px] text-[#9AA1AD] mb-2">
          <span>Semana {Math.min(weekNow, totalWeeks)} de {totalWeeks}</span>
          <span>{daysLeft >= 0 ? `faltam ${daysLeft} dias para ${fmtBR(program.endDate)}` : `encerrado em ${fmtBR(program.endDate)}`}</span>
        </div>
        <Bar value={elapsed} max={total} />
        {phase && <div className="mt-3"><div className="text-[14px] font-semibold text-[#F2F3F5]">Fase atual: {phase.name}</div><Sub>{phase.goal}</Sub></div>}
        {next && <div className="mt-3 text-[13px] text-[#F2F3F5]">Próximo marco: <b>{next.label}</b> em {fmtBR(next.date)} ({daysBetween(today, next.date)} dias){next.target ? `. Meta: ${next.target}` : ''}</div>}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <button className={btnS} onClick={() => onNavigate('diet')}>Dieta e macros</button>
        <button className={btnS} onClick={() => onNavigate('cardio')}>Cardio</button>
        <button className={btnS} onClick={() => onNavigate('progress')}>Evolução</button>
      </div>

      <div className={card}>
        <div className="text-[15px] font-semibold text-[#F2F3F5] mb-2">Fases</div>
        <div className="space-y-2">
          {program.phases.map(p => {
            const state = today > p.end ? 'feita' : today >= p.start ? 'atual' : 'futura';
            return (
              <div key={p.name} className="flex items-start gap-3">
                <span className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: state === 'atual' ? '#7C6CFF' : state === 'feita' ? '#34D399' : '#4B5563' }} />
                <div className="text-[13px]"><span className="text-[#F2F3F5] font-medium">{p.name}</span> <span className="text-[#6B7280]">{fmtShort(p.start)} a {fmtShort(p.end)}</span><div className="text-[#9AA1AD]">{p.goal}</div></div>
              </div>
            );
          })}
        </div>
      </div>

      <div className={card}>
        <div className="text-[15px] font-semibold text-[#F2F3F5] mb-2">Prazos e marcos</div>
        <div className="space-y-2">
          {ms.map(m => {
            const d = daysBetween(today, m.date);
            return (
              <div key={m.id} className={`flex items-center gap-3 text-[13px] ${d < 0 ? 'opacity-50' : ''}`}>
                <span className="w-12 shrink-0 text-[#9AA1AD]">{fmtShort(m.date)}</span>
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: kindColor[m.kind] }} />
                <span className="flex-1 text-[#F2F3F5]">{m.label}{m.target ? <span className="text-[#9AA1AD]"> · {m.target}</span> : null}</span>
                <span className="text-[#6B7280] shrink-0">{d < 0 ? 'passou' : d === 0 ? 'hoje' : `${d}d`}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className={card}>
        <div className="text-[13px] text-[#9AA1AD]">Treino de força e corrida ficam em Treinar e Plano. {diet ? 'Dieta carregada.' : 'Sem dieta.'} {cardioPlan ? 'Cardio carregado.' : ''}</div>
        <div className="flex gap-2 mt-2">
          <button className={btnS} onClick={() => onInstallRoutines?.(buildRoutinesGlaydson(), GLAYDSON_EXERCISES, true)}>Refazer treinos de musculação</button>
          <button className={btnS} onClick={() => install('glaydson')}>Recarregar plano do TAF</button>
          <button className={btnS} onClick={() => install('elainne')}>Recarregar plano de recomposição</button>
        </div>
      </div>
    </div>
  );
}

/* ====================== CARDIO ====================== */
const MODALITIES = ['Esteira', 'Bicicleta', 'Elíptico', 'Caminhada', 'Corrida na rua', 'Natação', 'Outro'];

function IntervalSteps({ s }: { s: CardioSession }) {
  if (!s.interval) return null;
  const i = s.interval;
  const k = (n: number) => String(n).replace('.', ',');
  return (
    <ol className="mt-2 space-y-1 text-[13px] text-[#F2F3F5] list-decimal list-inside">
      <li>Aquecer {i.warmMin} min caminhando</li>
      <li>Repetir {i.reps}x: {i.workSec / 60} min a {k(i.workKmh)} km/h e {i.restSec / 60} min a {k(i.restKmh)} km/h</li>
      <li>Volta à calma {i.coolMin} min</li>
    </ol>
  );
}

export function CardioView() {
  const { cardioPlan, cardioLog, program } = useFit();
  const today = todayISO();
  const [form, setForm] = useState<{ date: string; minutes: string; modality: string; rpe: string; notes: string; sessionId?: string } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [ns, setNs] = useState({ dayOfWeek: 3, title: 'Cardio', modality: 'Esteira', minutes: '30', detail: '' });

  const start = cardioPlan?.startDate || program?.startDate || mondayOf(today);
  const weekN = weekNumberOf(start, today);
  const week = cardioPlan?.weeks.find(w => w.n === weekN);

  const weekSessions: CardioSession[] = [...(week?.sessions || []), ...(cardioPlan?.extra || [])].sort((a, b) => ((a.dayOfWeek + 6) % 7) - ((b.dayOfWeek + 6) % 7));
  const weekStart = mondayOf(today);
  const dateOf = (s: CardioSession) => addDays(weekStart, (s.dayOfWeek + 6) % 7);
  const doneOn = (iso: string, id?: string) => (cardioLog?.[iso] || []).some(d => !id || d.sessionId === id);

  const log = (iso: string, d: { minutes: number; modality: string; rpe: number; notes?: string; sessionId?: string }) => {
    const prev = cardioLog?.[iso] || [];
    saveFitEntry('cardioLog', iso, [...prev.filter(p => !d.sessionId || p.sessionId !== d.sessionId), d]);
  };
  const ensurePlan = (): CardioPlan => cardioPlan || { name: 'Cardio', startDate: mondayOf(today), weeks: [], extra: [], updatedAt: Date.now() };

  const recent = Object.entries(cardioLog || {}).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 8);

  return (
    <div className="space-y-4 max-w-3xl">
      <div><H>Cardio</H><Sub>{cardioPlan ? `${cardioPlan.name}. Semana ${Math.max(1, weekN)}${week?.note ? ` (${week.note})` : ''}.` : 'Sem plano de cardio. Adicione sessões semanais ou carregue um programa.'} Corrida de prova fica na aba Corrida.</Sub></div>

      {weekSessions.length === 0 && <div className={card}><Sub>Nenhuma sessão para esta semana.</Sub></div>}
      {weekSessions.map(s => {
        const iso = dateOf(s);
        const isToday = iso === today;
        const done = doneOn(iso, s.id);
        return (
          <div key={s.id} className={`${card} ${isToday ? 'border-[#7C6CFF]/60' : ''}`}>
            <div className="flex items-center justify-between gap-2">
              <div><span className="text-[12px] text-[#9AA1AD]">{DAY_NAMES[s.dayOfWeek]} {fmtShort(iso)}{isToday ? ' · hoje' : ''}</span>
                <div className="text-[15px] font-semibold text-[#F2F3F5]">{s.title} · {s.minutes} min</div></div>
              {done ? <span className="text-[12px] text-[#34D399]">Feito</span> :
                <button className={btnP} onClick={() => setForm({ date: iso, minutes: String(s.minutes), modality: s.modality, rpe: '6', notes: '', sessionId: s.id })}>Registrar</button>}
            </div>
            <p className="text-[13px] text-[#9AA1AD] mt-1">{s.detail}</p>
            <IntervalSteps s={s} />
          </div>
        );
      })}

      <div className="flex gap-2">
        <button className={btnS} onClick={() => setForm({ date: today, minutes: '30', modality: 'Esteira', rpe: '6', notes: '' })}>Registrar cardio avulso</button>
        <button className={btnS} onClick={() => setAddOpen(v => !v)}>Adicionar sessão semanal</button>
      </div>

      {addOpen && (
        <div className={`${card} space-y-2`}>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>Dia</label><select className={inp} value={ns.dayOfWeek} onChange={e => setNs({ ...ns, dayOfWeek: Number(e.target.value) })}>{DAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>
            <div><label className={lbl}>Modalidade</label><select className={inp} value={ns.modality} onChange={e => setNs({ ...ns, modality: e.target.value })}>{MODALITIES.map(m => <option key={m}>{m}</option>)}</select></div>
            <div><label className={lbl}>Título</label><input className={inp} value={ns.title} onChange={e => setNs({ ...ns, title: e.target.value })} /></div>
            <div><label className={lbl}>Minutos</label><input className={inp} inputMode="numeric" value={ns.minutes} onChange={e => setNs({ ...ns, minutes: e.target.value })} /></div>
          </div>
          <div><label className={lbl}>Detalhes (velocidade, inclinação, intervalos)</label><input className={inp} value={ns.detail} onChange={e => setNs({ ...ns, detail: e.target.value })} /></div>
          <button className={btnP} onClick={() => {
            const p = ensurePlan();
            const s: CardioSession = { id: `x${Date.now()}`, dayOfWeek: ns.dayOfWeek, title: ns.title || 'Cardio', modality: ns.modality, minutes: Math.max(1, num(ns.minutes)), detail: ns.detail };
            saveFit('cardioPlan', { ...p, extra: [...p.extra, s], updatedAt: Date.now() });
            setAddOpen(false);
          }}>Salvar sessão (repete toda semana)</button>
        </div>
      )}

      {form && (
        <div className={`${card} space-y-2`}>
          <div className="text-[14px] font-semibold text-[#F2F3F5]">Registrar cardio</div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>Data</label><input type="date" className={inp} value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></div>
            <div><label className={lbl}>Minutos</label><input className={inp} inputMode="numeric" value={form.minutes} onChange={e => setForm({ ...form, minutes: e.target.value })} /></div>
            <div><label className={lbl}>Modalidade</label><select className={inp} value={form.modality} onChange={e => setForm({ ...form, modality: e.target.value })}>{MODALITIES.map(m => <option key={m}>{m}</option>)}</select></div>
            <div><label className={lbl}>Esforço (1 a 10)</label><input className={inp} inputMode="numeric" value={form.rpe} onChange={e => setForm({ ...form, rpe: e.target.value })} /></div>
          </div>
          <div><label className={lbl}>Observação</label><input className={inp} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></div>
          <div className="flex gap-2">
            <button className={btnP} onClick={() => { log(form.date, { minutes: num(form.minutes), modality: form.modality, rpe: Math.min(10, Math.max(1, num(form.rpe))), notes: form.notes || '', sessionId: form.sessionId || '' }); setForm(null); }}>Salvar</button>
            <button className={btnS} onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {recent.length > 0 && (
        <div className={card}>
          <div className="text-[15px] font-semibold text-[#F2F3F5] mb-2">Últimos registros</div>
          <div className="space-y-1">
            {recent.map(([d, list]) => list.map((x, i) => (
              <div key={d + i} className="flex justify-between text-[13px]"><span className="text-[#9AA1AD]">{fmtBR(d)}</span><span className="text-[#F2F3F5]">{x.modality} · {x.minutes} min · esforço {x.rpe}</span></div>
            )))}
          </div>
        </div>
      )}
          </div>
  );
}

/* ====================== DIETA ====================== */
export function DietView({ weightHistory }: { weightHistory: WeightEntry[] }) {
  const { diet, dietLog, program } = useFit();
  const [date, setDate] = useState(todayISO());
  const [showCalc, setShowCalc] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  if (!diet) {
    return (
      <div className="space-y-3 max-w-3xl">
        <H>Dieta e macros</H>
        <Sub>Nenhuma dieta nesta conta. Carregue um plano pronto e depois ajuste a meta pela calculadora.</Sub>
        <div className="flex gap-2 flex-wrap">
          <button className={btnP} onClick={() => saveFit('diet', { ...DIET_GLAYDSON, updatedAt: Date.now() })}>Dieta do TAF (2.480 kcal)</button>
          <button className={btnP} onClick={() => saveFit('diet', { ...DIET_ELAINNE, updatedAt: Date.now() })}>Dieta de recomposição (1.670 kcal)</button>
        </div>
      </div>
    );
  }

  const isRest = !!diet.rest && parseISO(date).getDay() === 0;
  const meals = diet.meals.filter(m => !(isRest && diet.restSkip.includes(m.id)));
  const day = dietLog?.[date] || {};
  const done = day.done || [];
  const picks = day.picks || {};
  const mealView = (m: Meal): Meal => {
    const o = m.options?.find(x => x.label === picks[m.id]);
    return o ? { ...m, text: o.text, kcal: o.kcal, p: o.p, c: m.c, f: m.f } : m;
  };
  const eaten = sumMeals(meals.filter(m => done.includes(m.id)).map(mealView));
  const planned = sumMeals(meals.map(mealView));
  const tgt = isRest && diet.rest ? { ...diet.rest, c: diet.rest.c || planned.c, f: diet.rest.f || planned.f } : diet.training;

  const setDay = (d: typeof day) => saveFitEntry('dietLog', date, { ...day, ...d });
  const toggle = (id: string) => setDay({ done: done.includes(id) ? done.filter(x => x !== id) : [...done, id] });
  const pick = (id: string, label: string) => setDay({ picks: { ...picks, [id]: label } });

  const means = useMemo(() => weeklyMeans(weightHistory), [weightHistory]);
  const adj = suggestAdjust(means, diet.rule);

  const macroRow = (name: string, v: number, t: number, color: string) => (
    <div key={name}><div className="flex justify-between text-[12px] mb-1"><span className="text-[#9AA1AD]">{name}</span><span className="text-[#F2F3F5]">{Math.round(v)} / {Math.round(t)}{name === 'Calorias' ? ' kcal' : ' g'}</span></div><Bar value={v} max={t} color={color} /></div>
  );

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div><H>Dieta e macros</H><Sub>{diet.name}. {isRest ? 'Dia de descanso.' : 'Dia de treino.'}</Sub></div>
        <input type="date" className={`${inp} max-w-[160px]`} value={date} onChange={e => e.target.value && setDate(e.target.value)} />
      </div>

      <div className={`${card} space-y-3`}>
        {macroRow('Calorias', eaten.kcal, tgt.kcal, '#7C6CFF')}
        {macroRow('Proteína', eaten.p, tgt.p, '#34D399')}
        {macroRow('Carboidrato', eaten.c, tgt.c, '#F59E0B')}
        {macroRow('Gordura', eaten.f, tgt.f, '#60A5FA')}
        {Object.keys(picks).some(k => picks[k]) && <div className="text-[12px] text-[#F59E0B]">Refeições trocadas contam só calorias e proteína; carboidrato e gordura seguem a refeição base.</div>}
        <div className="text-[12px] text-[#6B7280]">Plano do dia: {planned.kcal} kcal, {planned.p} g P, {planned.c} g C, {planned.f} g G. Água: {diet.waterL}.</div>
      </div>

      <div className="space-y-2">
        {meals.map(m0 => {
          const m = mealView(m0);
          const isDone = done.includes(m.id);
          return (
            <div key={m.id} className={`${card} ${isDone ? 'border-[#34D399]/40' : ''}`}>
              <div className="flex items-start gap-3">
                <button aria-label="Marcar refeição" onClick={() => toggle(m.id)} className={`mt-0.5 w-6 h-6 rounded-full border shrink-0 flex items-center justify-center cursor-pointer ${isDone ? 'bg-[#34D399] border-[#34D399] text-[#0F1115]' : 'border-[#4B5563]'}`}>{isDone ? '✓' : ''}</button>
                <div className="flex-1">
                  <div className="flex justify-between gap-2"><span className="text-[14px] font-semibold text-[#F2F3F5]">{m.name}</span><span className="text-[12px] text-[#6B7280]">{m.time}</span></div>
                  <p className="text-[13px] text-[#C9CED6] mt-0.5">{m.text}</p>
                  <div className="text-[12px] text-[#9AA1AD] mt-1">{Math.round(m.kcal)} kcal · {f1(m.p)} g proteína{picks[m0.id] ? ` · opção ${picks[m0.id]}` : ''}</div>
                  {m0.options && m0.options.length > 0 && (
                    <button className="text-[12px] text-[#7C6CFF] mt-1 cursor-pointer" onClick={() => setOpen(open === m0.id ? null : m0.id)}>{open === m0.id ? 'Fechar trocas' : 'Trocar refeição'}</button>
                  )}
                  {open === m0.id && (
                    <div className="mt-2 space-y-1.5">
                      {[{ label: 'Base', text: m0.text, kcal: m0.kcal, p: m0.p }, ...(m0.options || [])].map(o => (
                        <button key={o.label} onClick={() => { pick(m0.id, o.label === 'Base' ? '' : o.label); setOpen(null); }} className="w-full text-left bg-[#0F1115] rounded-[10px] px-3 py-2 text-[12px] text-[#F2F3F5] hover:bg-[#1C1F26] cursor-pointer">
                          <b>{o.label}</b> · {o.kcal} kcal · {f1(o.p)} g P<div className="text-[#9AA1AD]">{o.text}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className={card}>
        <label className="flex items-center gap-2 text-[13px] text-[#F2F3F5] cursor-pointer"><input type="checkbox" checked={!!day.free} onChange={e => setDay({ free: e.target.checked })} /> Refeição livre hoje (sem compensar depois)</label>
      </div>

      <div className={card}>
        <div className="text-[14px] font-semibold text-[#F2F3F5]">Ajuste semanal</div>
        <p className="text-[13px] text-[#C9CED6] mt-1">{adj.msg}</p>
        <p className="text-[12px] text-[#6B7280] mt-1">{diet.rule.text}</p>
        {adj.delta !== 0 && <button className={`${btnS} mt-2`} onClick={() => saveFit('diet', { ...diet, training: { ...diet.training, kcal: diet.training.kcal + adj.delta }, updatedAt: Date.now() })}>Aplicar {adj.delta > 0 ? '+' : ''}{adj.delta} kcal na meta</button>}
      </div>

      <button className={btnS} onClick={() => setShowCalc(v => !v)}>{showCalc ? 'Fechar calculadora' : 'Calculadora de macros'}</button>
      {showCalc && <Calculator diet={diet} lastWeight={means.length ? means[means.length - 1].mean : undefined} goalWeight={program?.goalWeightKg} />}

      {(diet.notes.length > 0 || diet.subs.length > 0) && (
        <div className={card}>
          <div className="text-[14px] font-semibold text-[#F2F3F5] mb-2">Regras e substituições</div>
          <ul className="space-y-1 text-[13px] text-[#C9CED6] list-disc list-inside">{diet.notes.map(n => <li key={n}>{n}</li>)}</ul>
          {diet.subs.length > 0 && <div className="mt-3 space-y-1">{diet.subs.map(s => <div key={s.theme} className="text-[13px]"><b className="text-[#F2F3F5]">{s.theme}:</b> <span className="text-[#C9CED6]">{s.text}</span></div>)}</div>}
        </div>
      )}
    </div>
  );
}

function Calculator({ diet, lastWeight, goalWeight }: { diet: DietPlan; lastWeight?: number; goalWeight?: number }) {
  const [p, setP] = useState<DietProfile>({ ...diet.profile, weightKg: lastWeight ? Math.round(lastWeight * 10) / 10 : diet.profile.weightKg });
  const [useOverride, setUseOverride] = useState(!!diet.profile.tmbOverride);
  const eff: DietProfile = { ...p, tmbOverride: useOverride ? p.tmbOverride : undefined };
  const r = calcTargets(eff);
  const set = (k: keyof DietProfile, v: string) => setP({ ...p, [k]: k === 'sex' ? (v as 'M' | 'F') : num(v) });
  const fld = (label: string, k: keyof DietProfile) => (<div><label className={lbl}>{label}</label><input className={inp} inputMode="decimal" value={String(p[k] ?? '')} onChange={e => set(k, e.target.value)} /></div>);
  return (
    <div className={`${card} space-y-3`}>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={lbl}>Sexo</label><select className={inp} value={p.sex} onChange={e => set('sex', e.target.value)}><option value="M">Masculino</option><option value="F">Feminino</option></select></div>
        {fld('Idade (anos)', 'age')}{fld('Altura (cm)', 'heightCm')}{fld('Peso (kg)', 'weightKg')}
        {fld('Fator de atividade', 'activity')}{fld('Ajuste de calorias (kcal)', 'adjustKcal')}
        {fld('Proteína (g/kg)', 'proteinPerKg')}{fld('Gordura (% das kcal)', 'fatPct')}
      </div>
      <label className="flex items-center gap-2 text-[12px] text-[#9AA1AD]"><input type="checkbox" checked={useOverride} onChange={e => setUseOverride(e.target.checked)} /> Usar TMB medida (bioimpedância)</label>
      {useOverride && fld('TMB medida (kcal)', 'tmbOverride')}
      <div className="bg-[#0F1115] rounded-[12px] p-3 text-[13px] text-[#F2F3F5] space-y-1">
        <div>TMB: <b>{r.tmb}</b> kcal{!useOverride ? ` (Mifflin-St Jeor: ${tmbMifflin(p)})` : ''} · Gasto total: <b>{r.tdee}</b> kcal</div>
        <div>Meta: <b>{r.kcal} kcal</b> · Proteína <b>{r.p} g</b> · Carboidrato <b>{r.c} g</b> · Gordura <b>{r.f} g</b></div>
        {goalWeight ? <div className="text-[#9AA1AD]">Peso-alvo do programa: {f1(goalWeight)} kg</div> : null}
      </div>
      <p className="text-[12px] text-[#6B7280]">As refeições do cardápio não mudam sozinhas. Se a meta ficar longe do cardápio, troque as refeições por opções maiores ou menores.</p>
      <button className={btnP} onClick={() => saveFit('diet', { ...diet, profile: eff, training: { kcal: r.kcal, p: r.p, c: r.c, f: r.f }, updatedAt: Date.now() })}>Aplicar como meta do dia de treino</button>
    </div>
  );
}

/* ====================== EVOLUÇÃO ====================== */
const MEASURE_SLOTS = (program?: Program): { id: string; label: string }[] => {
  if (program?.key === 'elainne') return [{ id: 'inicio', label: 'Início' }, { id: 's4', label: 'Semana 4' }, { id: 's8', label: 'Semana 8' }, { id: 's12', label: 'Semana 12' }];
  return [{ id: 'base', label: 'Base (jun/2026)' }, { id: 'm1', label: '4 semanas' }, { id: 'm2', label: '8 semanas' }, { id: 'm3', label: '12 semanas' }, { id: 'm4', label: '16 semanas' }];
};

function Chart({ pts, goal }: { pts: { x: string; y: number }[]; goal?: number }) {
  if (pts.length < 2) return <div className="text-[13px] text-[#6B7280]">O gráfico aparece com pelo menos 2 semanas de dados.</div>;
  const W = 320, Hh = 130, pad = 22;
  const ys = pts.map(p => p.y).concat(goal ? [goal] : []);
  const lo = Math.min(...ys) - 0.3, hi = Math.max(...ys) + 0.3;
  const X = (i: number) => pad + (i * (W - pad * 2)) / (pts.length - 1);
  const Y = (v: number) => Hh - pad - ((v - lo) / (hi - lo)) * (Hh - pad * 2);
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} className="w-full">
      {goal ? <><line x1={pad} x2={W - pad} y1={Y(goal)} y2={Y(goal)} stroke="#F59E0B" strokeDasharray="4 4" strokeWidth="1" /><text x={W - pad} y={Y(goal) - 3} fill="#F59E0B" fontSize="9" textAnchor="end">meta {f1(goal)}</text></> : null}
      <polyline fill="none" stroke="#7C6CFF" strokeWidth="2" points={pts.map((p, i) => `${X(i)},${Y(p.y)}`).join(' ')} />
      {pts.map((p, i) => <g key={p.x}><circle cx={X(i)} cy={Y(p.y)} r="3" fill="#7C6CFF" />{(i === 0 || i === pts.length - 1 || pts.length <= 6) && <text x={X(i)} y={Y(p.y) - 6} fill="#F2F3F5" fontSize="9" textAnchor="middle">{f1(p.y)}</text>}<text x={X(i)} y={Hh - 6} fill="#6B7280" fontSize="8" textAnchor="middle">{i % Math.ceil(pts.length / 6) === 0 ? fmtShort(p.x) : ''}</text></g>)}
    </svg>
  );
}

export function ProgressView({ weightHistory, onAddWeight }: { weightHistory: WeightEntry[]; onAddWeight: (weight: number, note: string, timestamp?: number) => void }) {
  const { program, diet, measures } = useFit();
  const [w, setW] = useState('');
  const means = useMemo(() => weeklyMeans(weightHistory), [weightHistory]);
  const last = means[means.length - 1];
  const first = means[0];
  const goal = program?.goalWeightKg;
  const adj = diet ? suggestAdjust(means, diet.rule) : null;
  const recent = [...weightHistory].sort((a, b) => b.timestamp - a.timestamp).slice(0, 6);
  const weekStart = mondayOf(todayISO());
  const thisWeekCount = weightHistory.filter(x => mondayOf(toISO(new Date(x.timestamp))) === weekStart).length;
  const slots = MEASURE_SLOTS(program);
  const [edit, setEdit] = useState<string | null>(null);
  const [mf, setMf] = useState<Record<string, string>>({});
  const fields: [keyof Measure, string][] = [['weightKg', 'Peso (kg)'], ['arm', 'Braço (cm)'], ['waist', 'Cintura (cm)'], ['hip', 'Quadril (cm)'], ['thigh', 'Coxa (cm)'], ['fatPct', '% gordura'], ['leanKg', 'Massa magra (kg)']];

  return (
    <div className="space-y-4 max-w-3xl">
      <div><H>Evolução</H><Sub>Pesagem 3x por semana, em jejum. O app calcula a média semanal e a variação.</Sub></div>

      <div className={`${card} space-y-3`}>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div><div className="text-[11px] text-[#9AA1AD]">Média atual</div><div className="text-[20px] font-semibold text-[#F2F3F5]">{last ? f1(last.mean) : '--'}</div></div>
          <div><div className="text-[11px] text-[#9AA1AD]">Variação semanal</div><div className="text-[20px] font-semibold text-[#F2F3F5]">{last?.delta != null ? `${last.delta > 0 ? '+' : ''}${f1(last.delta)}` : '--'}</div></div>
          <div><div className="text-[11px] text-[#9AA1AD]">Desde o início</div><div className="text-[20px] font-semibold text-[#F2F3F5]">{last && first ? `${last.mean - first.mean > 0 ? '+' : ''}${f1(last.mean - first.mean)}` : '--'}</div></div>
        </div>
        <Chart pts={means.slice(-12).map(m => ({ x: m.weekStart, y: Math.round(m.mean * 100) / 100 }))} goal={goal} />
        <div className="flex gap-2 items-end">
          <div className="flex-1"><label className={lbl}>Pesagem de hoje (kg) · {thisWeekCount} de 3 nesta semana</label><input className={inp} inputMode="decimal" value={w} onChange={e => setW(e.target.value)} placeholder="ex.: 64,3" /></div>
          <button className={btnP} onClick={() => { const v = num(w); if (v > 20 && v < 300) { onAddWeight(v, 'Pesagem em jejum'); setW(''); } }}>Salvar</button>
        </div>
        {recent.length > 0 && <div className="text-[12px] text-[#6B7280]">Últimas: {recent.map(r => `${fmtShort(toISO(new Date(r.timestamp)))} ${f1(r.weight)}`).join(' · ')}</div>}
      </div>

      {adj && <div className={card}><div className="text-[14px] font-semibold text-[#F2F3F5]">Recomendação da semana</div><p className="text-[13px] text-[#C9CED6] mt-1">{adj.msg}</p></div>}

      {means.length > 0 && (
        <div className={card}>
          <div className="text-[14px] font-semibold text-[#F2F3F5] mb-2">Médias por semana</div>
          <div className="space-y-1">
            {[...means].reverse().slice(0, 12).map(m => (
              <div key={m.weekStart} className="flex justify-between text-[13px]"><span className="text-[#9AA1AD]">Semana de {fmtShort(m.weekStart)} ({m.count} pesagens)</span><span className="text-[#F2F3F5]">{f1(m.mean)} kg{m.delta != null ? ` (${m.delta > 0 ? '+' : ''}${f1(m.delta)})` : ''}</span></div>
            ))}
          </div>
        </div>
      )}

      <div className={card}>
        <div className="text-[14px] font-semibold text-[#F2F3F5]">Medidas e bioimpedância</div>
        <Sub>A cada 4 semanas, com a mesma luz e a mesma pose nas fotos.</Sub>
        <div className="mt-2 space-y-2">
          {slots.map(s => {
            const m = measures?.[s.id];
            return (
              <div key={s.id} className="bg-[#0F1115] rounded-[12px] p-3">
                <div className="flex justify-between items-center">
                  <span className="text-[13px] font-medium text-[#F2F3F5]">{s.label}{m?.date ? ` · ${fmtBR(m.date)}` : ''}</span>
                  <button className="text-[12px] text-[#7C6CFF] cursor-pointer" onClick={() => { setEdit(edit === s.id ? null : s.id); setMf(Object.fromEntries(fields.map(([k]) => [k, m?.[k] != null ? String(m[k]) : '']))); }}>{edit === s.id ? 'Fechar' : m ? 'Editar' : 'Preencher'}</button>
                </div>
                {m && edit !== s.id && <div className="text-[12px] text-[#9AA1AD] mt-1">{fields.filter(([k]) => m[k] != null).map(([k, l]) => `${l.replace(/ \(.*\)/, '')} ${f1(Number(m[k]))}`).join(' · ')}</div>}
                {edit === s.id && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {fields.map(([k, l]) => (<div key={k}><label className={lbl}>{l}</label><input className={inp} inputMode="decimal" value={mf[k] || ''} onChange={e => setMf({ ...mf, [k]: e.target.value })} /></div>))}
                    <div className="col-span-2"><button className={btnP} onClick={() => {
                      const out: Measure = { label: s.label, date: todayISO() };
                      fields.forEach(([k]) => { const v = mf[k]; if (v && num(v) > 0) (out as unknown as Record<string, number>)[k] = num(v); });
                      saveFitEntry('measures', s.id, out); setEdit(null);
                    }}>Salvar medidas</button></div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
