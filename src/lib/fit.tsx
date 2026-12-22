/**
 * Módulos de Programa (prazos), Cardio, Dieta (macros) e Evolução.
 * Dados salvos no documento users/{uid} (campos: program, diet, cardioPlan, dietLog, cardioLog, measures).
 */
import { useSyncExternalStore } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { db, auth } from './firebase';
import type { WeightEntry, Exercise, WorkoutRoutine } from '../types';

/* ---------- Tipos ---------- */
export interface Macros { kcal: number; p: number; c: number; f: number }
export interface MealOption { label: string; text: string; kcal: number; p: number }
export interface Meal { id: string; name: string; time: string; text: string; kcal: number; p: number; c: number; f: number; options?: MealOption[] }
export interface DietProfile {
  sex: 'M' | 'F'; age: number; heightCm: number; weightKg: number;
  activity: number; adjustKcal: number; proteinPerKg: number; fatPct: number; tmbOverride?: number;
}
export interface AdjustRule { kind: 'recomp' | 'loss'; text: string }
export interface DietPlan {
  name: string; profile: DietProfile;
  training: Macros; rest: Macros | null; restSkip: string[];
  meals: Meal[]; notes: string[]; subs: { theme: string; text: string }[];
  rule: AdjustRule; waterL: string; updatedAt: number;
}
export interface DietDay { done?: string[]; picks?: Record<string, string>; free?: boolean }

export interface CardioInterval { warmMin: number; reps: number; workSec: number; restSec: number; workKmh: number; restKmh: number; coolMin: number }
export interface CardioSession {
  id: string; dayOfWeek: number; title: string; modality: string; minutes: number;
  speedKmh?: number; inclinePct?: number; detail: string; interval?: CardioInterval;
}
export interface CardioWeek { n: number; note?: string; sessions: CardioSession[] }
export interface CardioPlan { name: string; startDate: string; weeks: CardioWeek[]; extra: CardioSession[]; updatedAt: number }
export interface CardioDone { minutes: number; modality: string; rpe: number; notes?: string; sessionId?: string }

export interface Phase { name: string; start: string; end: string; goal: string }
export interface Milestone { id: string; date: string; label: string; kind: 'teste' | 'medida' | 'prova' | 'ajuste'; target?: string }
export interface Program {
  key: 'glaydson' | 'elainne' | 'custom'; name: string; objective: string;
  startDate: string; endDate: string; phases: Phase[]; milestones: Milestone[];
  goalWeightKg?: number; updatedAt: number;
}
export interface Measure { label: string; date?: string; arm?: number; waist?: number; hip?: number; thigh?: number; fatPct?: number; leanKg?: number; weightKg?: number; note?: string }

export interface FitData {
  program?: Program; diet?: DietPlan; cardioPlan?: CardioPlan;
  dietLog?: Record<string, DietDay>; cardioLog?: Record<string, CardioDone[]>; measures?: Record<string, Measure>;
}

/* ---------- Datas ---------- */
export const pad = (n: number) => String(n).padStart(2, '0');
export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseISO = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
export const todayISO = () => toISO(new Date());
export const addDays = (iso: string, n: number) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
export const daysBetween = (a: string, b: string) => Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000);
export const mondayOf = (iso: string) => { const d = parseISO(iso); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return toISO(d); };
export const fmtBR = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
export const fmtShort = (iso: string) => { const [, m, d] = iso.split('-'); return `${d}/${m}`; };
export const DAY_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const DAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const weekNumberOf = (startDate: string, iso: string) => Math.floor(daysBetween(mondayOf(startDate), iso) / 7) + 1;

/* ---------- Cálculos de nutrição ---------- */
export const tmbMifflin = (p: Pick<DietProfile, 'sex' | 'age' | 'heightCm' | 'weightKg'>) =>
  Math.round(10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'M' ? 5 : -161));
export const calcTargets = (p: DietProfile): Macros & { tmb: number; tdee: number } => {
  const tmb = p.tmbOverride && p.tmbOverride > 0 ? p.tmbOverride : tmbMifflin(p);
  const tdee = Math.round(tmb * p.activity);
  const kcal = Math.round((tdee + p.adjustKcal) / 5) * 5;
  const pr = Math.round(p.proteinPerKg * p.weightKg);
  const f = Math.round((kcal * p.fatPct) / 100 / 9);
  const c = Math.max(0, Math.round((kcal - pr * 4 - f * 9) / 4));
  return { kcal, p: pr, c, f, tmb, tdee };
};
export const sumMeals = (meals: Meal[]): Macros => ({
  kcal: Math.round(meals.reduce((a, m) => a + m.kcal, 0)),
  p: Math.round(meals.reduce((a, m) => a + m.p, 0)),
  c: Math.round(meals.reduce((a, m) => a + m.c, 0)),
  f: Math.round(meals.reduce((a, m) => a + m.f, 0)),
});

