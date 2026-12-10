'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Sparkles, ArrowUpLeft, ArrowUpRight, RefreshCw, BookOpen, Target, TrendingUp, ClipboardCheck } from 'lucide-react';
import { aiRequest, type AiEvidence } from '@/lib/aiClient';
import { getStoredUserRole, resolveClientUserRole } from '@/lib/auth';
import { useLanguage } from '@/contexts/LanguageContext';
import AiStudyPlan from './AiStudyPlan';
import styles from './StudentAiInsight.module.css';
const normalized = (text: string) => text.normalize('NFKC').replace(/[\u064B-\u065F\u0670]/g, '').replace(/[أإآ]/g, 'ا').trim().toLowerCase();
const percent = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
export default function StudentAiInsight() {
  const { language } = useLanguage(); const ar = language === 'ar'; const txt = (a: string, b: string) => ar ? a : b;
  const [data, setData] = useState<{ insight: { evidence: AiEvidence; narrative?: string; generatedAt: string } } | null>(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [planOpen, setPlanOpen] = useState(false);
  useEffect(() => {
    let active = true;
    const storedRole = getStoredUserRole();
    if (storedRole && storedRole !== 'STUDENT') return;
    const load = async () => {
      const role = storedRole || await resolveClientUserRole();
      if (!active || role !== 'STUDENT') return;
      try {
        const value = await aiRequest('/student/insight');
        if (active) setData(value);
      } catch {}
    };
    void load();
    return () => { active = false; };
  }, []);
  if (!data?.insight?.evidence) return null;
  const evidence = data.insight.evidence, priorities = [...evidence.needsPractice].sort((a, b) => a.percent - b.percent);
  const focus = priorities[0], latest = evidence.recentExams[0];
  const related = focus && evidence.nextLessons.find(lesson => normalized(lesson.title).includes(normalized(focus.name)));
  const next = related || evidence.nextLessons[0], Arrow = ar ? ArrowUpLeft : ArrowUpRight;
  const prompt = focus ? txt(`ساعدني أراجع مهارة ${focus.name} بخطوات بسيطة ومثال مشابه، اعتمادًا على نتائجي المتاحة.`, `Help me practise ${focus.name} with simple steps and a similar example using my released results.`) : txt('اقترح لي خطوة مذاكرة واحدة مناسبة لدروسي وتقدّمي.', 'Suggest one next study step using my lessons and progress.');
  const assistantHref = `/assistant?prompt=${encodeURIComponent(prompt)}`;
  const skillRow = (skill: { name: string; percent: number; total?: number; evidenceLevel?: string }, strength = false) => <div className={styles.skill} key={skill.name} data-strength={strength}><div className={styles.skillLabel}><span>{skill.name}</span><bdi>{percent(skill.percent)}<small>%</small></bdi></div><div className={styles.track} role="meter" aria-label={skill.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(skill.percent)}><span style={{ width: `${percent(skill.percent)}%` }}/></div>{skill.evidenceLevel === 'LIMITED' && <small className={styles.limited}>{txt('مؤشر أولي · إجابات قليلة', 'Early indication · limited answers')}</small>}</div>;
  return <section className={styles.card} aria-label={txt('تحليل تقدّمك وخطة المذاكرة', 'Your learning insights and study plan')} dir={ar ? 'rtl' : 'ltr'}>
    <header className={styles.header}><div className={styles.identity}><span className={styles.spark}><Sparkles size={23}/></span><div><span className={styles.eyebrow}>{txt('مساعدك الدراسي', 'YOUR STUDY COMPANION')}</span><h2>{txt('خطوتك الجاية أوضح', 'A clearer next step')}</h2><p>{txt('من نتائجك إلى خطة تقدر تبدأ بيها.', 'Turn your results into a step you can take.')}</p></div></div><Link href={assistantHref} className={styles.chatLink}>{txt('اسأل مساعدك', 'Ask your assistant')}<Arrow size={16}/></Link></header>
    <div className={styles.content}>
      <div className={styles.focus}><span className={styles.sectionLabel}><Target size={16}/>{focus ? txt('ابدأ من هنا', 'START HERE') : txt('خطوتك التالية', 'YOUR NEXT STEP')}</span><h3>{focus ? txt(`نراجع ${focus.name}؟`, `Let’s practise ${focus.name}`) : next ? next.title : txt('كل خطوة بتفرق', 'Every step counts')}</h3><p>{focus ? txt('المهارة دي تستحق شوية تدريب حسب إجاباتك المسجّلة. نبدأ بفكرة واحدة ومثال بسيط.', 'Your recorded answers suggest this skill could use practice. Start with one concept and a simple example.') : evidence.sampleSize === 0 ? txt('ابدأ بدرس مناسب ليك. بعد أول تقييم متاح، هنقدر نحدد أولوياتك بدقة أكتر.', 'Start with a lesson. Your first released assessment will help us identify your priorities.') : txt('كمّل التعلّم وخلّي مساعدك يختار معاك الخطوة المناسبة.', 'Keep learning and work with your assistant to choose a useful next step.')}</p>{focus && <div className={styles.focusEvidence}><span>{txt('دقة الإجابات في المهارة', 'Answer accuracy in this skill')}</span><strong><bdi>{percent(focus.percent)}%</bdi></strong>{focus.total != null && <small>{txt(`من ${focus.total} إجابات`, `From ${focus.total} answers`)}</small>}</div>}<Link className={styles.focusAction} href={related ? related.href : assistantHref}>{related ? txt('افتح درس المراجعة', 'Open the practice lesson') : txt('راجعها مع المساعد', 'Practise with your assistant')}<Arrow size={16}/></Link></div>
      <div className={styles.skills}><h3 className={styles.columnTitle}><TrendingUp size={17}/>{txt('صورة عن مستواك', 'Your learning snapshot')}</h3><span className={styles.groupTitle} data-tone="strength">{txt('بتعمل كويس في', 'YOU’RE DOING WELL IN')}</span>{evidence.strengths.length ? evidence.strengths.slice(0, 2).map(skill => skillRow(skill, true)) : <p className={styles.empty}>{txt('لسه بنجمع إجابات كفاية لتحديد نقاط قوتك.', 'More answers will help us identify your strengths.')}</p>}<span className={styles.groupTitle}>{txt('نركّز شوية على', 'LET’S PRACTISE')}</span>{priorities.length ? priorities.slice(0, 3).map(skill => skillRow(skill)) : <p className={styles.empty}>{txt('مفيش أولوية مراجعة واضحة من البيانات الحالية.', 'No clear practice priority in the current data.')}</p>}</div>
      <div className={styles.lessons}><h3 className={styles.columnTitle}><BookOpen size={17}/>{txt('كمّل رحلتك', 'Keep going')}</h3><p className={styles.columnHint}>{txt('دروس متاحة لم تكملها بعد', 'Available lessons you haven’t completed')}</p><div className={styles.lessonList}>{evidence.nextLessons.slice(0, 3).map(lesson => <Link href={lesson.href} className={styles.lesson} key={lesson.id}><span className={styles.lessonNumber}><BookOpen size={17}/></span><span className={styles.lessonText}><strong>{lesson.title}</strong><small>{lesson.courseTitle}</small></span><Arrow className={styles.lessonArrow} size={15}/></Link>)}</div>{!evidence.nextLessons.length && <p className={styles.empty}>{evidence.availableLessons ? txt('أنهيت الدروس الظاهرة في بياناتك. خطوة ممتازة!', 'You’ve completed the lessons in your current data. Well done!') : txt('دروسك هتظهر هنا بمجرد إتاحتها لحسابك.', 'Your lessons will appear here when they become available.')}</p>}<div className={styles.completion}><span>{txt('الدروس المكتملة', 'Lessons completed')}</span><strong><bdi>{evidence.completedLessons} / {evidence.availableLessons}</bdi></strong></div></div>
    </div>
    <footer className={styles.footer}><div className={styles.context}><ClipboardCheck size={17}/><div><p>{latest ? txt('آخر تقييم متاح', 'Latest released assessment') : txt('تقدّمك المسجّل', 'Your recorded progress')}{latest?.percentage != null && <bdi className={styles.latestScore}>{percent(latest.percentage)}%</bdi>}</p><span>{latest?.title || txt('لا توجد نتائج تقييم متاحة بعد', 'No released assessment results yet')}</span></div></div><button type="button" className={styles.generate} disabled={busy} aria-label={txt('حضّر لي خطة بالمساعد', 'Create my AI study plan')} onClick={async () => { setPlanOpen(true); setBusy(true); setError(''); try { setData(await aiRequest('/student/insight/analyze', { language })); setPlanOpen(true); } catch (cause: any) { setError(cause.message); } finally { setBusy(false); } }}><RefreshCw size={15} className={busy ? styles.spin : ''}/>{busy ? txt('بنجهّز خطتك…', 'Preparing your plan…') : txt('جهّز لي خطة مذاكرة', 'Build my study plan')}</button></footer>
    <AiStudyPlan narrative={data.insight.narrative} generatedAt={data.insight.generatedAt} busy={busy} expanded={planOpen} onToggle={() => setPlanOpen(value => !value)}/>
    <p className={styles.note}>{txt(`مبني على ${evidence.sampleSize} تقييمات متاحة. النسب تخص الإجابات المسجّلة، وبتتطور مع تدريبك.`, `Based on ${evidence.sampleSize} released assessments. Percentages reflect recorded answers and can change with practice.`)}</p>{error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}
