import { rowGone, storageFull } from './errors'

/**
 * 本地存储仓库：全部数据存进浏览器的 localStorage，不依赖任何后端或登录。
 *
 * 键名用 `weekly-planner:data`；如果之前在旧版的本地模式（`weekly-planner:mock`）
 * 下留过数据，首次启动时会自动迁过来，不丢记录。
 */
export const STORAGE_KEY = 'weekly-planner:data'
const LEGACY_KEY = 'weekly-planner:mock'
const STATS_START_KEY = 'weekly-planner:stats-start'

const TABLES = [
  'templates',
  'schedule_entries',
  'habits_log',
  'weekly_focus',
  'special_days',
  'categories',
  'daily_rollup',
]

const EMPTY = {
  templates: [],
  schedule_entries: [],
  habits_log: [],
  weekly_focus: [],
  special_days: [],
  categories: [],
  daily_rollup: [],
}

function normalize(raw) {
  const out = {}
  for (const table of TABLES) {
    out[table] = Array.isArray(raw?.[table]) ? raw[table] : []
  }
  return out
}

/**
 * 解包导入的备份 JSON。
 * 支持：
 * 1. 本应用导出的标准结构：{ app, version, data: { templates, ... }, prefs }
 * 2. 纯表集合对象：{ templates, schedule_entries, ... }
 * 3. Supabase SQL Editor 直接导出的 JSON：[{ jsonb_build_object: { app, data: ... } }]
 */
export function unwrapBackup(raw) {
  let node = raw
  if (Array.isArray(node) && node.length === 1 && node[0] && typeof node[0] === 'object') {
    node = node[0]
  }
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    const keys = Object.keys(node)
    if (keys.length === 1 && !TABLES.includes(keys[0]) && keys[0] !== 'data') {
      const inner = node[keys[0]]
      if (typeof inner === 'string') {
        try {
          node = JSON.parse(inner)
        } catch {
          return null
        }
      } else if (inner && typeof inner === 'object') {
        node = inner
      }
    }
  }
  if (!node || typeof node !== 'object' || Array.isArray(node)) return null
  const data = node.data && typeof node.data === 'object' ? node.data : node
  if (!TABLES.some((t) => Array.isArray(data[t]))) return null
  return { data, prefs: node.prefs ?? null }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return normalize(null)
    return normalize(JSON.parse(raw))
  } catch {
    return normalize(null)
  }
}

function save(db) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
  } catch (e) {
    if (e?.name === 'QuotaExceededError' || e?.code === 22 || e?.code === 1014) {
      throw storageFull()
    }
    throw e
  }
  return db
}

function mutate(fn) {
  const db = load()
  const result = fn(db)
  save(db)
  return result
}

const uid = () => crypto.randomUUID()
const inRange = (row, from, to) => row.date >= from && row.date <= to

/** 按 planned_start 升序排，没有计划时间的放后面（与原先数据库排序一致）。 */
function byPlannedStart(a, b) {
  if (a.planned_start == null && b.planned_start == null) return 0
  if (a.planned_start == null) return 1
  if (b.planned_start == null) return -1
  return String(a.planned_start).localeCompare(String(b.planned_start))
}