export interface WeekMean { weekStart: string; mean: number; count: number; delta: number | null }
export const weeklyMeans = (weights: WeightEntry[]): WeekMean[] => {
  const by = new Map<string, number[]>();
  [...weights].sort((a, b) => a.timestamp - b.timestamp).forEach(w => {
    const k = mondayOf(toISO(new Date(w.timestamp)));
    by.set(k, [...(by.get(k) || []), w.weight]);
  });
  const out: WeekMean[] = [];
  [...by.keys()].sort().forEach(k => {
    const arr = by.get(k)!;
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const prev = out[out.length - 1];
    out.push({ weekStart: k, mean, count: arr.length, delta: prev && daysBetween(prev.weekStart, k) === 7 ? mean - prev.mean : null });
  });
  return out;
};
const br = (n: number) => n.toFixed(2).replace('.', ',');
export const suggestAdjust = (means: WeekMean[], rule: AdjustRule): { delta: number; msg: string } => {
  const last = means[means.length - 1];
  if (!last) return { delta: 0, msg: 'Sem pesagens. Registre 3 pesagens por semana, em jejum.' };
  const age = daysBetween(last.weekStart, todayISO());
  if (age > 13) return { delta: 0, msg: `Última semana com pesagem: ${fmtShort(last.weekStart)}. Faça 3 pesagens em jejum nesta semana para recalcular o ajuste.` };
  const prev = means[means.length - 2];
  const ok = (m?: WeekMean) => !!m && m.count >= 2;
  if (!ok(last) || !ok(prev) || last.delta == null) return { delta: 0, msg: 'Para ajustar, preciso de 2 semanas seguidas com pelo menos 2 pesagens cada (ideal: 3).' };
  const d = last.delta;
  if (rule.kind === 'recomp') {
    if (d > 0.3) return { delta: -125, msg: `Média subiu ${br(d)} kg na semana. Tirar 100 a 150 kcal (carboidrato do lanche da noite).` };
    if (d < 0) return { delta: 150, msg: `Média caiu ${br(Math.abs(d))} kg. Subir cerca de 150 kcal e evitar déficit prolongado.` };
    return { delta: 0, msg: 'Peso estável (variação até +0,3 kg). Manter as calorias.' };
  }
  if (d < -0.5) return { delta: 100, msg: `Perda de ${br(Math.abs(d))} kg na semana é rápida demais. Subir cerca de 100 kcal.` };
  const p2 = means[means.length - 3];
  if (ok(p2) && prev.delta != null && last.mean >= p2.mean) return { delta: -125, msg: 'A média não caiu em 2 semanas. Tirar 100 a 150 kcal (azeite e 20 g de queijo) ou subir 5 a 10 min de cardio.' };
  return { delta: 0, msg: 'Ritmo adequado. Manter o plano.' };
};

/* ---------- Store (módulo) ---------- */
const LS = 'hevyfit_fit_v1';
let state: FitData = (() => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; } })();
const subs = new Set<() => void>();
const emit = () => { try { localStorage.setItem(LS, JSON.stringify(state)); } catch { /* ignore */ } subs.forEach(f => f()); };
const KEYS: (keyof FitData)[] = ['program', 'diet', 'cardioPlan', 'dietLog', 'cardioLog', 'measures'];
export const applyFitSnapshot = (data: Record<string, unknown>) => {
  let changed = false;
  const next: FitData = { ...state };
  KEYS.forEach(k => { if (data[k] !== undefined) { (next as Record<string, unknown>)[k] = data[k]; changed = true; } });
  if (changed) { state = next; emit(); }
};
export const resetFit = () => { state = {}; emit(); };
export const useFit = (): FitData => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
const clean = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export async function saveFit<K extends keyof FitData>(key: K, value: NonNullable<FitData[K]>) {
  const v = clean(value);
  state = { ...state, [key]: v }; emit();
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try { await setDoc(doc(db, 'users', uid), { [key]: v }, { merge: true }); } catch (e) { console.error('Erro ao salvar', key, e); }
}
const timers: Record<string, ReturnType<typeof setTimeout>> = {};
/** Grava uma entrada de mapa (ex.: dietLog[data]) com atraso de 1,5 s para poupar gravações. */
export function saveFitEntry<K extends 'dietLog' | 'cardioLog' | 'measures'>(key: K, sub: string, value: NonNullable<FitData[K]>[string]) {
  const v = clean(value);
  state = { ...state, [key]: { ...(state[key] || {}), [sub]: v } } as FitData; emit();
  const t = `${key}.${sub}`;
  clearTimeout(timers[t]);
  timers[t] = setTimeout(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try { await setDoc(doc(db, 'users', uid), { [key]: { [sub]: v } }, { merge: true }); } catch (e) { console.error('Erro ao salvar', t, e); }
  }, 1500);
}

/* ---------- Modelos: dieta ---------- */
const M = (id: string, name: string, time: string, text: string, kcal: number, p: number, c: number, f: number, opts: [string, string, number, number][] = []): Meal =>
  ({ id, name, time, text, kcal, p, c, f, options: opts.map(([label, text, kcal, p]) => ({ label, text, kcal, p })) });

