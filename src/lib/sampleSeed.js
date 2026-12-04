import { addDays, dateKey, weekStart } from './dates'
import { DEFAULT_CATEGORIES } from './categories'
import { tr } from './i18n'

/**
 * 示例数据：供用户在「设置 → 本地数据」里一键载入体验界面，
 * 不在首次打开时强行塞进真实用户的空白日程里。
 */
export function buildSeed() {
  const now = new Date().toISOString()
  const categories = DEFAULT_CATEGORIES.map((c) => ({
    id: crypto.randomUUID(),
    is_active: true,
    is_fixed: c.name === 'Sleep' || c.name === 'Work',
    created_at: now,
    ...c,
  }))
  const catId = (name) => categories.find((c) => c.name === name)?.id ?? null

  const t = (data) => ({
    id: crypto.randomUUID(),
    priority: null,
    min_duration_minutes: null,
    max_duration_minutes: null,
    start_time: null,
    end_time: null,
    color: null,
    category_id: null,
    keep_in_todo: false,
    is_active: true,
    created_at: now,
    ...data,
  })

  const templates = [
    t({
      title: tr('上班'),
      type: 'event',
      recurrence: 'weekly',
      recurrence_days: [1, 2, 3, 4, 5],
      start_time: '09:30',
      end_time: '18:30',
      category_id: catId('Work'),
    }),
    t({
      title: tr('写周报'),
      type: 'event',
      recurrence: 'weekly',
      recurrence_days: [5],
      start_time: '17:00',
      end_time: '18:00',
      category_id: catId('Work'),
    }),
    t({
      title: tr('读书'),
      type: 'event',
      recurrence: 'weekly',
      recurrence_days: [2, 4, 6],
      start_time: '21:00',
      end_time: '22:00',
      category_id: catId('Study'),
    }),
    t({
      title: tr('交房租'),
      type: 'todo',
      priority: 'must',
      min_duration_minutes: 15,
      max_duration_minutes: 15,
      recurrence: 'monthly',
      recurrence_days: [1],
      category_id: catId('Daily life'),
    }),
    t({
      title: tr('购物'),
      type: 'todo',
      priority: 'optional',
      min_duration_minutes: 30,
      max_duration_minutes: 60,
      recurrence: 'weekly',
      recurrence_days: [2, 5],
      category_id: catId('Daily life'),
    }),
    // 习惯每天重复
    t({
      title: tr('运动'),
      type: 'habit',
      recurrence: 'weekly',
      recurrence_days: [1, 2, 3, 4, 5, 6, 7],
      category_id: catId('Health'),
    }),
    t({
      title: tr('早睡'),
      type: 'habit',
      recurrence: 'weekly',
      recurrence_days: [1, 2, 3, 4, 5, 6, 7],
      category_id: catId('Sleep'),
    }),
  ]

  const monday = weekStart(new Date())
  const sport = templates[templates.length - 2]
  const sleep = templates[templates.length - 1]

  return {
    categories,
    templates,
    schedule_entries: [],
    habits_log: [
      { id: crypto.randomUUID(), template_id: sleep.id, date: dateKey(monday), completion_pct: 100, note: tr('23:00 睡的') },
      { id: crypto.randomUUID(), template_id: sleep.id, date: dateKey(addDays(monday, 1)), completion_pct: 50, note: null },
      { id: crypto.randomUUID(), template_id: sport.id, date: dateKey(monday), completion_pct: 50, note: tr('只走了 20 分钟') },
    ],
    weekly_focus: [
      { id: crypto.randomUUID(), week_start_date: dateKey(monday), title: tr('睡眠'), priority_order: 1 },
      { id: crypto.randomUUID(), week_start_date: dateKey(monday), title: tr('运动'), priority_order: 2 },
    ],
    special_days: [
      { id: crypto.randomUUID(), date: dateKey(addDays(monday, 6)), label: tr('专注学习') },
    ],
    daily_rollup: [],
  }
}