export function createLocalRepo() {
  // 平滑迁移旧版 `weekly-planner:mock` 的数据，避免升级后记录消失
  try {
    if (!localStorage.getItem(STORAGE_KEY)) {
      const legacy = localStorage.getItem(LEGACY_KEY)
      if (legacy) {
        const parsed = JSON.parse(legacy)
        if (parsed && typeof parsed === 'object') {
          save(normalize(parsed))
        }
      }
    }
  } catch {
    // 隐私模式或旧数据损坏时不阻断启动
  }

  return {
    mode: 'local',

    async listTemplates() {
      return load().templates
    },

    async createTemplate(data) {
      return mutate((db) => {
        // 带 id 就沿用 —— 撤销「删除」时要把原来那一行原样放回去
        const row = { created_at: new Date().toISOString(), ...data, id: data.id ?? uid() }
        db.templates.push(row)
        return row
      })
    },

    async updateTemplate(id, patch) {
      return mutate((db) => {
        const row = db.templates.find((t) => t.id === id)
        if (!row) throw rowGone('templates', id)
        Object.assign(row, patch)
        return row
      })
    },

    // 删模板之前得先把「会被连带带走的东西」捞出来，撤销时才放得回去
    async listHabitLogsByTemplate(templateId) {
      return load().habits_log.filter((h) => h.template_id === templateId)
    },

    async listEntriesByTemplate(templateId, fromDate) {
      return load().schedule_entries.filter(
        (e) => e.template_id === templateId && e.date >= fromDate && !e.deleted_at,
      )
    },

    async listEntryIdsByTemplate(templateId) {
      return load()
        .schedule_entries.filter((e) => e.template_id === templateId)
        .map((e) => e.id)
    },

    async restoreHabitLogs(rows) {
      if (!rows.length) return
      mutate((db) => {
        // 原样放回（连 id 一起），不然撤销出来的是另一批行
        db.habits_log.push(...rows.map((r) => ({ ...r })))
      })
    },

    async relinkEntries(ids, templateId) {
      if (!ids.length) return
      const set = new Set(ids)
      mutate((db) => {
        db.schedule_entries.forEach((e) => {
          if (set.has(e.id)) e.template_id = templateId
        })
      })
    },

    async deleteTemplate(id) {
      mutate((db) => {
        db.templates = db.templates.filter((t) => t.id !== id)
        db.habits_log = db.habits_log.filter((h) => h.template_id !== id)
        db.schedule_entries.forEach((e) => {
          if (e.template_id === id) e.template_id = null
        })
      })
    },

    async listEntries(from, to) {
      // 删掉的不出现在任何界面里
      return load()
        .schedule_entries.filter((e) => inRange(e, from, to) && !e.deleted_at)
        .sort(byPlannedStart)
    },

    /**
     * 生成器专用：这一段里**所有**条目的 (template_id, date)，含已删除的。
     * 只看没删的，墓碑那个坑就是空的，下次刷新又生成一条出来。
     */
    async listEntryKeys(from, to) {
      return load()
        .schedule_entries.filter((e) => inRange(e, from, to))
        .map((e) => ({ template_id: e.template_id, date: e.date }))
    },

    async createEntries(rows) {
      return mutate((db) => {
        // (template_id, date) 唯一 —— 重复生成时跳过已存在的。
        const seen = new Set(
          db.schedule_entries
            .filter((e) => e.template_id)
            .map((e) => `${e.template_id}|${e.date}`),
        )
        const added = []
        for (const row of rows) {
          const k = `${row.template_id}|${row.date}`
          if (row.template_id && seen.has(k)) continue
          seen.add(k)
          const entry = { created_at: new Date().toISOString(), ...row, id: row.id ?? uid() }
          db.schedule_entries.push(entry)
          added.push(entry)
        }
        return added
      })
    },

    /** 改模板时把已经生成的条目一起改（只动 fromDate 之后的）。 */
    async updateEntriesByTemplate(templateId, patch, fromDate) {
      mutate((db) => {
        db.schedule_entries.forEach((e) => {
          if (e.template_id === templateId && e.date >= fromDate) Object.assign(e, patch)
        })
      })
    },

    async updateEntry(id, patch) {
      return mutate((db) => {
        const row = db.schedule_entries.find((e) => e.id === id)
        if (!row) throw rowGone('schedule_entries', id)
        Object.assign(row, patch)
        return row
      })
    },

    /** 打墓碑而不是真删：保留 (template_id, date) 占位，防止刷新后被模板重新生成。 */
    async deleteEntry(id) {
      mutate((db) => {
        const row = db.schedule_entries.find((e) => e.id === id)
        if (row) row.deleted_at = new Date().toISOString()
      })
    },

    async restoreEntry(id) {
      mutate((db) => {
        const row = db.schedule_entries.find((e) => e.id === id)
        if (row) row.deleted_at = null
      })
    },

    async listHabitLogs(from, to) {
      return load().habits_log.filter((h) => inRange(h, from, to))
    },

    async upsertHabitLog({ template_id, date, completion_pct, note }) {
      return mutate((db) => {
        let row = db.habits_log.find(
          (h) => h.template_id === template_id && h.date === date,
        )
        if (!row) {
          row = { id: uid(), template_id, date, created_at: new Date().toISOString() }
          db.habits_log.push(row)
        }
        row.completion_pct = completion_pct
        row.note = note ?? null
        return row
      })
    },

    async deleteHabitLog(templateId, date) {
      mutate((db) => {
        db.habits_log = db.habits_log.filter(
          (h) => !(h.template_id === templateId && h.date === date),
        )
      })
    },

    async listWeeklyFocus(weekStartDate) {
      return load()
        .weekly_focus.filter((f) => f.week_start_date === weekStartDate)
        .sort((a, b) => a.priority_order - b.priority_order)
    },

    async saveWeeklyFocus(weekStartDate, items) {
      return mutate((db) => {
        db.weekly_focus = db.weekly_focus.filter(
          (f) => f.week_start_date !== weekStartDate,
        )
        const rows = items.map((title, i) => ({
          id: uid(),
          week_start_date: weekStartDate,
          title,
          priority_order: i + 1,
        }))
        db.weekly_focus.push(...rows)
        return rows
      })
    },

    async listSpecialDays(from, to) {
      return load().special_days.filter((d) => inRange(d, from, to))
    },

    async setSpecialDay(date, label) {
      return mutate((db) => {
        db.special_days = db.special_days.filter((d) => d.date !== date)
        if (!label) return null
        const row = { id: uid(), date, label }
        db.special_days.push(row)
        return row
      })
    },

    async listCategories() {
      return load().categories.sort(
        (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
      )
    },

    async createCategory(data) {
      return mutate((db) => {
        const row = {
          created_at: new Date().toISOString(),
          color: null,
          sort_order: 0,
          is_active: true,
          is_fixed: false,
          ...data,
          id: data.id ?? uid(),
        }
        db.categories.push(row)
        return row
      })
    },

    async updateCategory(id, patch) {
      return mutate((db) => {
        const row = db.categories.find((c) => c.id === id)
        if (!row) throw rowGone('categories', id)
        Object.assign(row, patch)
        return row
      })
    },

    async listRollups(from, to) {
      return load()
        .daily_rollup.filter((r) => inRange(r, from, to))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    },

    /** 幂等覆盖：同一个 (date, category_key) 有就改、没有就加。 */
    async saveRollups(rows) {
      if (!rows.length) return []
      return mutate((db) => {
        for (const row of rows) {
          const found = db.daily_rollup.find(
            (r) => r.date === row.date && r.category_key === row.category_key,
          )
          if (found) Object.assign(found, row, { updated_at: new Date().toISOString() })
          else
            db.daily_rollup.push({
              id: uid(),
              updated_at: new Date().toISOString(),
              ...row,
            })
        }
        return rows
      })
    },

    async deleteRollups(keys) {
      if (!keys.length) return
      mutate((db) => {
        const drop = new Set(keys.map((k) => `${k.date}|${k.category_key}`))
        db.daily_rollup = db.daily_rollup.filter(
          (r) => !drop.has(`${r.date}|${r.category_key}`),
        )
      })
    },

    async purgeOlderThan(cutoff) {
      return mutate((db) => {
        const before = db.schedule_entries.length
        db.schedule_entries = db.schedule_entries.filter((e) => e.date >= cutoff)
        // habits_log 和 daily_rollup 都不清：
        //   前者本身就已经是汇总（一天一个习惯一行、一年才两千行），
        //   删掉等于把打卡历史丢了，而它是打卡统计仅有的来源；
        //   后者是明细被删之后时间统计仅有的来源。
        return before - db.schedule_entries.length
      })
    },

    /** 导出全部本地数据（JSON 备份），方便换设备或留底。 */
    async exportData() {
      let statsStart = null
      try {
        statsStart = localStorage.getItem(STATS_START_KEY)
      } catch {
        // ignore
      }
      return {
        app: 'weekly-planner',
        version: 1,
        exported_at: new Date().toISOString(),
        data: load(),
        prefs: { statsStart },
      }
    },

    /** 校验并导入 JSON 备份（也兼容 Supabase SQL Editor 直接导出的 JSON），覆盖当前本地数据。 */
    async importData(payload) {
      const unwrapped = unwrapBackup(payload)
      if (!unwrapped) {
        throw new Error('INVALID_BACKUP')
      }
      const next = normalize(unwrapped.data)
      save(next)
      if (unwrapped.prefs?.statsStart && typeof unwrapped.prefs.statsStart === 'string') {
        try {
          localStorage.setItem(STATS_START_KEY, unwrapped.prefs.statsStart)
        } catch {
          // ignore
        }
      }
      return next
    },

    /** 整库替换为给定数据（如载入示例数据）。 */
    async replaceData(nextDb) {
      return save(normalize(nextDb))
    },

    /** 清空全部本地数据。 */
    async clearAll() {
      return save({ ...EMPTY })
    },
  }
}