export const DIET_GLAYDSON: DietPlan = {
  name: 'Recomposição sem corte (treino 6x + corrida)',
  profile: { sex: 'M', age: 30, heightCm: 175, weightKg: 64.4, activity: 1.6, adjustKcal: 0, proteinPerKg: 2.5, fatPct: 25, tmbOverride: 1551 },
  training: { kcal: 2480, p: 165, c: 280, f: 70 }, rest: { kcal: 2150, p: 157, c: 0, f: 0 }, restSkip: ['lancheTarde'],
  meals: [
    M('cafe', 'Café da manhã, pré-treino', '05:45', '2 ovos mexidos, 2 fatias de pão integral e 1 banana', 370, 18, 48.5, 12, [
      ['A', '1 pão francês, 2 ovos mexidos e 1 maçã', 356, 17], ['B', '130 g de cuscuz, 2 ovos mexidos e 1 banana', 387, 16], ['C', '40 g de aveia com 200 ml de leite semidesnatado, 1 banana e 1 ovo cozido', 421, 19]]),
    M('pos', 'Pós-treino', '08:00', 'Shake com 30 g de whey, 1 banana e 30 g de aveia, batido na água', 327, 29, 47, 4, [
      ['A', '2 fatias de pão de forma com 100 g de frango desfiado e 1 banana', 379, 37], ['B', '200 g de iogurte grego natural, 1 banana e 30 g de aveia', 401, 23], ['C', '30 g de whey e 1 pão francês com 1 colher de sopa de pasta de amendoim', 360, 32]]),
    M('almoco', 'Almoço', '12:30', '120 g de peito de frango grelhado, 180 g de arroz cozido, 80 g de feijão, salada à vontade e 10 ml de azeite', 572, 47, 61.4, 13.8, [
      ['A', '130 g de patinho grelhado, 180 g de arroz, 80 g de feijão, salada e 5 ml de azeite', 621, 56], ['B', '120 g de frango grelhado, 160 g de macarrão cozido com molho de tomate, 15 g de parmesão e 10 ml de azeite', 549, 50],
      ['C', '130 g de tilápia grelhada, 180 g de arroz, 80 g de feijão, salada e 15 ml de azeite', 592, 43], ['D (1x por semana)', '120 g de picanha grelhada, 180 g de arroz, 80 g de feijão e salada', 639, 43]]),
    M('lancheTarde', 'Lanche da tarde, pré-corrida', '16:30', '1 pão francês com 1 colher de sopa de pasta de amendoim e 1 banana', 330, 9.5, 52, 9, [
      ['A', '2 fatias de pão de forma com 1 colher de sopa de mel e 1 banana', 284, 5], ['B', '130 g de cuscuz, 1 ovo cozido e 1 banana', 312, 9], ['C', '1 pão francês com 1 colher de sopa de pasta de amendoim e 1 maçã', 296, 8]]),
    M('jantar', 'Jantar, pós-corrida', '20:30', '120 g de patinho grelhado, 120 g de arroz cozido, 100 g de batata-doce, legumes e 10 ml de azeite', 584, 47, 51.6, 18.8, [
      ['A', '120 g de frango grelhado, 150 g de arroz, 100 g de batata-doce, legumes e 10 ml de azeite', 550, 43], ['B', 'Omelete de 3 ovos com 80 g de frango desfiado e 20 g de queijo, 150 g de arroz e legumes', 610, 52],
      ['C', '120 g de carne moída magra, 150 g de macarrão cozido com molho de tomate e 20 g de parmesão', 550, 46], ['D (1x por semana)', '130 g de picanha grelhada, 120 g de arroz e 100 g de batata-doce', 608, 41]]),
    M('ceia', 'Ceia', '22:30', '150 g de iogurte grego natural, 1 maçã e 15 g de castanha-do-pará', 299, 15.5, 21, 14, [
      ['A', '150 g de iogurte grego natural, 1 banana e 1 colher de chá de pasta de amendoim', 295, 16], ['B', '2 fatias de pão de forma com 40 g de queijo coalho', 262, 13],
      ['C', '30 g de whey, 1 maçã e 15 g de castanha-do-pará', 274, 26], ['D', '100 g de cuscuz e 2 ovos', 263, 14]]),
  ],
  notes: [
    'Valores aproximados, com os pesos dos alimentos já prontos (grelhados ou cozidos).',
    'Domingo (descanso): pular o lanche pré-corrida e manter o resto. Total cerca de 2.150 kcal e 157 g de proteína.',
    'Água: 3 a 3,5 litros por dia, mais nos dias de corrida.',
    'Lanche pré-corrida de 60 a 90 min antes da corrida; jantar logo depois.',
    'Nas terças (intervalado), garantir o carboidrato do almoço e do pré-corrida.',
    'Trocar uma refeição por vez, no mesmo horário. Cada opção fica a até uns 60 kcal da base.',
    'Estratégia: recomposição sem corte (SHBG elevada piora com déficit crônico). Proteína ~2,5 g/kg, gordura no mínimo 25% das kcal, carboidrato no restante, concentrado em volta do treino.',
  ],
  subs: [],
  rule: { kind: 'recomp', text: 'Pesar em jejum 3x por semana e olhar a média. Subiu mais de 0,3 kg/semana: tirar 100 a 150 kcal. Caiu: subir 150 kcal. Evitar déficit prolongado.' },
  waterL: '3 a 3,5 L', updatedAt: 0,
};

export const DIET_ELAINNE: DietPlan = {
  name: 'Recomposição (52 a 53 kg)',
  profile: { sex: 'F', age: 28, heightCm: 157, weightKg: 54, activity: 1.37, adjustKcal: 0, proteinPerKg: 2.6, fatPct: 27 },
  training: { kcal: 1670, p: 140, c: 155, f: 50 }, rest: null, restSkip: [],
  meals: [
    M('cafe', 'Café da manhã', '07:00', '1 pão francês (50 g), 2 ovos mexidos, 20 g de mussarela e café sem açúcar', 366, 21, 29, 16.5, [
      ['A', '2 fatias de pão de forma, 2 ovos mexidos e 20 g de mussarela', 346, 22], ['B', '130 g de cuscuz, 2 ovos mexidos e 20 g de mussarela', 363, 21],
      ['C', '1 pão francês com 40 g de frango desfiado, 20 g de mussarela e 1 maçã', 336, 21], ['D', '130 g de cuscuz, 2 ovos e 30 g de queijo coalho', 397, 23]]),
    M('lancheManha', 'Lanche da manhã', '10:00', '1 banana e 30 g de whey na água', 210, 24, 26, 1.5, [
      ['A', '2 fatias de pão de forma com 60 g de frango desfiado', 225, 24], ['B', '2 ovos cozidos e 1 fruta', 206, 12], ['C', '170 g de iogurte grego natural e 1 maçã', 226, 15], ['D', '1 banana e 30 g de whey com 100 g de iogurte grego', 300, 33]]),
    M('almoco', 'Almoço', '12:30', '120 g de peito de frango grelhado, 150 g de cuscuz e 1 colher de chá de azeite (+ brócolis, cenoura, ervilha ou milho)', 406, 42, 37.5, 9, [
      ['A', '110 g de patinho grelhado e 130 g de cuscuz', 388, 43], ['B', '120 g de frango grelhado, 110 g de arroz cozido e 1 colher de chá de azeite', 377, 41],
      ['C', '110 g de coxão mole cozido e 100 g de arroz cozido', 369, 38], ['D (1x por semana)', '100 g de picanha grelhada e 100 g de arroz cozido', 418, 31]]),
    M('lancheTarde', 'Lanche da tarde (pré-treino)', '17:30', '2 fatias de pão de forma e 20 g de queijo do reino', 200, 10, 24.4, 7, [
      ['A', '1 pão francês (50 g) com 20 g de mussarela', 216, 9], ['B', '1 banana e 100 g de iogurte grego natural', 189, 9], ['C', '2 fatias de pão de forma com 40 g de frango desfiado', 194, 17], ['D', '100 g de cuscuz e 1 ovo cozido', 188, 8]]),
    M('jantar', 'Jantar (pós-treino)', '20:30', '100 g de patinho grelhado e 100 g de cuscuz (+ brócolis, cenoura, ervilha ou milho)', 332, 38, 25, 7.7, [
      ['A', '120 g de peito de frango grelhado e 100 g de cuscuz', 304, 40], ['B', '100 g de patinho grelhado e 90 g de arroz cozido', 334, 38],
      ['C', 'Omelete de 2 ovos com 80 g de frango desfiado e 100 g de cuscuz', 390, 40], ['D', '100 g de coxão mole cozido e 100 g de cuscuz', 332, 34], ['E (1x por semana)', '100 g de picanha grelhada e 100 g de cuscuz', 403, 31]]),
    M('ceia', 'Ceia', '22:30', '30 g de queijo coalho e 1 maçã', 156, 7, 15, 7.5, [
      ['A', '120 g de iogurte grego natural e 1 fruta', 176, 11], ['B', '20 g de mussarela e 1 maçã', 122, 5], ['C', '1 banana e 1 ovo cozido', 164, 6], ['D', '1 fatia de pão de forma com 20 g de queijo do reino', 135, 5]]),
  ],
  notes: [
    'Meta provisória: ajustar após a bioimpedância de 23/12.',
    'Pesos dos alimentos já prontos. Vegetais (25 a 70 kcal por porção de 80 a 100 g) não entram na conta.',
    'Água: cerca de 2 litros por dia. Uma refeição livre por semana, sem compensar depois.',
    'Trocar apenas uma refeição por vez, dentro do mesmo horário.',
    'Restrições: sem feijão e sem verduras. Só brócolis, cenoura, ervilha e milho (80 a 100 g no almoço e no jantar).',
    'Fibras: 2 a 3 frutas por dia.',
  ],
  subs: [
    { theme: 'Carnes', text: 'Peito de frango, patinho e coxão mole, na mesma quantidade. Picanha (100 g tem cerca de 290 kcal) entra 1 vez por semana no lugar do patinho do jantar.' },
    { theme: 'Carboidratos', text: '130 g de cuscuz equivalem a 1 pão francês e a cerca de 110 g de arroz cozido.' },
    { theme: 'Queijos', text: '20 g de mussarela, de queijo do reino ou de coalho se equivalem nas calorias.' },
    { theme: 'Sem ovo', text: 'Trocar por 60 g de frango desfiado com 20 g de queijo no café.' },
    { theme: 'Sem whey', text: '1 sanduíche de 2 fatias de pão de forma com 60 g de frango desfiado, ou iogurte.' },
  ],
  rule: { kind: 'loss', text: 'Pesar 3x por semana, em jejum. Se a média não cair em 2 semanas, tirar 100 a 150 kcal (azeite e 20 g de queijo). Se cair mais de 0,5 kg por semana, subir 100 kcal.' },
  waterL: '2 L', updatedAt: 0,
};

/* ---------- Modelo: cardio da Elainne (12 semanas) ---------- */
const E_WED: [number, number, number, string?][] = [ // minutos, km/h, incl
  [30, 5.5, 6], [30, 5.5, 6], [35, 6.0, 6], [25, 5.5, 6], [40, 6.0, 7], [40, 6.0, 7], [40, 6.0, 7], [28, 6.0, 7], [45, 6.0, 8], [45, 6.0, 8], [45, 6.0, 8], [30, 6.0, 7]];
const E_SAT_CONT = [40, 40, 45, 30];
const E_SAT_INT: [number, number, number][] = [[6, 8.0, 28], [7, 8.0, 31], [8, 8.0, 34], [5, 8.0, 25], [9, 8.5, 37], [10, 8.5, 40], [10, 8.5, 40], [6, 8.0, 28]];
export const buildCardioElainne = (startDate: string): CardioPlan => {
  const weeks: CardioWeek[] = [];
  for (let i = 0; i < 12; i++) {
    const n = i + 1;
    const deload = [4, 8, 12].includes(n);
    const w = E_WED[i];
    const sessions: CardioSession[] = [{
      id: `w${n}-qua`, dayOfWeek: 3, title: 'Cardio contínuo (esteira)', modality: 'Esteira', minutes: w[0], speedKmh: w[1], inclinePct: w[2],
      detail: `${w[0]} min contínuos a ${String(w[1]).replace('.', ',')} km/h com ${w[2]}% de inclinação. Ritmo de conversa (115 a 135 bpm), sem segurar no corrimão, tronco alto.`,
    }];
    if (n <= 4) {
      const m = E_SAT_CONT[i];
      sessions.push({ id: `w${n}-sab`, dayOfWeek: 6, title: 'Cardio contínuo (esteira)', modality: 'Esteira', minutes: m, speedKmh: n === 3 ? 6.0 : 5.5, inclinePct: 6, detail: `${m} min contínuos a ${n === 3 ? '6,0' : '5,5'} km/h com 6% de inclinação.` });
    } else {
      const [reps, kmh, total] = E_SAT_INT[n - 5];
      sessions.push({
        id: `w${n}-sab`, dayOfWeek: 6, title: 'Cardio intervalado (esteira)', modality: 'Esteira', minutes: total, inclinePct: 3,
        interval: { warmMin: 5, reps, workSec: 60, restSec: 120, workKmh: kmh, restKmh: 5.5, coolMin: 5 },
        detail: `5 min de aquecimento, ${reps}x (1 min a ${String(kmh).replace('.', ',')} km/h + 2 min a 5,5 km/h) e 5 min de volta à calma. Inclinação 3%. Se não conseguir trotar, usar 6,5 km/h de caminhada rápida nos tiros.`,
      });
    }
    weeks.push({ n, note: deload ? 'Semana de descarga (cerca de 30% menos)' : n === 1 ? 'Adaptação' : undefined, sessions });
  }
  return { name: 'Cardio 12 semanas (esteira)', startDate, weeks, extra: [], updatedAt: Date.now() };
};

/* ---------- Modelos: programas com prazos ---------- */
const ms = (id: string, date: string, label: string, kind: Milestone['kind'], target?: string): Milestone => ({ id, date, label, kind, target });
export const buildProgramGlaydson = (): Program => ({
  key: 'glaydson', name: 'Preparação TAF Polícia Civil PE', objective: 'Corrida de 12 min com 2.300 m (mínimo 2.200 m), salto 1,95 m, barras 8 (pronada) e natação 50 m abaixo de 65 s.',
  startDate: '2026-11-23', endDate: '2027-07-31', goalWeightKg: undefined, updatedAt: Date.now(),
  phases: [
    { name: '1. Base', start: '2026-11-23', end: '2026-12-20', goal: 'Base aeróbica e de força. Teste de 19/12: 2.183 m.' },
    { name: '2. Construção', start: '2026-12-21', end: '2027-02-01', goal: 'Subir velocidade média; reteste de 12 min na semana 7.' },
    { name: '3. Especificidade', start: '2027-02-01', end: '2027-02-28', goal: 'Ritmo de prova (10,8 a 11,5 km/h) e tiros longos.' },
    { name: '4. Polimento', start: '2027-03-01', end: '2027-03-14', goal: 'Simulado completo e afinação.' },
    { name: '5. Consolidação', start: '2027-03-15', end: '2027-05-30', goal: 'Manter 2.300 m, subir salto e barras, medir natação. Reteste a cada 4 semanas.' },
    { name: '6. Reta final', start: '2027-05-31', end: '2027-07-31', goal: 'Simulados quinzenais, taper na última semana.' },
  ],
  milestones: [
    ms('g1', '2027-01-04', 'Reteste corrida 12 min', 'teste', '≥ 2.200 m'),
    ms('g2', '2027-01-18', 'Medidas e bioimpedância (4 semanas)', 'medida'),
    ms('g3', '2027-02-01', 'Reavaliar salto, barras e corrida', 'teste', 'Corrida 2.250 m, salto 1,95 m'),
    ms('g4', '2027-03-01', 'Simulado completo do TAF', 'teste', 'Corrida 2.300 m, salto, barras, natação'),
    ms('g5', '2027-03-14', 'Fim do ciclo de 16 semanas: medidas e metas', 'medida'),
    ms('g6', '2027-04-12', 'Reteste corrida 12 min', 'teste', '≥ 2.300 m'),
    ms('g7', '2027-05-10', 'Reteste corrida 12 min + medidas', 'teste', '≥ 2.300 m'),
    ms('g8', '2027-06-07', 'Simulado completo do TAF', 'teste', 'Todas as provas'),
    ms('g9', '2027-07-05', 'Último simulado (taper depois)', 'teste', 'Todas as provas'),
    ms('g10', '2027-07-31', 'Prova do TAF', 'prova'),
  ],
});
export const buildProgramElainne = (startDate: string): Program => {
  const w = (n: number) => addDays(startDate, (n - 1) * 7);
  return {
    key: 'elainne', name: 'Recomposição corporal 12 semanas', objective: 'Chegar a cerca de 52 a 53 kg com mais massa magra: força 4x por semana, cardio 2x e dieta de 1.670 kcal.',
    startDate, endDate: addDays(startDate, 12 * 7 - 1), goalWeightKg: 52.5, updatedAt: Date.now(),
    phases: [
      { name: 'Semanas 1 a 4: adaptação', start: w(1), end: addDays(w(5), -1), goal: 'Aprender os movimentos, 2 séries na semana 1; semana 4 de descarga.' },
      { name: 'Semanas 5 a 8: progressão', start: w(5), end: addDays(w(9), -1), goal: 'Cardio intervalado aos sábados; semana 8 de descarga.' },
      { name: 'Semanas 9 a 12: consolidação', start: w(9), end: addDays(w(13), -1), goal: 'Maior volume de cardio; semana 12 de descarga e reavaliação final.' },
    ],
    milestones: [
      ms('e0', '2026-12-23', 'Bioimpedância inicial: ajustar meta de kcal', 'medida'),
      ms('e1', addDays(w(4), 6), 'Medidas e fotos (semana 4)', 'medida'),
      ms('e2', addDays(w(8), 6), 'Medidas e fotos (semana 8)', 'medida'),
      ms('e3', addDays(w(12), 6), 'Medidas, fotos e bioimpedância finais', 'medida', '≈ 52 a 53 kg'),
    ],
  };
};

/* ---------- Modelo: musculação da Elainne (4 sessões + abdômen) ---------- */
const EX = (id: string, name: string, targetMuscle: string, equipment: string): Exercise => ({ id, name, category: 'Hipertrofia', targetMuscle, equipment });
export const ELAINNE_EXERCISES: Exercise[] = [
  EX('el_dev_halter', 'Desenvolvimento com Halteres Sentado', 'Ombros', 'Halteres'),
  EX('el_supino_halter', 'Supino Reto com Halteres', 'Peito', 'Halteres'),
  EX('el_frances_uni', 'Tríceps Francês Unilateral', 'Tríceps', 'Halteres'),
  EX('el_crucifixo_inv', 'Crucifixo Inverso', 'Ombros Posterior', 'Halteres'),
  EX('el_pelvica', 'Elevação Pélvica com Barra', 'Glúteos', 'Barra'),
  EX('el_rdl', 'Levantamento Terra Romeno', 'Posterior de Coxa', 'Barra'),
  EX('el_goblet', 'Agachamento Goblet com Halter', 'Quadríceps', 'Halteres'),
  EX('el_abducao_cabo', 'Abdução de Quadril no Cabo', 'Glúteos', 'Cabo'),
  EX('el_elev_lat_cabo', 'Elevação Lateral no Cabo Unilateral', 'Ombros', 'Cabo'),
  EX('el_triceps_cabo_uni', 'Tríceps no Cabo Unilateral', 'Tríceps', 'Cabo'),
  EX('el_dead_bug', 'Dead Bug', 'Abdômen', 'Peso Corporal'),
  EX('el_sumo', 'Agachamento Sumô com Halter', 'Glúteos', 'Halteres'),
  EX('el_avanco', 'Avanço ou Step-up', 'Pernas', 'Halteres'),
  EX('el_ponte_uni', 'Ponte de Glúteo Unilateral', 'Glúteos', 'Peso Corporal'),
  EX('el_abd_polia', 'Abdominal na Polia', 'Abdômen', 'Cabo'),
];
type RX = [string, number, string, number];
const RT = (id: string, name: string, description: string, dayOfWeek: number, list: RX[]): WorkoutRoutine => ({
  id, name, description, dayOfWeek,
  exercises: list.map(([exerciseId, n, reps, rest]) => ({
    exerciseId, restTimer: rest,
    progressionNotes: 'Completou o topo das repetições em todas as séries: subir 1 a 2 kg.',
    observations: 'Semana 1: 2 séries e 3 repetições sobrando. Depois: terminar com 2 sobrando, sem ir à falha. Semanas 4, 8 e 12: cerca de 30% menos séries.',
    sets: Array.from({ length: n }, () => ({ weight: 0, reps, type: 'Trabalho' as const })),
  })),
});
export const buildRoutinesElainne = (): WorkoutRoutine[] => [
  RT('el_seg', 'Superior A: ombros e braços (Seg)', 'Segunda, cerca de 19:00. Aquecer 5 min na esteira ou bicicleta.', 1, [
    ['el_dev_halter', 3, '8-12', 150], ['lateral_raise', 4, '12-15', 75], ['tricep_pushdown', 3, '10-15', 75], ['el_supino_halter', 3, '8-12', 120],
    ['el_frances_uni', 3, '10-12', 75], ['barbell_curl', 2, '10-12', 75], ['face_pull', 3, '15', 60]]),
  RT('el_ter', 'Inferior A: glúteos e posterior (Ter)', 'Terça, cerca de 19:00. Aquecer 5 min na esteira ou bicicleta.', 2, [
    ['el_pelvica', 4, '8-12', 150], ['el_rdl', 3, '8-12', 150], ['el_goblet', 3, '10-12', 90], ['leg_curl', 3, '10-15', 75],
    ['el_abducao_cabo', 3, '12-15', 75], ['calf_raises', 3, '12-15', 60], ['plank', 3, '30-40 s', 60]]),
  RT('el_qua', 'Abdômen (Qua, depois do cardio)', 'Quarta à noite, junto com o cardio na esteira (aba Cardio).', 3, [
    ['plank', 3, '30-40 s', 60], ['el_dead_bug', 3, '8 por lado', 60], ['el_abd_polia', 3, '12-15', 60]]),
  RT('el_qui', 'Superior B: costas e braços (Qui)', 'Quinta, cerca de 19:00. Aquecer 5 min na esteira ou bicicleta.', 4, [
    ['lat_pulldown', 4, '8-12', 120], ['cable_row', 3, '10-12', 90], ['el_elev_lat_cabo', 3, '12-15', 60], ['el_triceps_cabo_uni', 3, '12-15', 60],
    ['hammer_curl', 2, '10-12', 60], ['el_crucifixo_inv', 3, '15', 60], ['el_dead_bug', 3, '8 por lado', 60]]),
  RT('el_sex', 'Inferior B: quadríceps e glúteos (Sex)', 'Sexta, cerca de 19:00. Aquecer 5 min na esteira ou bicicleta.', 5, [
    ['el_sumo', 4, '8-12', 150], ['el_avanco', 3, '10 por perna', 90], ['el_ponte_uni', 3, '10-12', 75], ['leg_extension', 3, '12-15', 75],
    ['el_abducao_cabo', 3, '15', 60], ['calf_raises', 3, '15', 60], ['el_abd_polia', 3, '12-15', 60]]),
];

/* ---------- Modelo: musculação do Glaydson (plano híbrido TAF, planilha nova: musculação de manhã todo dia, corrida à tarde/noite) ---------- */
type GRow = [string, string, string, string, Exercise['category'], number, string, number, number];
const GX = (r: GRow): Exercise => ({ id: r[0], name: r[1], targetMuscle: r[2], equipment: r[3], category: r[4] });
const GE: Record<string, GRow> = {
  // Segunda: Push
  elev_polia: ['hx_elev_polia', 'Elevação lateral na polia baixa', 'Ombros', 'Cabo', 'Hipertrofia', 4, '10-15', 60, 13],
  sup_inc: ['hx_sup_inc', 'Supino inclinado com halteres (30°)', 'Peito', 'Halteres', 'Hipertrofia', 4, '6-10', 90, 20],
  desenv: ['hx_desenv', 'Desenvolvimento com halteres sentado', 'Ombros', 'Halteres', 'Hipertrofia', 3, '8-10', 90, 13.5],
  voador: ['hx_voador', 'Peck deck (voador)', 'Peito', 'Máquina', 'Hipertrofia', 3, '12-15', 60, 35],
  elev_halt: ['hx_elev_halt', 'Elevação lateral com halter', 'Ombros', 'Halteres', 'Hipertrofia', 2, '15-20', 45, 10],
  tri_polia: ['hx_tri_polia', 'Tríceps na polia alta', 'Tríceps', 'Cabo', 'Hipertrofia', 3, '10-12', 60, 15],
  barra_leve: ['hx_barra_leve', 'Barra fixa pronada leve (técnica)', 'Costas', 'Peso corporal', 'Calistenia', 3, 'parar 3 antes da falha', 90, 0],
  salto_tec: ['hx_salto_tec', 'Salto técnico a 80%', 'Pernas', 'Peso corporal', 'Calistenia', 3, '3', 60, 0],
  pogo: ['hx_pogo', 'Pogo (pliometria reativa)', 'Panturrilhas', 'Peso corporal', 'Calistenia', 3, '10', 45, 0],
  // Terça: Pull
  barra_pron: ['hx_barra_pron', 'Barra fixa pronada (execução do edital)', 'Costas', 'Peso corporal', 'Calistenia', 4, '6-8', 120, 0],
  remada: ['hx_remada', 'Remada baixa na polia', 'Costas', 'Cabo', 'Hipertrofia', 3, '10-12', 90, 0],
  puxada: ['hx_puxada', 'Puxada na polia alta, pegada neutra', 'Costas', 'Cabo', 'Hipertrofia', 3, '10-12', 90, 0],
  cruc_inv: ['hx_cruc_inv', 'Crucifixo inverso no peck deck', 'Ombro posterior', 'Máquina', 'Hipertrofia', 4, '12-15', 60, 0],
  face: ['hx_face', 'Face pull na polia', 'Ombro posterior', 'Cabo', 'Hipertrofia', 3, '15', 60, 0],
  encolh: ['hx_encolh', 'Encolhimento com halteres', 'Trapézio', 'Halteres', 'Hipertrofia', 3, '12-15', 60, 16],
  rosca: ['hx_rosca', 'Rosca direta', 'Bíceps', 'Barra', 'Hipertrofia', 3, '8-12', 60, 13.5],
  // Quarta: Pernas e salto
  salto: ['hx_salto', 'Salto horizontal máximo', 'Pernas', 'Peso corporal', 'Calistenia', 5, '3', 90, 0],
  stepup: ['hx_stepup', 'Agachamento com halteres ou step-up no banco', 'Pernas', 'Halteres', 'Hipertrofia', 3, '8-10 por perna', 90, 0],
  rdl: ['hx_rdl', 'Levantamento terra romeno', 'Posterior de coxa', 'Barra', 'Força', 3, '8-10', 120, 16],
  hip: ['hx_hip', 'Elevação pélvica com barra', 'Glúteos', 'Barra', 'Hipertrofia', 3, '8-12', 90, 16],
  flexora: ['hx_flexora', 'Mesa flexora', 'Posterior de coxa', 'Máquina', 'Hipertrofia', 3, '10-12', 60, 10],
  extensora: ['hx_extensora', 'Cadeira extensora', 'Quadríceps', 'Máquina', 'Hipertrofia', 2, '12-15', 60, 35],
  pant: ['hx_pant', 'Panturrilha em pé unilateral', 'Panturrilhas', 'Halteres', 'Hipertrofia', 4, '12-15', 60, 16],
  // Quinta: Ombros
  elev_sent: ['hx_elev_sent', 'Elevação lateral sentado com halteres', 'Ombros', 'Halteres', 'Hipertrofia', 4, '12-20', 60, 8],
  elev_cabo_uni: ['hx_elev_cabo_uni', 'Elevação lateral unilateral no cabo', 'Ombros', 'Cabo', 'Hipertrofia', 3, '12-15', 60, 0],
  remada_alta: ['hx_remada_alta', 'Remada alta com barra, pegada aberta', 'Ombros', 'Barra', 'Hipertrofia', 3, '10-12', 90, 0],
  cruc_cabo: ['hx_cruc_cabo', 'Crucifixo inverso no cabo', 'Ombro posterior', 'Cabo', 'Hipertrofia', 3, '15', 60, 0],
  rosca_inv: ['hx_rosca_inv', 'Rosca inversa', 'Antebraço', 'Barra', 'Hipertrofia', 2, '12-15', 45, 0],
  // Sexta: Upper B
  barra_sup: ['hx_barra_sup', 'Barra fixa supinada', 'Costas', 'Peso corporal', 'Calistenia', 4, '6-8', 120, 0],
  sup_halt: ['hx_sup_halt', 'Supino com halteres', 'Peito', 'Halteres', 'Hipertrofia', 3, '8-12', 90, 0],
  elev_cabo: ['hx_elev_cabo', 'Elevação lateral no cabo', 'Ombros', 'Cabo', 'Hipertrofia', 3, '12-15', 60, 0],
  remada_uni: ['hx_remada_uni', 'Remada unilateral com halter', 'Costas', 'Halteres', 'Hipertrofia', 3, '10', 90, 20],
  voador2: ['hx_voador2', 'Peck deck (voador), pouco volume', 'Peito', 'Máquina', 'Hipertrofia', 2, '12-15', 60, 30],
  flexora_leve: ['hx_flexora_leve', 'Mesa flexora (carga leve)', 'Posterior de coxa', 'Máquina', 'Hipertrofia', 3, '10-12', 60, 0],
  ponte: ['hx_ponte', 'Ponte de glúteo', 'Glúteos', 'Peso corporal', 'Calistenia', 3, '12-15', 45, 0],
  // Sábado: Braços e core
  ss1: ['hx_ss1', 'Rosca direta + tríceps na polia alta (superset)', 'Braços', 'Barra e cabo', 'Hipertrofia', 4, '8-12 e 10-12', 90, 0],
  ss2: ['hx_ss2', 'Rosca inclinada + tríceps francês (superset)', 'Braços', 'Halteres', 'Hipertrofia', 3, '10-12 cada', 75, 0],
  ss3: ['hx_ss3', 'Rosca martelo + extensão de tríceps no cabo unilateral (superset)', 'Braços', 'Halteres e cabo', 'Hipertrofia', 3, '12-15 cada', 60, 0],
  mobil: ['hx_mobil', 'Mobilidade (torácica, quadril sem forçar a virilha, glúteo)', 'Corpo todo', 'Peso corporal', 'Calistenia', 1, '15 min', 0, 0],
  // Circuito abdominal (seg, qua, sex, sáb) e postura (diário)
  prancha: ['hx_prancha', 'Prancha', 'Abdômen', 'Peso corporal', 'Calistenia', 3, '30-45 s', 45, 0],
  dead_bug: ['hx_dead_bug', 'Dead bug', 'Abdômen', 'Peso corporal', 'Calistenia', 3, '8 por lado', 45, 0],
  pallof: ['hx_pallof', 'Pallof press no cabo', 'Abdômen', 'Cabo', 'Hipertrofia', 3, '12 por lado', 45, 10],
  abd_polia: ['hx_abd_polia', 'Abdominal na polia (ajoelhado)', 'Abdômen', 'Cabo', 'Hipertrofia', 3, '12-15', 45, 30],
  reverse: ['hx_reverse', 'Reverse crunch', 'Abdômen', 'Peso corporal', 'Calistenia', 3, '12-15', 45, 0],
  postura: ['hx_postura', 'Postura (chin tucks, wall angels, ponte, flexor de quadril)', 'Corpo todo', 'Peso corporal', 'Calistenia', 1, '10 min', 0, 0],
};
export const GLAYDSON_EXERCISES: Exercise[] = Object.values(GE).map(GX);
const gItem = (k: string) => {
  const r = GE[k];
  return { exerciseId: r[0], sets: Array.from({ length: r[5] }, () => ({ weight: r[8], reps: r[6], type: 'Trabalho' as const })), restTimer: r[7] };
};
const ABS = ['prancha', 'dead_bug', 'pallof', 'abd_polia', 'reverse'];
export const buildRoutinesGlaydson = (): WorkoutRoutine[] => [
  { id: 'hx_push', name: 'Push', description: 'Segunda, de manhã: peito e ombro lateral. Sem corrida hoje.', dayOfWeek: 1, exercises: ['elev_polia', 'sup_inc', 'desenv', 'voador', 'elev_halt', 'tri_polia', 'barra_leve', 'salto_tec', 'pogo'].map(gItem) },
  { id: 'hx_pull', name: 'Pull', description: 'Terça, de manhã: dorsal, ombro posterior e bíceps. À tarde ou à noite: corrida Q1.', dayOfWeek: 2, exercises: ['barra_pron', 'remada', 'puxada', 'cruc_inv', 'face', 'encolh', 'rosca'].map(gItem) },
  { id: 'hx_pernas', name: 'Pernas e Salto', description: 'Quarta, de manhã: salto máximo e pernas. Sem corrida hoje.', dayOfWeek: 3, exercises: ['salto', 'stepup', 'rdl', 'hip', 'flexora', 'extensora', 'pant'].map(gItem) },
  { id: 'hx_ombros', name: 'Ombros', description: 'Quinta, de manhã: sessão curta de ombros. À tarde ou à noite: corrida leve 25 min.', dayOfWeek: 4, exercises: ['elev_sent', 'elev_cabo_uni', 'remada_alta', 'cruc_cabo', 'rosca_inv'].map(gItem) },
  { id: 'hx_upper_b', name: 'Upper B', description: 'Sexta, de manhã: barra supinada, costas e posterior leve. Sem salto máximo.', dayOfWeek: 5, exercises: ['barra_sup', 'sup_halt', 'elev_cabo', 'remada_uni', 'voador2', 'flexora_leve', 'ponte', 'salto_tec'].map(gItem) },
  { id: 'hx_bracos', name: 'Braços e Core', description: 'Sábado, de manhã: braços em supersets e mobilidade. À tarde ou à noite: corrida Q2.', dayOfWeek: 6, exercises: ['ss1', 'ss2', 'ss3', 'mobil'].map(gItem) },
  { id: 'hx_abs', name: 'Circuito abdominal', description: '8 a 10 min. Segunda, quarta, sexta e sábado, no fim do treino.', dayOfWeek: null, exercises: ABS.map(gItem) },
  { id: 'hx_postura', name: 'Postura 10 min', description: 'Todos os dias: corretivo de ombro projetado, cabeça anteriorizada e lordose.', dayOfWeek: null, exercises: ['postura'].map(gItem) },
];
